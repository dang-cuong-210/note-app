import { supabase } from '@/lib/supabase';

export interface HabitReminder {
  habit_id: string;
  user_id: string;
  enabled: boolean;
  remind_at: string; // view-model alias for the production reminder_time column
}
export const DEFAULT_REMINDER_TIME = '20:00';
export function isValidReminderTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function pushSupport(): 'supported' | 'install' | 'unsupported' {
  if (typeof window === 'undefined' || !window.isSecureContext ||
      !('serviceWorker' in navigator) || !('PushManager' in window) ||
      !('Notification' in window)) return 'unsupported';
  const isIphone = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isInstalled = window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isIphone && !isInstalled) return 'install';
  return 'supported';
}

export function urlBase64ToUint8Array(base64url: string): Uint8Array {
  const padding = '='.repeat((4 - base64url.length % 4) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

async function getRegistration() {
  if (pushSupport() !== 'supported') throw new Error('Thiết bị chưa hỗ trợ Web Push. Cài Tanooki lên Màn hình chính.');
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration?.active) throw new Error('Service Worker chưa hoạt động. Hãy đóng và mở lại Tanooki.');
  return registration;
}

export async function getPushDeviceStatus(): Promise<{ subscribed: boolean; permission: NotificationPermission }> {
  if (pushSupport() !== 'supported') return { subscribed: false, permission: 'default' };
  const registration = await getRegistration();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return { subscribed: false, permission: Notification.permission };
  const { data, error } = await supabase.from('habit_push_subscriptions').select('endpoint')
    .eq('endpoint', subscription.endpoint).maybeSingle();
  if (error) throw error;
  return { subscribed: !!data, permission: Notification.permission };
}

/** Load config while Settings opens, before the iOS permission button is clicked. */
export async function getVapidPublicKey(): Promise<string> {
  const { data, error } = await supabase.rpc('get_habit_push_public_key');
  if (error || typeof data !== 'string' || data.length < 80) {
    throw new Error('Máy chủ Web Push chưa sẵn sàng. Kiểm tra cấu hình Supabase.');
  }
  return data;
}

/** Must be called directly from a click handler; iOS requires a user gesture. */
export async function enablePushOnDevice(publicKey: string): Promise<void> {
  if (pushSupport() !== 'supported') throw new Error('Mở Tanooki từ biểu tượng trên Màn hình chính để nhận thông báo.');
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) throw new Error('VAPID public key không hợp lệ.');
  const permission = Notification.permission === 'default'
    ? await Notification.requestPermission()
    : Notification.permission;
  if (permission !== 'granted') throw new Error('Chưa được cấp quyền thông báo. Kiểm tra Cài đặt iPhone → Thông báo → Tanooki.');
  const registration = await getRegistration();
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  const keys = subscription.toJSON().keys;
  if (!keys?.p256dh || !keys?.auth || !subscription.endpoint) {
    if (!existing) await subscription.unsubscribe();
    throw new Error('Trình duyệt không cung cấp đủ thông tin đăng ký Web Push.');
  }
  const { error: saveError } = await supabase.rpc('register_habit_push_subscription', {
    p_endpoint: subscription.endpoint, p_p256dh: keys.p256dh, p_auth_key: keys.auth,
  });
  if (saveError) {
    if (!existing) await subscription.unsubscribe();
    throw saveError;
  }
}

export async function disablePushOnDevice(): Promise<void> {
  const registration = await getRegistration();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  // Remove the server subscription first. Otherwise, keep the local subscription
  // so the user can retry without leaving an unmanageable live endpoint.
  const { error } = await supabase.from('habit_push_subscriptions')
    .delete().eq('endpoint', subscription.endpoint);
  if (error) throw error;
  await subscription.unsubscribe();
}

/** Avoid orphaned notifications after signing out of a shared device. */
export async function detachPushBeforeSignOut(): Promise<void> {
  if (pushSupport() !== 'supported') return;
  try {
    await disablePushOnDevice();
  } catch {
    // If offline, disconnect browser subscription so old-account pushes
    // cannot reach this device. Stale server entries expire on 404/410.
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      await subscription?.unsubscribe();
    } catch { /* A best-effort cleanup must not block signing out. */ }
  }
}

export async function loadHabitReminder(habitId: string): Promise<HabitReminder | null> {
  const { data, error } = await supabase.from('habit_reminders')
    .select('habit_id, user_id, enabled, reminder_time').eq('habit_id', habitId).maybeSingle();
  if (error) throw error;
  return data ? { habit_id: data.habit_id, user_id: data.user_id, enabled: data.enabled, remind_at: data.reminder_time } as HabitReminder : null;
}

export async function saveHabitReminder(
  habitId: string, userId: string, enabled: boolean, time: string,
): Promise<void> {
  if (!isValidReminderTime(time)) throw new Error('Giờ nhắc phải có dạng HH:MM.');
  const { error } = await supabase.from('habit_reminders').upsert({
    habit_id: habitId, user_id: userId, enabled,
    reminder_time: time + ':00', updated_at: new Date().toISOString(),
  }, { onConflict: 'habit_id' });
  if (error) throw error;
}
