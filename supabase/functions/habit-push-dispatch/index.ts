import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import webPush from 'npm:web-push@3.6.7';

type DuePush = {
  delivery_id: string;
  subscription_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  habit_id: string;
  habit_name: string;
  local_date: string;
};

const env = (key: string) => Deno.env.get(key)?.trim() || '';
function sameSecret(a: string, b: string): boolean {
  // Reject without leaking a timing comparison of matching prefix bytes.
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const length = Math.max(x.length, y.length);
  for (let i = 0; i < length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && x.length > 0;
}

Deno.serve(async (request) => {
  const token = env('HABIT_PUSH_CRON_SECRET');
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!token || !sameSecret(request.headers.get('x-cron-secret') ?? '', token)) {
    return new Response('Unauthorized', { status: 401 });
  }
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = env('VAPID_PUBLIC_KEY');
  const privateKey = env('VAPID_PRIVATE_KEY');
  const subject = env('VAPID_SUBJECT');
  if (!url || !key || !publicKey || !privateKey || !subject) {
    return Response.json({ error: 'Missing server-only Push configuration.' }, { status: 503 });
  }

  webPush.setVapidDetails(subject, publicKey, privateKey);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc('claim_due_habit_push', {});
  if (error) {
    console.error('Habit push claim failed:', error.code ?? error.message);
    return Response.json({ error: 'Failed to claim due reminders.' }, { status: 500 });
  }
  const deliveries = (data ?? []) as DuePush[];
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  // Bound concurrency to keep Edge Function execution predictable.
  for (let start = 0; start < deliveries.length; start += 12) {
    await Promise.all(deliveries.slice(start, start + 12).map(async (item) => {
      let status: 'sent' | 'skipped' | 'failed' = 'failed';
      let message: string | null = null;
      try {
        // Recheck immediately to reduce the race with a user check-in after claim.
        const { data: checkin, error: checkError } = await db.from('habit_logs')
          .select('id').eq('habit_id', item.habit_id)
          .eq('checkin_date', item.local_date).maybeSingle();
        if (checkError) throw checkError;
        if (checkin) {
          status = 'skipped';
          skipped += 1;
        } else {
          await webPush.sendNotification(
            { endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth_key } },
            JSON.stringify({
              title: '⏰ Tanooki · Nhắc thói quen',
              body: 'Đã đến giờ ' + item.habit_name + '. Bạn đã hoàn thành hôm nay chưa?',
              url: '/?habit=' + encodeURIComponent(item.habit_id),
              tag: 'tanooki-habit-' + item.habit_id + '-' + item.local_date,
            }),
            { TTL: 1800, urgency: 'normal' },
          );
          status = 'sent';
          sent += 1;
        }
      } catch (cause) {
        const err = cause as { statusCode?: number; message?: string };
        message = 'Push send failed: ' + String(err.statusCode ?? 'unknown');
        failed += 1;
        // Invalid and expired subscriptions are removed, preventing futile retries.
        if (err.statusCode === 404 || err.statusCode === 410) {
          await db.from('habit_push_subscriptions').delete().eq('id', item.subscription_id);
        }
      }
      const { error: updateError } = await db.from('habit_push_deliveries').update({
        status, completed_at: new Date().toISOString(), last_error: message,
      }).eq('id', item.delivery_id);
      if (updateError) console.error('Habit push status update failed:', updateError.code ?? updateError.message);
    }));
  }

  return Response.json({ claimed: deliveries.length, sent, skipped, failed });
});
