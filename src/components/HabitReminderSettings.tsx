import { useEffect, useState } from 'react';
import { Bell, Check, Clock3, LoaderCircle } from 'lucide-react';
import type { Habit } from '@/features/habits/types';
import { supabase } from '@/lib/supabase';

type Reminder = { enabled: boolean; time: string };

export function HabitReminderSettings({ habit }: { habit: Habit }) {
  const [saved, setSaved] = useState<Reminder>({ enabled: false, time: '20:00' });
  const [time, setTime] = useState('20:00');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setSuccess(false);
    void (async () => {
      try {
        const { data, error: readError } = await supabase.from('habit_reminders').select('enabled,reminder_time')
          .eq('habit_id', habit.id).eq('user_id', habit.user_id).maybeSingle();
        if (!alive) return;
        if (readError) throw readError;
        const result = {
          enabled: Boolean(data?.enabled),
          time: String(data?.reminder_time ?? '20:00').slice(0, 5),
        };
        setSaved(result);
        setTime(result.time);
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : 'Không thể tải giờ nhắc.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [habit.id, habit.user_id]);

  const update = async (enabled: boolean, selectedTime: string) => {
    if (saving || loading) return;
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(selectedTime)) {
      setError('Giờ nhắc không hợp lệ.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      const { error: saveError } = await supabase.from('habit_reminders').upsert({
        habit_id: habit.id, user_id: habit.user_id, enabled,
        reminder_time: selectedTime + ':00',
      }, { onConflict: 'habit_id' });
      if (saveError) throw saveError;
      setSaved({ enabled, time: selectedTime });
      setSuccess(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu giờ nhắc.');
    } finally { setSaving(false); }
  };

  return <section className="tanooki-habit-panel tanooki-habit-reminder-card" aria-labelledby="habit-reminder-title">
    <div className="tanooki-habit-reminder-heading">
      <div>
        <h2 id="habit-reminder-title"><Bell size={20} aria-hidden="true" /> Nhắc thói quen</h2>
        <p>Chỉ nhắc vào ngày theo lịch nếu chưa check-in.</p>
      </div>
      <button type="button" className={'tanooki-habit-reminder-toggle' + (saved.enabled ? ' is-active' : '')}
        aria-pressed={saved.enabled} disabled={loading || saving || habit.status !== 'active'}
        onClick={() => { void update(!saved.enabled, time); }}>
        {loading ? 'Đang tải…' : saving ? 'Đang lưu…' : saved.enabled ? 'Đang bật' : 'Đang tắt'}
      </button>
    </div>
    <div className="tanooki-habit-reminder-time">
      <label htmlFor={'habit-reminder-time-' + habit.id}><Clock3 size={17} aria-hidden="true" /> Giờ nhắc</label>
      <input id={'habit-reminder-time-' + habit.id} type="time" value={time} onChange={(event) => { setTime(event.target.value); setSuccess(false); }}
        disabled={loading || saving} />
      <button type="button" className="tanooki-habit-secondary-button" disabled={loading || saving || !time || time === saved.time}
        onClick={() => { void update(saved.enabled, time); }}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />} Lưu giờ</button>
    </div>
    <p className="tanooki-habit-reminder-hint">Múi giờ: {habit.timezone}. Mặc định 20:00. Để nhận được thông báo, hãy bật quyền thông báo thiết bị trong Cài đặt Tanooki.</p>
    {habit.status !== 'active' && <p className="tanooki-habit-reminder-hint">Habit đang tạm dừng hoặc lưu trữ nên sẽ không được nhắc.</p>}
    {success && <p className="tanooki-habit-reminder-success" role="status">Đã lưu cài đặt nhắc thói quen.</p>}
    {error && <p className="tanooki-push-error" role="alert">{error}</p>}
  </section>;
}
