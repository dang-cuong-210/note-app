import { useEffect, useState } from 'react';
import { Bell, BellOff, LoaderCircle } from 'lucide-react';
import {
  disablePushForDevice, enablePushForDevice, getPushDeviceStatus,
  getPushSupport, type PushDeviceStatus,
} from '@/features/habits/pushReminders';

export function HabitPushDeviceSettings({ userId }: { userId: string }) {
  const [status, setStatus] = useState<PushDeviceStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const support = getPushSupport();

  useEffect(() => {
    let alive = true;
    setStatus(null);
    setError(null);
    void getPushDeviceStatus(userId).then((next) => {
      if (alive) setStatus(next);
    }).catch((cause: unknown) => {
      if (alive) setError(cause instanceof Error ? cause.message : 'Không thể kiểm tra đăng ký thiết bị.');
    });
    return () => { alive = false; };
  }, [userId]);

  const enable = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      // Permission is requested within the user gesture, before any other await.
      const next = await enablePushForDevice(userId);
      setStatus(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể bật thông báo.');
    } finally { setBusy(false); }
  };

  const disable = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await disablePushForDevice(userId);
      setStatus(await getPushDeviceStatus(userId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tắt thông báo.');
    } finally { setBusy(false); }
  };

  return <section className="tanooki-push-device-card" aria-label="Thông báo thói quen trên thiết bị">
    <div className="tanooki-push-device-top">
      {status?.active ? <Bell size={21} aria-hidden="true" /> : <BellOff size={21} aria-hidden="true" />}
      <div>
        <strong>Thông báo trên thiết bị này</strong>
        <span role="status">{status?.active ? 'Đã bật · Tanooki có thể nhắc khi không mở ứng dụng'
          : support.supported ? 'Chưa bật' : 'Chưa được hỗ trợ trên trình duyệt này'}</span>
      </div>
    </div>
    <p>Cho phép Tanooki gửi thông báo trên màn hình khóa vào giờ bạn đặt cho mỗi thói quen. Bạn có thể tắt bất kỳ lúc nào.</p>
    {!support.supported && <p className="tanooki-push-help">{support.reason} Trong Safari, chọn Chia sẻ → Thêm vào Màn hình chính rồi mở Tanooki từ biểu tượng đó.</p>}
    {status?.reason && support.supported && <p className="tanooki-push-help">{status.reason}</p>}
    {error && <p className="tanooki-push-error" role="alert">{error}</p>}
    {support.supported && <button type="button" className="tanooki-push-device-button" disabled={busy}
      onClick={() => { void (status?.active ? disable() : enable()); }}>
      {busy ? <LoaderCircle size={17} className="animate-spin" /> : <Bell size={17} />}
      {busy ? 'Đang cập nhật…' : status?.active ? 'Tắt thông báo trên iPhone này' : 'Bật thông báo trên thiết bị này'}
    </button>}
    <p className="tanooki-push-hint">Nếu quyền bị từ chối, hãy bật lại trong Cài đặt iPhone. Thiết bị được đăng ký theo tài khoản; khi đăng xuất Tanooki sẽ ngừng nhận thông báo.</p>
  </section>;
}
