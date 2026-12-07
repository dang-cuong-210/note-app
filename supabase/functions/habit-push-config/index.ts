// Public VAPID key only. The private key must NEVER be exposed to the browser.
Deno.serve((request) => {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }
  const key = Deno.env.get('VAPID_PUBLIC_KEY');
  if (!key) {
    return Response.json({ error: 'Web Push chưa được cấu hình trên Supabase.' }, {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    });
  }
  return Response.json({ publicKey: key }, { headers: { 'Cache-Control': 'no-store' } });
});
