import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive, BarChart3, CalendarCheck, CalendarDays, Check, ChevronLeft, ChevronRight,
  Circle, CircleCheck, Clock3, Flame, LoaderCircle, MoreHorizontal,
  Plus, Trophy, WifiOff, X,
} from 'lucide-react';
import { useHabits } from '@/features/habits/useHabits';
import { listHabitLogs, listHabitSchedules } from '@/features/habits/services';
import type { CreateHabitInput, Habit, HabitDate, HabitSchedulePeriod, UpdateHabitInput } from '@/features/habits/types';
import { HABIT_WEEKDAYS, addHabitDays, dateInTimezone, getHabitMetrics, getWeekHabitDate, isHabitDateScheduled, startOfHabitWeek } from '@/features/habits/dashboardModel.mjs';
import { TanookiMark } from '@/components/TanookiBrand';
import { HabitDetail } from '@/components/HabitDetail';
import { HabitStatistics } from '@/components/HabitStatistics';

interface HabitTrackerDashboardProps {
  userId: string;
  onBackToHome: () => void;
  initialHabitId?: string | null;
}

interface HabitHistory {
  schedules: HabitSchedulePeriod[];
  logs: Awaited<ReturnType<typeof listHabitLogs>>;
}

const habitColors = ['#C94A3D', '#D98245', '#C49A52', '#6B4A3A', '#558B68', '#547E9D'];
const weekdayOptions = HABIT_WEEKDAYS;

