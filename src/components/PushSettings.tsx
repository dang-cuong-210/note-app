import { useEffect, useState } from 'react';
import { Bell, BellOff, CheckCircle2, LoaderCircle, Smartphone } from 'lucide-react';
import { disablePushOnDevice, enablePushOnDevice, getPushDeviceStatus, getVapidPublicKey, pushSupport } from '@/features/habits/push';

export function PushSettings() {
  const [support] = useState(() => pushSupport());
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [enabled, setEnabled] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(support === 'supported');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (support !== 'supported') return;
    let active = true;
    void Promise.all([getPushDeviceStatus(), getVapidPublicKey()]).then(([result, key]) => {
      if (active) {
        setPermission(result.permission);
        setEnabled(result.subscribed);
        setPublicKey(key);
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải trạng thái thông báo.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [support]);

  const turnOn = async () => {
    if (!publicKey) return;
    setBusy(true);
    setError(null);
    try {
      // This reaches Notification.requestPermission before any async prerequisites.
      await enablePushOnDevice(publicKey);
      setPermission('granted');
      setEnabled(true);
    } catch (cause) {
      if (typeof Notification !== 'undefined') setPermission(Notification.permission);
      setError(cause instanceof Error ? cause.message : 'Không bật được thông báo.');
    } finally { setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true);
    setError(null);
    try {
      await disablePushOnDevice();
      setEnabled(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tắt được thông báo.');
    } finally { setBusy(false); }
  };

  return <div className="tanooki-push-settings">
    {support === 'install' && <div className="tanooki-push-help"><Smartphone size={19} aria-hidden="true" />
      <span>Trên iPhone, mở Tanooki trong Safari → Chia sẻ → Thêm vào Màn hình chính, rồi mở Tanooki từ biểu tượng đó để bật thông báo.</span>
    </div>}
    {support === 'unsupported' && <div className="tanooki-push-help"><BellOff size={19} aria-hidden="true" />
      <span>Trình duyệt hoặc môi trường này chưa hỗ trợ Web Push. Cần iPhone iOS 16.4+ và ứng dụng đã thêm vào Màn hình chính.</span>
    </div>}
    {support === 'supported' && <>
      <div className="tanooki-push-status">
        {enabled ? <CheckCircle2 size={21} aria-hidden="true" /> : <Bell size={21} aria-hidden="true" />}
        <div><strong>{loading ? 'Đang kiểm tra…' : enabled ? 'Thiết bị đã đăng ký' : 'Thiết bị chưa nhận thông báo'}</strong>
          <p>Thông báo được gửi khi đến giờ nhắc của Habit và bạn chưa check-in. Có thể đặt giờ tại Chi tiết thói quen.</p>
        </div>
      </div>
      {permission === 'denied' && <p className="tanooki-push-help">Quyền đã bị từ chối. Hãy mở Cài đặt iPhone → Thông báo → Tanooki để cho phép.</p>}
      <button type="button" className="tanooki-habit-secondary-button tanooki-push-action"
        onClick={() => { if (enabled) void turnOff(); else void turnOn(); }}
        disabled={loading || busy || permission === 'denied' || (!enabled && !publicKey)}>
        {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> :
          enabled ? <BellOff size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
        {enabled ? 'Tắt thông báo trên thiết bị này' : 'Bật thông báo trên thiết bị này'}
      </button>
      <p className="tanooki-push-caption">Quyền thông báo chỉ được xin khi bạn nhấn Bật. Tắt ở đây không thay đổi lịch nhắc trên các thiết bị khác.</p>
    </>}
    {error && <p className="tanooki-push-error" role="alert">{error}</p>}
  </div>;
}
