-- Expose only the public VAPID key to authenticated app clients.
create function public.get_habit_push_public_key()
returns text language sql stable security definer set search_path = ''
as $func$
  select vapid_public_key from public.habit_push_server_config where id = 1;
$func$;
revoke all on function public.get_habit_push_public_key() from public, anon;
grant execute on function public.get_habit_push_public_key() to authenticated;

-- A verified, signed-in user may bind a browser endpoint to their current account.
-- Endpoint tokens are bearer credentials; transfer the binding on sign-in to avoid
-- retaining notifications associated with a previous account on shared devices.
create function public.register_habit_push_subscription(
  p_endpoint text, p_p256dh text, p_auth_key text
) returns void language plpgsql security definer set search_path = ''
as $func$
declare current_uid uuid;
begin
  current_uid := auth.uid();
  if current_uid is null then raise exception 'Authentication required'; end if;
  if p_endpoint is null or char_length(p_endpoint) not between 12 and 2048
      or p_endpoint not like 'https://%'
      or char_length(coalesce(p_p256dh,'')) not between 20 and 500
      or char_length(coalesce(p_auth_key,'')) not between 8 and 500
      then raise exception 'Invalid Push subscription'; end if;
  insert into public.habit_push_subscriptions(endpoint,user_id,p256dh,auth_key)
    values (p_endpoint,current_uid,p_p256dh,p_auth_key)
    on conflict(endpoint) do update
    set user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key;
end
$func$;
revoke all on function public.register_habit_push_subscription(text,text,text) from public,anon;
grant execute on function public.register_habit_push_subscription(text,text,text) to authenticated;