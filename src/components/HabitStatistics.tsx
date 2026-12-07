import { useMemo, useState } from 'react';
import { ArrowLeft, BarChart3, CalendarDays, ChevronRight, CircleCheck, LoaderCircle, WifiOff } from 'lucide-react';
import { TanookiMark } from '@/components/TanookiBrand';
import type { Habit, HabitLog, HabitSchedulePeriod } from '@/features/habits/types';
import { getHabitStatistics } from '@/features/habits/statisticsModel.mjs';

interface HabitHistory {
  schedules: HabitSchedulePeriod[];
  logs: HabitLog[];
}

interface HabitStatisticsProps {
  habits: Habit[];
  history: Record<string, HabitHistory>;
  loading: boolean;
  isOnline: boolean;
  error: string | null;
  onRetry: () => void;
  onBack: () => void;
  onBackToHome: () => void;
  onOpenHabit: (habitId: string) => void;
}

function percentage(rate: number | null) {
  return rate === null ? '—' : String(rate) + '%';
}

function periodDateLabel(key: string, type: 'week' | 'month') {
  if (type === 'week') return Number(key.slice(8, 10)) + '/' + Number(key.slice(5, 7));
  return Number(key.slice(5, 7)) + '/' + key.slice(2, 4);
}

function StatisticCard({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="tanooki-stat-card">
    <span>{label}</span><strong>{value}</strong><small>{note}</small>
  </div>;
}

function TrendChart({ title, type, periods }: {
  title: string;
  type: 'week' | 'month';
  periods: ReturnType<typeof getHabitStatistics>['weeks'];
}) {
  const hasData = periods.some(({ scheduled }) => scheduled > 0);
  return <section className="tanooki-habit-panel tanooki-stat-panel" aria-label={title}>
    <header className="tanooki-stat-section-heading"><h2><BarChart3 size={19} aria-hidden="true" />{title}</h2><span>{type === 'week' ? '8 tuần gần nhất' : '6 tháng gần nhất'}</span></header>
    {!hasData ? <p className="tanooki-habit-inline-empty">Chưa có ngày theo lịch trong khoảng này.</p> : <>
      <div className={'tanooki-stat-chart-wrap is-' + type}>
        <div className="tanooki-stat-chart" aria-label={'Biểu đồ ' + title.toLowerCase()}>
          {periods.map(({ key, scheduled, completed, rate }) => <div key={key} className="tanooki-stat-chart-column">
            <span className="tanooki-stat-chart-value">{percentage(rate)}</span>
            <div className="tanooki-stat-chart-track"
              role="img"
              aria-label={(type === 'week' ? 'Tuần từ ' : 'Tháng ') + periodDateLabel(key, type) + ': ' + completed + '/' + scheduled + ' ngày, ' + (scheduled ? percentage(rate) : 'không có lịch')}
              title={completed + '/' + scheduled + ' ngày theo lịch'}
            >
              {rate !== null && <span className="tanooki-stat-chart-bar" style={{ height: String(Math.max(rate, 2)) + '%' }} />}
            </div>
            <span className="tanooki-stat-chart-label">{periodDateLabel(key, type)}</span>
          </div>)}
        </div>
      </div>
      <p className="tanooki-stat-footnote">Tỷ lệ = số ngày hoàn thành / số ngày theo lịch; không tính ngày nghỉ và ngày chưa đến.</p>
    </>}
  </section>;
}

export function HabitStatistics({ habits, history, loading, isOnline, error, onRetry, onBack, onBackToHome, onOpenHabit }: HabitStatisticsProps) {
  const [comparisonPeriod, setComparisonPeriod] = useState<'week' | 'month'>('week');
  const model = useMemo(() => getHabitStatistics(habits, history), [habits, history]);
  const comparisons = comparisonPeriod === 'week' ? model.weekComparison : model.monthComparison;
  const visibleHabits = habits.filter(({ status }) => status !== 'archived');
  const missingHistory = visibleHabits.some((habit) => !history[habit.id]);
  const showStatistics = !loading && !error && !missingHistory;

  return <div className="tanooki-habits-content tanooki-stat-content">
    <button type="button" className="tanooki-habit-mobile-brand" onClick={onBackToHome} aria-label="Về trang chủ Tanooki"><TanookiMark /><span>Tanooki</span></button>
    <button type="button" className="tanooki-habit-detail-back" onClick={onBack}><ArrowLeft size={19} aria-hidden="true" /> Thói quen</button>
    <header className="tanooki-stat-page-heading">
      <div><h1><BarChart3 size={29} aria-hidden="true" />Thống kê</h1><p>Tiến độ theo tuần, tháng và từng thói quen.</p></div>
    </header>

    {!isOnline && <div className="tanooki-habit-notice is-offline" role="status"><WifiOff size={17} />Đang ngoại tuyến. Chỉ có thể xem dữ liệu đã tải.</div>}
    {error && <div className="tanooki-habit-notice is-error" role="alert"><span>{error}</span><button type="button" onClick={onRetry}>Thử lại</button></div>}
    {loading ? <div className="tanooki-habit-loading" role="status"><LoaderCircle size={18} className="animate-spin" />Đang tổng hợp thống kê…</div> :
      !showStatistics ? <div className="tanooki-habit-empty"><p>{error ? 'Chưa thể hiển thị thống kê do lỗi tải dữ liệu.' : 'Chưa tải đủ lịch sử thói quen.'}</p><button type="button" onClick={onRetry}>Thử lại</button></div> :
      visibleHabits.length === 0 ? <div className="tanooki-habit-empty"><p>Hãy tạo một thói quen để bắt đầu xem thống kê.</p><button type="button" onClick={onBack}>Quay về Thói quen</button></div> : <>
        <div className="tanooki-stat-summary" aria-label="Tổng quan thống kê">
          <StatisticCard label="Tuần này" value={percentage(model.week.rate)} note={model.week.completed + '/' + model.week.scheduled + ' ngày theo lịch'} />
          <StatisticCard label="Tháng này" value={percentage(model.month.rate)} note={model.month.completed + '/' + model.month.scheduled + ' ngày theo lịch'} />
          <StatisticCard label="Lần hoàn thành tháng này" value={String(model.month.completed)} note="Tổng check-in hợp lệ" />
          <StatisticCard label="Đang theo dõi" value={String(model.trackedHabits)} note="Gồm cả Habit tạm dừng" />
        </div>
        <div className="tanooki-stat-trends">
          <TrendChart title="Xu hướng theo tuần" type="week" periods={model.weeks} />
          <TrendChart title="Xu hướng theo tháng" type="month" periods={model.months} />
        </div>
        <section className="tanooki-habit-panel tanooki-stat-comparison" aria-labelledby="habit-stat-comparison-heading">
          <div className="tanooki-stat-section-heading">
            <div><h2 id="habit-stat-comparison-heading"><CircleCheck size={19} aria-hidden="true" />So sánh thói quen</h2><p>Chạm để xem lịch sử riêng từng Habit.</p></div>
            <div className="tanooki-stat-period-switch" role="group" aria-label="Khoảng thời gian so sánh">
              <button type="button" aria-pressed={comparisonPeriod === 'week'} className={comparisonPeriod === 'week' ? 'is-active' : ''} onClick={() => setComparisonPeriod('week')}>Tuần</button>
              <button type="button" aria-pressed={comparisonPeriod === 'month'} className={comparisonPeriod === 'month' ? 'is-active' : ''} onClick={() => setComparisonPeriod('month')}>Tháng</button>
            </div>
          </div>
          <div className="tanooki-stat-comparison-list">
            {comparisons.map((habit) => <button key={habit.id} type="button" className="tanooki-stat-comparison-row" aria-label={'Xem chi tiết ' + habit.name + ', ' + habit.completed + '/' + habit.scheduled + ' ngày theo lịch, ' + percentage(habit.rate)} onClick={() => onOpenHabit(habit.id)}>
              <span className="tanooki-stat-habit-icon" aria-hidden="true">{habit.icon}</span>
              <span className="tanooki-stat-habit-info"><strong>{habit.name}</strong><small>{habit.status === 'paused' ? 'Đang tạm dừng · ' : ''}{habit.completed}/{habit.scheduled} ngày</small><span className="tanooki-stat-progress-track"><span style={{ width: String(habit.rate ?? 0) + '%', backgroundColor: habit.color }} /></span></span>
              <span className="tanooki-stat-rate">{percentage(habit.rate)}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>)}
          </div>
          <p className="tanooki-stat-footnote"><CalendarDays size={14} aria-hidden="true" />Không có ngày theo lịch được hiển thị bằng dấu —, không tính là 0%. Thói quen đã lưu trữ không nằm trong bảng so sánh.</p>
        </section>
      </>}
  </div>;
}
