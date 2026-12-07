-- Allowlist browser-managed Web Push endpoints to prevent SSRF via push subscriptions.
create or replace function public.register_habit_push_subscription(
  p_endpoint text, p_p256dh text, p_auth_key text
) returns void language plpgsql security definer set search_path = ''
as $func$
declare current_uid uuid;
declare host text;
begin
  current_uid := auth.uid();
  if current_uid is null then raise exception 'Authentication required'; end if;
  host := lower(substring(p_endpoint from '^https://([^/:?#]+)'));
  if host is null or not (
    host in ('web.push.apple.com','fcm.googleapis.com',
             'updates.push.services.mozilla.com','push.services.mozilla.com')
    or host ~ '^[a-z0-9-]+[.]push[.]apple[.]com$'
    or host ~ '^[a-z0-9-]+[.]notify[.]windows[.]com$'
  ) then raise exception 'Unsupported push service endpoint'; end if;
  if char_length(p_endpoint) not between 30 and 2048
    or p_endpoint not like 'https://%'
    or char_length(coalesce(p_p256dh,'')) not between 40 and 256
    or char_length(coalesce(p_auth_key,'')) not between 10 and 256
    or p_p256dh !~ '^[A-Za-z0-9_-]+$'
    or p_auth_key !~ '^[A-Za-z0-9_-]+$'
  then raise exception 'Invalid Push subscription'; end if;
  insert into public.habit_push_subscriptions(endpoint,user_id,p256dh,auth_key)
  values (p_endpoint,current_uid,p_p256dh,p_auth_key)
  on conflict(endpoint) do update
    set user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key;
end
$func$;
revoke all on function public.register_habit_push_subscription(text,text,text) from public,anon;
grant execute on function public.register_habit_push_subscription(text,text,text) to authenticated;