import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, Check, ChevronLeft, ChevronRight, CircleCheck, Flame, LoaderCircle, Trophy, WifiOff } from 'lucide-react';
import type { Habit, HabitDate, HabitLog, HabitSchedulePeriod } from '@/features/habits/types';
import { HABIT_WEEKDAYS, dateInTimezone, getHabitMetrics } from '@/features/habits/dashboardModel.mjs';
import { getHabitDetailStats, getHabitMonthGrid, shiftHabitMonth } from '@/features/habits/detailModel.mjs';
import { TanookiMark } from '@/components/TanookiBrand';
import { HabitReminderSettings } from '@/components/HabitReminderSettings';

interface HabitDetailProps {
  habit: Habit;
  history?: { schedules: HabitSchedulePeriod[]; logs: HabitLog[] };
  loading: boolean;
  saving: boolean;
  isOnline: boolean;
  error: string | null;
  onRetry: () => void;
  onBack: () => void;
  onBackToHome: () => void;
  onToggleCheckIn: (date: HabitDate, completed: boolean) => Promise<void>;
}

function formatMonth(month: string) {
  return new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-01T12:00:00Z`));
}

function describeDate(date: HabitDate) {
  return new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

export function HabitDetail({ habit, history, loading, saving, isOnline, error, onRetry, onBack, onBackToHome, onToggleCheckIn }: HabitDetailProps) {
  const today = dateInTimezone(new Date(), habit.timezone);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const minMonth = habit.start_date.slice(0, 7);
  const maxMonth = today.slice(0, 7);

  useEffect(() => {
    setMonth((current) => current < minMonth ? minMonth : current > maxMonth ? maxMonth : current);
  }, [minMonth, maxMonth]);

  const schedules = history?.schedules ?? [];
  const logs = history?.logs ?? [];
  const metrics = useMemo(
    () => getHabitMetrics(habit, schedules, logs, today),
    [habit, history, today]
  );
  const { totalCompleted, completed } = useMemo(
    () => getHabitDetailStats(habit, schedules, logs, today),
    [habit, history, today]
  );
  const calendar = useMemo(
    () => getHabitMonthGrid(habit, schedules, completed, today, month),
    [habit, history, completed, today, month]
  );
  const canGoBack = month > minMonth;
  const canGoForward = month < maxMonth;

  return <div className="tanooki-habits-content tanooki-habit-detail-content">
    <button type="button" className="tanooki-habit-mobile-brand" onClick={onBackToHome} aria-label="Về trang chủ Tanooki"><TanookiMark /><span>Tanooki</span></button>
    <button type="button" className="tanooki-habit-detail-back" onClick={onBack}><ArrowLeft size={19} aria-hidden="true" /> Thói quen</button>
    <header className="tanooki-habit-detail-header">
      <span className="tanooki-habit-detail-icon" aria-hidden="true" style={{ backgroundColor: habit.color + '1A', borderColor: habit.color }}>{habit.icon}</span>
      <div className="tanooki-habit-detail-heading">
        <h1>{habit.name}</h1>
        <p>{habit.status === 'active' ? 'Đang theo dõi' : habit.status === 'paused' ? 'Đang tạm dừng' : 'Đã lưu trữ'} · Múi giờ: {habit.timezone}</p>
      </div>
    </header>
    {!isOnline && <div className="tanooki-habit-notice is-offline" role="status"><WifiOff size={17} />Ngoại tuyến: chỉ xem lịch sử đã tải; không thể check-in.</div>}
    {error && <div className="tanooki-habit-notice is-error" role="alert"><span>{error}</span><button type="button" onClick={onRetry}>Thử lại</button></div>}
    {loading ? <div className="tanooki-habit-loading" role="status"><LoaderCircle className="animate-spin" size={18} />Đang tải lịch sử…</div> : !history ? <div className="tanooki-habit-inline-empty">Chưa tải được lịch sử. Chọn “Thử lại” để tải lại dữ liệu.</div> : <>
      <div className="tanooki-habit-detail-stats" aria-label="Thống kê thói quen">
        <div><Flame size={19} aria-hidden="true" /><span>Chuỗi hiện tại</span><strong>{metrics.currentStreak} ngày</strong></div>
        <div><Trophy size={19} aria-hidden="true" /><span>Chuỗi dài nhất</span><strong>{metrics.longestStreak} ngày</strong></div>
        <div><CircleCheck size={19} aria-hidden="true" /><span>Tổng ngày hoàn thành</span><strong>{totalCompleted}</strong></div>
        <div><CalendarDays size={19} aria-hidden="true" /><span>Tỷ lệ từ khi bắt đầu</span><strong>{metrics.completionRate}%</strong></div>
      </div>
      <HabitReminderSettings key={habit.id} habit={habit} />
      <section className="tanooki-habit-panel tanooki-habit-heatmap" aria-labelledby="habit-heatmap-title">
        <div className="tanooki-habit-detail-calendar-heading">
          <div>
            <h2 id="habit-heatmap-title">Lịch sử hoàn thành</h2>
            <p>{calendar.completedCount}/{calendar.scheduledCount} ngày theo lịch · {calendar.completionRate}% tháng này</p>
          </div>
          <div className="tanooki-habit-month-nav">
            <button type="button" onClick={() => setMonth((current) => shiftHabitMonth(current, -1))} disabled={!canGoBack} aria-label="Tháng trước"><ChevronLeft size={20} /></button>
            <strong>{formatMonth(month)}</strong>
            <button type="button" onClick={() => setMonth((current) => shiftHabitMonth(current, 1))} disabled={!canGoForward} aria-label="Tháng sau"><ChevronRight size={20} /></button>
          </div>
        </div>
        <div className="tanooki-habit-heatmap-grid" aria-label={`Lịch sử ${formatMonth(month)}`}>
          {HABIT_WEEKDAYS.map(({ short }) => <span key={short} className="tanooki-habit-heatmap-weekday">{short}</span>)}
          {calendar.cells.map((cell) => {
            if (!cell.inMonth) return <span key={cell.date} className="tanooki-habit-heatmap-day is-outside" aria-hidden="true" />;
            const label = `${describeDate(cell.date)}: ${cell.beforeStart ? 'chưa bắt đầu' : !cell.scheduled ? 'không theo lịch hoặc đang nghỉ' : cell.completed ? 'đã hoàn thành' : cell.future ? 'chưa đến ngày' : 'chưa hoàn thành'}`;
            const className = `tanooki-habit-heatmap-day${cell.completed ? ' is-completed' : cell.scheduled ? ' is-scheduled' : ' is-unscheduled'}${cell.date === today ? ' is-today' : ''}${cell.future || cell.beforeStart ? ' is-disabled' : ''}`;
            return cell.canCheckIn ? <button key={cell.date} type="button" className={className} aria-label={label} aria-pressed={cell.completed} title={label} disabled={!isOnline || saving} onClick={() => void onToggleCheckIn(cell.date, cell.completed)}>
              {cell.completed ? <Check size={17} strokeWidth={3} aria-hidden="true" /> : cell.day}
            </button> : <span key={cell.date} className={className} aria-label={label} title={label}>
              {cell.completed ? <Check size={17} strokeWidth={3} aria-hidden="true" /> : cell.day}
            </span>;
          })}
        </div>
        <div className="tanooki-habit-heatmap-legend">
          <span><i className="is-completed" />Hoàn thành</span>
          <span><i className="is-scheduled" />Chưa hoàn thành</span>
          <span><i className="is-unscheduled" />Ngày nghỉ</span>
        </div>
        <p className="tanooki-habit-heatmap-caption">Chạm vào ngày theo lịch để đánh dấu hoặc hoàn tác. Ngày tương lai và ngày nghỉ không thể check-in. Lịch sử được tính theo lịch lặp của từng thời kỳ.</p>
      </section>
    </>}
  </div>;
}
