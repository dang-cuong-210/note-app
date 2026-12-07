import { useEffect, useState } from 'react';
import { Bell, Clock3, LoaderCircle } from 'lucide-react';
import type { Habit } from '@/features/habits/types';
import { DEFAULT_REMINDER_TIME, isValidReminderTime, loadHabitReminder, saveHabitReminder } from '@/features/habits/push';

export function HabitReminderSettings({ habit }: { habit: Habit }) {
  const [time, setTime] = useState(DEFAULT_REMINDER_TIME);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    void loadHabitReminder(habit.id).then((result) => {
      if (!current) return;
      setTime(result?.remind_at.slice(0, 5) ?? DEFAULT_REMINDER_TIME);
      setEnabled(result?.enabled ?? false);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'Chưa thể tải lịch nhắc.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [habit.id]);

  const save = async (nextEnabled: boolean, nextTime = time) => {
    if (!isValidReminderTime(nextTime) || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveHabitReminder(habit.id, habit.user_id, nextEnabled, nextTime);
      setEnabled(nextEnabled);
      setNotice(nextEnabled ? 'Đã lưu giờ nhắc. Thiết bị cần được bật thông báo trong Cài đặt.' : 'Đã tắt lịch nhắc cho thói quen này.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu giờ nhắc.');
    } finally { setBusy(false); }
  };

  return <section className="tanooki-habit-panel tanooki-habit-reminder" aria-labelledby="habit-reminder-title">
    <div className="tanooki-habit-panel-heading">
      <h2 id="habit-reminder-title"><Bell size={20} aria-hidden="true" /> Nhắc nhở</h2>
      <span className="tanooki-habit-count">{enabled ? 'Đang bật' : 'Đang tắt'}</span>
    </div>
    <p className="tanooki-push-caption">Nhắc vào các ngày theo lịch của Habit, chỉ khi chưa check-in. Giờ tính theo múi giờ: {habit.timezone}.</p>
    {loading ? <div className="tanooki-habit-loading"><LoaderCircle className="animate-spin" size={17} />Đang tải lịch nhắc…</div> : <div className="tanooki-habit-reminder-controls">
      <label htmlFor="tanooki-habit-reminder-time"><Clock3 size={18} aria-hidden="true" />Giờ nhắc
        <input id="tanooki-habit-reminder-time" type="time" value={time} onChange={(event) => { setTime(event.target.value); setNotice(null); }} disabled={busy} />
      </label>
      <button type="button" className="tanooki-habit-secondary-button" disabled={busy || !isValidReminderTime(time)} onClick={() => void save(enabled)}>
        Lưu giờ
      </button>
      <button type="button" className="tanooki-habit-primary-button" disabled={busy || !isValidReminderTime(time)} aria-pressed={enabled} onClick={() => void save(!enabled)}>
        {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
        {enabled ? 'Tắt nhắc' : 'Bật nhắc'}
      </button>
    </div>}
    {habit.status !== 'active' && <p className="tanooki-push-caption">Habit đang tạm dừng hoặc đã lưu trữ sẽ không gửi thông báo.</p>}
    {notice && <p className="tanooki-push-success" role="status">{notice}</p>}
    {error && <p className="tanooki-push-error" role="alert">{error}</p>}
  </section>;
}