function titleDate(date: HabitDate) {
  return new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long', day: 'numeric', month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function shortDate(date: HabitDate) {
  return new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00.000Z`));
}

function scheduleLabel(periods: HabitSchedulePeriod[]) {
  const period = periods[periods.length - 1];
  if (!period) return 'Chưa có lịch lặp';
  if (period.is_paused) return 'Đang tạm dừng';
  if (period.weekdays.length === 7) return 'Hằng ngày';
  return weekdayOptions.filter(({ value }) => period.weekdays.includes(value)).map(({ short }) => short).join(' · ');
}

function daysBetween(from: HabitDate, through: HabitDate) {
  const dates: HabitDate[] = [];
  for (let date = from; date <= through; date = addHabitDays(date, 1)) dates.push(date);
  return dates;
}

export function HabitTrackerDashboard({ userId, onBackToHome, initialHabitId }: HabitTrackerDashboardProps) {
  const habitState = useHabits(userId);
  const [history, setHistory] = useState<Record<string, HabitHistory>>({});
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedHabitId, setSelectedHabitId] = useState<string | null>(initialHabitId ?? null);
  const [showStatistics, setShowStatistics] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  useEffect(() => {
    // Deep links from notificationclick are one-time selections.
    const url = new URL(window.location.href);
    if (url.searchParams.has('habit')) {
      url.searchParams.delete('habit');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, []);

  useEffect(() => {
    let current = true;
    if (!habitState.habits.length) {
      setHistory({});
      setHistoryLoading(false);
      setHistoryError(null);
      return () => { current = false; };
    }

    setHistoryLoading(true);
    setHistoryError(null);
    void Promise.all(habitState.habits.map(async (habit) => {
      const today = dateInTimezone(new Date(), habit.timezone);
      const [schedules, logs] = await Promise.all([
        listHabitSchedules(habit.id),
        listHabitLogs(habit.id, habit.start_date, today),
      ]);
      return [habit.id, { schedules, logs }] as const;
    })).then((entries) => {
      if (current) setHistory(Object.fromEntries(entries));
    }).catch((cause: unknown) => {
      if (current) setHistoryError(cause instanceof Error ? cause.message : 'Không thể tải lịch sử thói quen.');
    }).finally(() => {
      if (current) setHistoryLoading(false);
    });
    return () => { current = false; };
  }, [habitState.habits]);

  useEffect(() => {
    if (!formOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFormOpen(false);
        setEditingHabit(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formOpen]);

  useEffect(() => {
    if (!menuFor) return undefined;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.tanooki-habit-menu-wrap')) return;
      setMenuFor(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuFor(null);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuFor]);

  const todayByHabit = useMemo(() => Object.fromEntries(habitState.habits.map((habit) => [
    habit.id,
    getHabitMetrics(habit, history[habit.id]?.schedules ?? [], history[habit.id]?.logs ?? [], dateInTimezone(new Date(), habit.timezone)),
  ])), [habitState.habits, history]);

  const activeHabits = habitState.habits.filter((habit) => habit.status === 'active');
  const visibleHabits = habitState.habits.filter((habit) => habit.status !== 'archived');
  const todayRows = activeHabits.filter((habit) => todayByHabit[habit.id]?.todayScheduled);
  const completeToday = todayRows.filter((habit) => todayByHabit[habit.id]?.completedToday).length;
  const currentStreak = Math.max(0, ...activeHabits.map((habit) => todayByHabit[habit.id]?.currentStreak ?? 0));
  const longestStreak = Math.max(0, ...visibleHabits.map((habit) => todayByHabit[habit.id]?.longestStreak ?? 0));
  const weekTotals = activeHabits.reduce((total, habit) => {
    const today = todayByHabit[habit.id]?.today ?? dateInTimezone(new Date(), habit.timezone);
    const start = startOfHabitWeek(today);
    const scheduled = daysBetween(start, today).filter((date) => todayByHabit[habit.id]?.scheduledDates.includes(date));
    total.opportunities += scheduled.length;
    total.completed += scheduled.filter((date) => todayByHabit[habit.id]?.completedDates.has(date)).length;
    return total;
  }, { completed: 0, opportunities: 0 });
  const weekRate = weekTotals.opportunities
    ? Math.round(weekTotals.completed * 100 / weekTotals.opportunities)
    : 0;
  const localToday = dateInTimezone();
  const displayWeekStart = startOfHabitWeek(localToday);
  const weekEnd = addHabitDays(displayWeekStart, 6);
  const weekRangeLabel = `${shortDate(addHabitDays(displayWeekStart, weekOffset * 7))} – ${shortDate(addHabitDays(weekEnd, weekOffset * 7))}`;
  const localizedToday = titleDate(localToday);

  const closeForm = () => {
    setFormOpen(false);
    setEditingHabit(null);
  };

  const saveHabit = async (input: CreateHabitInput | UpdateHabitInput) => {
    if (editingHabit) {
      await habitState.update(editingHabit.id, input as UpdateHabitInput);
    } else {
      await habitState.create(input as CreateHabitInput);
    }
    closeForm();
  };

  const toggleCheckIn = async (habit: Habit, date: HabitDate, completed: boolean) => {
    try {
      if (completed) await habitState.undoCheckIn(habit.id, date);
      else await habitState.checkIn(habit.id, date);
    } catch {
      // The hook exposes the failure and keeps the server state authoritative.
    }
  };

  const changeStatus = async (habit: Habit, status: 'active' | 'paused' | 'archived') => {
    setMenuFor(null);
    try { await habitState.update(habit.id, { status }); } catch { /* Error is shown from the shared hook. */ }
  };

  const openCreateForm = () => {
    setEditingHabit(null);
    setFormOpen(true);
  };

  const openEditForm = (habit: Habit) => {
    setMenuFor(null);
    setEditingHabit(habit);
    setFormOpen(true);
  };

  const retry = () => { void habitState.refresh().catch(() => undefined); };
  const selectedHabit = habitState.habits.find((habit) => habit.id === selectedHabitId);

  if (selectedHabit) {
    return <section className="tanooki-habits-dashboard" aria-label={`Chi tiết thói quen ${selectedHabit.name}`}>
      <HabitDetail
        habit={selectedHabit}
        history={history[selectedHabit.id]}
        loading={historyLoading}
        saving={habitState.saving}
        isOnline={habitState.isOnline}
        error={historyError || habitState.error}
        onRetry={retry}
        onBack={() => setSelectedHabitId(null)}
        onBackToHome={onBackToHome}
        onToggleCheckIn={(date, completed) => toggleCheckIn(selectedHabit, date, completed)}
      />
    </section>;
  }

  if (showStatistics) {
    return <section className="tanooki-habits-dashboard" aria-label="Thống kê Habit Tracker">
      <HabitStatistics
        habits={habitState.habits}
        history={history}
        loading={habitState.loading || historyLoading}
        isOnline={habitState.isOnline}
        error={historyError || habitState.error}
        onRetry={retry}
        onBack={() => setShowStatistics(false)}
        onBackToHome={onBackToHome}
        onOpenHabit={setSelectedHabitId}
      />
    </section>;
  }

  return <section className="tanooki-habits-dashboard" aria-labelledby="habits-page-title">
    <div className="tanooki-habits-content">
      <button type="button" className="tanooki-habit-mobile-brand" onClick={onBackToHome} aria-label="Về trang chủ Tanooki"><TanookiMark /><span>Tanooki</span></button>
      <header className="tanooki-habits-header">
        <div className="tanooki-habits-title-copy">
          <div className="tanooki-habits-title-line"><CalendarCheck size={30} aria-hidden="true" /><h1 id="habits-page-title">Thói quen</h1></div>
          <p>Xây dựng thói quen tốt, từng ngày một.</p>
        </div>
        <div className="tanooki-habits-header-actions">
          <button type="button" className="tanooki-habit-secondary-button tanooki-habit-statistics-link" onClick={() => setShowStatistics(true)} aria-label="Mở thống kê thói quen"><BarChart3 size={18} aria-hidden="true" />Thống kê</button>
          <button type="button" className="tanooki-habit-primary-button" onClick={openCreateForm}>
            <Plus size={18} aria-hidden="true" /> Thói quen mới
          </button>
        </div>
      </header>

      {!habitState.isOnline && <div className="tanooki-habit-notice is-offline" role="status"><WifiOff size={17} />Đang ngoại tuyến. Habit Tracker cần kết nối mạng để đồng bộ.</div>}
      {(habitState.error || historyError) && <div className="tanooki-habit-notice is-error" role="alert"><span>{historyError || habitState.error}</span><button type="button" onClick={retry}>Thử lại</button></div>}

      <div className="tanooki-habit-summary" aria-label="Tổng quan thói quen">
        <SummaryCard icon={<Flame />} tone="red" label="Chuỗi hiện tại" value={`${currentStreak} ngày`} />
        <SummaryCard icon={<Trophy />} tone="ochre" label="Chuỗi dài nhất" value={`${longestStreak} ngày`} />
        <SummaryCard icon={<CircleCheck />} tone="green" label="Hoàn thành tuần này" value={`${weekRate}%`} />
        <SummaryCard icon={<CalendarDays />} tone="red" label="Thói quen đang theo dõi" value={`${activeHabits.length}`} />
      </div>

      <div className="tanooki-habit-main-grid">
        <section className="tanooki-habit-panel tanooki-habit-today-panel" aria-labelledby="habit-today-title">
          <div className="tanooki-habit-panel-heading">
            <h2 id="habit-today-title"><CircleCheck size={20} />Hôm nay <span className="tanooki-habit-heading-date">· {localizedToday}</span></h2>
            <span className="tanooki-habit-count">{completeToday}/{todayRows.length} hoàn thành</span>
          </div>
          <div className="tanooki-habit-progress-track" role="progressbar" aria-label="Tiến độ hôm nay" aria-valuemin={0} aria-valuemax={todayRows.length} aria-valuenow={completeToday}>
            <span style={{ width: `${todayRows.length ? (completeToday / todayRows.length) * 100 : 0}%` }} />
          </div>
          {habitState.loading || historyLoading ? <LoadingState label="Đang tải thói quen…" /> : todayRows.length ? <div className="tanooki-habit-today-list">
            {todayRows.map((habit) => {
              const metrics = todayByHabit[habit.id];
              const done = metrics?.completedToday ?? false;
              return <div key={habit.id} className={`tanooki-habit-today-row${done ? ' is-complete' : ''}`}>
                <button type="button" className={`tanooki-habit-check${done ? ' is-checked' : ''}`} aria-label={`${done ? 'Bỏ check-in' : 'Check-in'} ${habit.name} hôm nay`} aria-pressed={done} disabled={habitState.saving} onClick={() => void toggleCheckIn(habit, metrics!.today, done)}>
                  {done && <Check size={17} strokeWidth={3} aria-hidden="true" />}
                </button>
                <span className="tanooki-habit-emoji" aria-hidden="true">{habit.icon}</span>
                <button type="button" className="tanooki-habit-today-copy tanooki-habit-open-detail" onClick={() => setSelectedHabitId(habit.id)} aria-label={`Xem chi tiết ${habit.name}`}><strong>{habit.name}</strong><span>{scheduleLabel(history[habit.id]?.schedules ?? [])}</span></button>
                <span className="tanooki-habit-streak"><Flame size={16} fill="currentColor" aria-hidden="true" />{metrics?.currentStreak ?? 0} ngày</span>
              </div>;
            })}
          </div> : <EmptyState
            loading={false}
            hasHabits={activeHabits.length > 0}
            onCreate={openCreateForm}
            label={activeHabits.length ? 'Hôm nay không có thói quen nào trong lịch.' : 'Bắt đầu bằng một thói quen nhỏ mỗi ngày.'}
          />}
        </section>

        <section className="tanooki-habit-panel tanooki-habit-week-panel" aria-labelledby="habit-week-title">
          <div className="tanooki-habit-panel-heading tanooki-habit-week-heading">
            <h2 id="habit-week-title">Tiến độ 7 ngày</h2>
            <div className="tanooki-habit-week-nav" aria-label="Chọn tuần">
              <button type="button" aria-label="Tuần trước" title="Tuần trước" onClick={() => setWeekOffset((offset) => offset - 1)}><ChevronLeft size={19} /></button>
              <span>{weekRangeLabel}</span>
              <button type="button" aria-label="Tuần sau" title="Tuần sau" disabled={weekOffset >= 1} onClick={() => setWeekOffset((offset) => Math.min(1, offset + 1))}><ChevronRight size={19} /></button>
            </div>
          </div>
          {historyLoading ? <LoadingState label="Đang tải tiến độ…" /> : visibleHabits.length ? <div className="tanooki-habit-week-grid" role="table" aria-label="Tiến độ 7 ngày theo thói quen">
            <div className="tanooki-habit-week-row is-header" role="row">
              <span role="columnheader" className="tanooki-habit-week-label-spacer" aria-label="Thói quen" />
              {weekdayOptions.map(({ value, short }) => {
                const date = getWeekHabitDate(displayWeekStart, weekOffset, value - 1);
                return <span key={value} role="columnheader" className={date === localToday ? 'is-today' : ''}><b>{short}</b></span>;
              })}
            </div>
            {visibleHabits.map((habit) => {
              const metrics = todayByHabit[habit.id];
              const start = startOfHabitWeek(metrics?.today ?? localToday);
              const schedules = history[habit.id]?.schedules ?? [];
              return <div key={habit.id} className={`tanooki-habit-week-row${habit.status !== 'active' ? ' is-inactive' : ''}`} role="row">
                <span role="rowheader" className="tanooki-habit-week-icon" title={habit.name} aria-label={habit.name}>{habit.icon}</span>
                {weekdayOptions.map(({ value, label }) => {
                  const date = getWeekHabitDate(start, weekOffset, value - 1);
                  const scheduled = habit.status === 'active' && isHabitDateScheduled(date, schedules);
                  const complete = metrics?.completedDates.has(date) ?? false;
                  const future = date > (metrics?.today ?? localToday);
                  const cellLabel = `${habit.name}, ${label} ${shortDate(date)}: ${!scheduled ? (habit.status === 'active' ? 'không theo lịch' : 'đang tạm dừng') : complete ? 'đã hoàn thành' : future ? 'ngày trong tương lai' : 'chưa hoàn thành'}`;
                  return scheduled ? <button key={value} type="button" role="cell" className={`tanooki-habit-week-cell is-scheduled${complete ? ' is-complete' : ''}${date === (metrics?.today ?? localToday) ? ' is-today' : ''}`} aria-label={cellLabel} aria-pressed={complete} title={cellLabel} disabled={future || habitState.saving} onClick={() => void toggleCheckIn(habit, date, complete)}>
                    {complete ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
                  </button> : <span key={value} role="cell" className={`tanooki-habit-week-cell is-unscheduled${future ? ' is-future' : ''}`} aria-label={cellLabel} title={cellLabel}><span aria-hidden="true">{habit.status === 'active' ? '–' : '·'}</span></span>;
                })}
              </div>;
            })}
          </div> : <p className="tanooki-habit-inline-empty">Tạo Habit để xem tiến độ từng ngày.</p>}
        </section>

        <section className="tanooki-habit-panel tanooki-habit-list-panel" aria-labelledby="habit-list-title">
          <div className="tanooki-habit-panel-heading">
            <h2 id="habit-list-title"><span className="tanooki-habit-list-mark" aria-hidden="true">☷</span>Thói quen của tôi ({visibleHabits.length})</h2>
          </div>
          {habitState.loading || historyLoading ? <LoadingState label="Đang tải danh sách…" /> : visibleHabits.length ? <div className="tanooki-habit-list">
            {visibleHabits.map((habit) => {
              const metrics = todayByHabit[habit.id];
              return <article key={habit.id} className={`tanooki-habit-list-row${habit.status === 'paused' ? ' is-paused' : ''}`}>
                <span className="tanooki-habit-emoji" aria-hidden="true">{habit.icon}</span>
                <button type="button" className="tanooki-habit-list-name tanooki-habit-open-detail" onClick={() => setSelectedHabitId(habit.id)} aria-label={`Xem chi tiết ${habit.name}`}><strong>{habit.name}</strong><span>{scheduleLabel(history[habit.id]?.schedules ?? [])}</span></button>
                <span className="tanooki-habit-list-streak"><Flame size={15} fill="currentColor" aria-hidden="true" />{metrics?.currentStreak ?? 0} ngày</span>
                <span className="tanooki-habit-list-rate">{metrics?.completionRate ?? 0}%</span>
                <div className="tanooki-habit-menu-wrap">
                  <button type="button" className="tanooki-habit-menu-trigger" aria-label={`Thao tác ${habit.name}`} aria-haspopup="menu" aria-expanded={menuFor === habit.id} onClick={() => setMenuFor((current) => current === habit.id ? null : habit.id)}><MoreHorizontal size={19} /></button>
                  {menuFor === habit.id && <div className="tanooki-habit-action-menu" role="menu" aria-label={`Thao tác ${habit.name}`}>
                    <button type="button" role="menuitem" onClick={() => { setMenuFor(null); setSelectedHabitId(habit.id); }}>Xem chi tiết</button>
                    <button type="button" role="menuitem" onClick={() => openEditForm(habit)}>Chỉnh sửa</button>
                    <button type="button" role="menuitem" onClick={() => void changeStatus(habit, habit.status === 'paused' ? 'active' : 'paused')}>{habit.status === 'paused' ? 'Tiếp tục' : 'Tạm dừng'}</button>
                    <button type="button" role="menuitem" onClick={() => void changeStatus(habit, 'archived')}><Archive size={14} />Lưu trữ</button>
                  </div>}
                </div>
              </article>;
            })}
          </div> : <EmptyState loading={false} hasHabits={false} onCreate={openCreateForm} label="Bạn chưa tạo thói quen nào." />}
        </section>

        <aside className="tanooki-habit-quote" aria-label="Lời nhắc Tanooki">
          <div className="tanooki-habit-quote-mark" aria-hidden="true">“</div>
          <div className="tanooki-habit-quote-copy"><p>Mỗi ngày một chút,<br />thói quen nhỏ tạo nên<br />thay đổi lớn.</p><span>Tanooki</span></div>
          <TanookiMark />
        </aside>
      </div>
    </div>

    {formOpen && <HabitFormDialog
      key={editingHabit?.id ?? 'new'}
      habit={editingHabit}
      history={editingHabit ? history[editingHabit.id] : undefined}
      saving={habitState.saving}
      error={habitState.error}
      onClose={closeForm}
      onSave={saveHabit}
    />}
  </section>;
}

function SummaryCard({ icon, tone, label, value }: { icon: React.ReactNode; tone: string; label: string; value: string }) {
  return <article className="tanooki-habit-summary-card"><span className={`tanooki-habit-summary-icon tone-${tone}`} aria-hidden="true">{icon}</span><span className="tanooki-habit-summary-copy"><span>{label}</span><strong>{value}</strong></span></article>;
}

function LoadingState({ label }: { label: string }) {
  return <div className="tanooki-habit-loading" role="status"><LoaderCircle size={18} className="animate-spin" />{label}</div>;
}

function EmptyState({ loading, hasHabits, onCreate, label }: { loading: boolean; hasHabits: boolean; onCreate: () => void; label: string }) {
  if (loading) return <LoadingState label={label} />;
  return <div className="tanooki-habit-empty"><p>{label}</p>{!hasHabits && <button type="button" onClick={onCreate}><Plus size={15} />Tạo thói quen đầu tiên</button>}</div>;
}

function HabitFormDialog({
  habit,
  history,
  saving,
  error,
  onClose,
  onSave,
}: {
  habit: Habit | null;
  history?: HabitHistory;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (input: CreateHabitInput | UpdateHabitInput) => Promise<void>;
}) {
  const timezone = habit?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Tokyo';
  const [name, setName] = useState(habit?.name ?? '');
  const [icon, setIcon] = useState(habit?.icon ?? '📚');
  const [color, setColor] = useState(habit?.color ?? habitColors[0]);
  const [startDate, setStartDate] = useState(habit?.start_date ?? dateInTimezone(new Date(), timezone));
  const [weekdays, setWeekdays] = useState<number[]>(history?.schedules[history.schedules.length - 1]?.weekdays ?? [1, 2, 3, 4, 5, 6, 7]);
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      setFormError('Nhập tên thói quen để tiếp tục.');
      return;
    }
    if (!habit && !weekdays.length) {
      setFormError('Chọn ít nhất một ngày lặp lại.');
      return;
    }
    setFormError(null);
    try {
      if (habit) await onSave({ name: name.trim(), icon: icon.trim() || '📚', color });
      else await onSave({ name: name.trim(), icon: icon.trim() || '📚', color, timezone, start_date: startDate, weekdays: weekdays as CreateHabitInput['weekdays'] });
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Không thể lưu thói quen.');
    }
  };

  return <div className="tanooki-habit-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="tanooki-habit-dialog" role="dialog" aria-modal="true" aria-labelledby="habit-form-title">
      <header><div><h2 id="habit-form-title">{habit ? 'Chỉnh sửa thói quen' : 'Thói quen mới'}</h2><p>{habit ? 'Cập nhật thông tin thói quen.' : 'Bắt đầu với một việc nhỏ bạn muốn duy trì.'}</p></div><button type="button" aria-label="Đóng" onClick={onClose}><X size={19} /></button></header>
      <form onSubmit={(event) => void submit(event)}>
        <label className="tanooki-habit-form-field"><span>Tên thói quen</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Ví dụ: Đọc sách" required /></label>
        <div className="tanooki-habit-form-row">
          <label className="tanooki-habit-form-field is-icon"><span>Biểu tượng</span><input value={icon} onChange={(event) => setIcon(event.target.value)} maxLength={8} aria-label="Biểu tượng thói quen" /></label>
          <div className="tanooki-habit-form-field"><span>Màu sắc</span><div className="tanooki-habit-color-options" role="radiogroup" aria-label="Màu thói quen">
            {habitColors.map((value) => <button key={value} type="button" role="radio" aria-checked={color === value} aria-label={`Chọn màu ${value}`} className={color === value ? 'is-selected' : ''} style={{ '--habit-color': value } as React.CSSProperties} onClick={() => setColor(value)} />)}
          </div></div>
        </div>
        {habit ? <div className="tanooki-habit-form-note"><Clock3 size={16} /><span>Lịch lặp hiện tại: <strong>{scheduleLabel(history?.schedules ?? [])}</strong>. Lịch sử đã bắt đầu được giữ nguyên.</span></div> : <>
          <label className="tanooki-habit-form-field"><span>Bắt đầu từ</span><input type="date" value={startDate} max={dateInTimezone(new Date(), timezone)} onChange={(event) => setStartDate(event.target.value)} required /></label>
          <fieldset className="tanooki-habit-weekday-field"><legend>Lặp lại</legend><div>{weekdayOptions.map(({ value, short, label }) => <button key={value} type="button" className={weekdays.includes(value) ? 'is-selected' : ''} aria-pressed={weekdays.includes(value)} aria-label={label} onClick={() => setWeekdays((selected) => selected.includes(value) ? selected.filter((day) => day !== value) : [...selected, value].sort((a, b) => a - b))}>{short}</button>)}</div></fieldset>
          <p className="tanooki-habit-timezone-note">Múi giờ: {timezone}</p>
        </>}
        {(formError || error) && <p className="tanooki-habit-form-error" role="alert">{formError || error}</p>}
        <footer><button type="button" className="tanooki-habit-secondary-button" onClick={onClose} disabled={saving}>Hủy</button><button type="submit" className="tanooki-habit-primary-button" disabled={saving}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{habit ? 'Lưu thay đổi' : 'Tạo thói quen'}</button></footer>
      </form>
    </section>
  </div>;
}
