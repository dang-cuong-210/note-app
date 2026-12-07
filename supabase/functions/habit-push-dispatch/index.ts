import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { buildPushPayload } from "npm:@block65/webcrypto-web-push@2.0.0";

type Config = { cron_token: string; vapid_public_key: string | null; vapid_private_key: string | null };
type Due = { habit_id: string; user_id: string; habit_name: string; local_date: string };
type Subscription = { endpoint: string; p256dh: string; auth_key: string };

function base64url(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function safeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function validPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const host = url.hostname.toLowerCase();
    // Never allow arbitrary/private hosts: endpoint strings come from user-controlled registration.
    return host === "web.push.apple.com"
      || host.endsWith(".push.apple.com")
      || host === "fcm.googleapis.com"
      || host === "updates.push.services.mozilla.com"
      || host === "push.services.mozilla.com"
      || host.endsWith(".notify.windows.com");
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return new Response("Server not configured", { status: 503 });

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: settings, error: settingsError } = await db.from("habit_push_server_config")
    .select("cron_token,vapid_public_key,vapid_private_key").eq("id", 1).single();
  if (settingsError || !settings) return new Response("Server not configured", { status: 503 });
  const token = req.headers.get("x-habit-cron-token") ?? "";
  if (!token || !safeEqual(token, (settings as Config).cron_token)) return new Response("Unauthorized", { status: 401 });

  let publicKey = (settings as Config).vapid_public_key;
  let privateKey = (settings as Config).vapid_private_key;
  if (!publicKey || !privateKey) {
    // Bootstrap once on server; neither the private key nor the cron secret reaches the browser.
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const publicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    if (!privateJwk.d) return new Response("Key creation failed", { status: 500 });
    const candidatePublic = base64url(publicBytes);
    const candidatePrivate = privateJwk.d;
    const { error: writeError } = await db.from("habit_push_server_config")
      .update({ vapid_public_key: candidatePublic, vapid_private_key: candidatePrivate })
      .eq("id", 1).is("vapid_private_key", null);
    if (writeError) return new Response("Key creation failed", { status: 500 });
    const refreshed = await db.from("habit_push_server_config")
      .select("vapid_public_key,vapid_private_key").eq("id", 1).single();
    publicKey = refreshed.data?.vapid_public_key;
    privateKey = refreshed.data?.vapid_private_key;
    if (!publicKey || !privateKey) return new Response("Key creation failed", { status: 500 });
  }

  const { data: due, error: claimError } = await db.rpc("claim_due_habit_push_reminders");
  if (claimError) {
    console.error("Reminder claim failed", claimError.message);
    return new Response("Unable to claim reminders", { status: 500 });
  }
  let sent = 0, failed = 0, stale = 0;
  for (const item of (due ?? []) as Due[]) {
    const { data: subscriptions, error: subError } = await db.from("habit_push_subscriptions")
      .select("endpoint,p256dh,auth_key").eq("user_id", item.user_id).limit(20);
    let accepted = 0;
    if (!subError && subscriptions) {
      for (const sub of subscriptions as Subscription[]) {
        if (!validPushEndpoint(sub.endpoint)) {
          failed++;
          continue;
        }
        const payload = JSON.stringify({
          title: "Tanooki · Nhắc thói quen",
          body: "Đến giờ " + item.habit_name + ". Đánh dấu hoàn thành hôm nay nhé.",
          url: "/?habitReminder=1&habitId=" + encodeURIComponent(item.habit_id),
          tag: "habit-" + item.habit_id + "-" + item.local_date,
        });
        try {
          const reqInit = await buildPushPayload(
            { data: payload, options: { ttl: 3600 } },
            { endpoint: sub.endpoint, expirationTime: null, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
            { subject: "https://tanooki-note.vercel.app", publicKey, privateKey },
          );
          const response = await fetch(sub.endpoint, { ...reqInit, signal: AbortSignal.timeout(10000) });
          if (response.ok) {
            accepted++;
          } else if (response.status === 404 || response.status === 410) {
            await db.from("habit_push_subscriptions").delete().eq("endpoint", sub.endpoint).eq("user_id", item.user_id);
            stale++;
          } else {
            failed++;
            console.warn("Push endpoint rejected", response.status);
          }
        } catch {
          failed++;
          console.warn("Push delivery failed");
        }
      }
    } else {
      failed++;
    }
    const status = accepted > 0 ? "sent" : "failed";
    await db.from("habit_push_deliveries").update({
      status,
      sent_at: accepted > 0 ? new Date().toISOString() : null,
    }).eq("habit_id", item.habit_id).eq("local_date", item.local_date).eq("status", "claimed");
    sent += accepted;
  }
  return new Response(JSON.stringify({ claimed: (due ?? []).length, sent, failed, stale }), {
    headers: { "content-type": "application/json" },
  });
});
