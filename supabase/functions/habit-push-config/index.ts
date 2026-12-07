// Public VAPID key only. The private key must NEVER be exposed to the browser.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

Deno.serve((request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: cors });
  }
  const key = Deno.env.get('VAPID_PUBLIC_KEY');
  if (!key) {
    return Response.json({ error: 'Web Push chưa được cấu hình trên Supabase.' }, {
      status: 503, headers: { ...cors, 'Cache-Control': 'no-store' },
    });
  }
  return Response.json({ publicKey: key }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
});
