import { supabase } from '@/lib/supabase';

export type PushDeviceStatus = { supported: boolean; active: boolean; reason: string; permission: NotificationPermission | 'unsupported' };

function isIosWebBrowser() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function runningStandalone() {
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || navigatorWithStandalone.standalone === true;
}

export function getPushSupport(): { supported: boolean; reason: string } {
  if (typeof window === 'undefined' || !window.isSecureContext ||
    !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { supported: false, reason: 'Trình duyệt này chưa hỗ trợ Web Push hoặc kết nối chưa an toàn.' };
  }
  if (isIosWebBrowser() && !runningStandalone()) {
    return { supported: false, reason: 'Trên iPhone, hãy mở Tanooki từ biểu tượng đã thêm vào Màn hình chính.' };
  }
  return { supported: true, reason: '' };
}

function decodeApplicationServerKey(encoded: string): Uint8Array<ArrayBuffer> {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function currentDeviceSubscription() {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function getPushDeviceStatus(userId: string): Promise<PushDeviceStatus> {
  const support = getPushSupport();
  if (!support.supported) return { supported: false, active: false, reason: support.reason, permission: 'unsupported' };
  if (Notification.permission === 'denied') {
    return { supported: true, active: false, permission: 'denied',
      reason: 'Quyền thông báo đã bị từ chối. Hãy bật thông báo cho Tanooki trong Cài đặt iPhone.' };
  }
  const subscription = await currentDeviceSubscription();
  if (!subscription || Notification.permission !== 'granted') {
    return { supported: true, active: false, permission: Notification.permission, reason: '' };
  }
  const { data, error } = await supabase.from('habit_push_subscriptions')
    .select('endpoint').eq('endpoint', subscription.endpoint).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return { supported: true, active: Boolean(data), permission: Notification.permission, reason: '' };
}

/** Must be invoked synchronously within an explicit click event for iOS permission UI. */
export async function enablePushForDevice(userId: string) {
  const support = getPushSupport();
  if (!support.supported) throw new Error(support.reason);
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Chưa được cấp quyền thông báo. Hãy kiểm tra Cài đặt điện thoại.');

  const { data: vapidKey, error: keyError } = await supabase.rpc('get_habit_push_public_key');
  if (keyError) throw keyError;
  if (typeof vapidKey !== 'string' || vapidKey.length < 50) {
    throw new Error('Máy chủ thông báo đang khởi tạo. Hãy thử lại sau.');
  }
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  const desiredKey = decodeApplicationServerKey(vapidKey);
  if (subscription?.options.applicationServerKey) {
    const registeredKey = new Uint8Array(subscription.options.applicationServerKey);
    if (registeredKey.length !== desiredKey.length || registeredKey.some((v, i) => v !== desiredKey[i])) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: desiredKey,
    });
  }
  const info = subscription.toJSON();
  if (!info.endpoint || !info.keys?.p256dh || !info.keys.auth) {
    throw new Error('Thiết bị không trả về thông tin đăng ký Push hợp lệ.');
  }
  const { error: registerError } = await supabase.rpc('register_habit_push_subscription', {
    p_endpoint: info.endpoint, p_p256dh: info.keys.p256dh, p_auth_key: info.keys.auth,
  });
  if (registerError) throw registerError;
  // Validate that the authenticated owner of this device is the one who opted in.
  return getPushDeviceStatus(userId);
}

export async function disablePushForDevice(userId: string) {
  if (!('serviceWorker' in navigator)) return;
  const subscription = await currentDeviceSubscription();
  if (!subscription) return;
  const { error } = await supabase.from('habit_push_subscriptions')
    .delete().eq('endpoint', subscription.endpoint).eq('user_id', userId);
  if (error) throw error;
  await subscription.unsubscribe();
}

/** Best-effort privacy cleanup when signing out of a shared device. */
export async function cleanupPushOnSignOut(userId: string) {
  if (!('serviceWorker' in navigator)) return;
  const subscription = await currentDeviceSubscription();
  if (!subscription) return;
  try {
    await supabase.from('habit_push_subscriptions')
      .delete().eq('endpoint', subscription.endpoint).eq('user_id', userId);
  } finally {
    await subscription.unsubscribe();
  }
}
