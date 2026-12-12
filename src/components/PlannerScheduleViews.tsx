import { useEffect, useRef } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Plus } from 'lucide-react';
import { getPlannerCalendarDays, getPlannerDayAgenda, getPlannerMonthBounds, getPlannerTimeline } from '@/features/planner/calendarModel.mjs';
import type { PlannerTask } from '@/features/planner/types';

type CommonScheduleProps = {
  tasks: PlannerTask[];
  month: string;
  today: string;
  readonly: boolean;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  onEditTask: (task: PlannerTask) => void;
  onAddTask: (date: string) => void;
  onToggleDone: (task: PlannerTask) => void;
};

const monthNames = ['Tháng 1','Tháng 2','Tháng 3','Tháng 4','Tháng 5','Tháng 6','Tháng 7','Tháng 8','Tháng 9','Tháng 10','Tháng 11','Tháng 12'];
const dayNames = ['T2','T3','T4','T5','T6','T7','CN'];
const prettyDate = (date: string) => date.slice(8,10) + '/' + date.slice(5,7) + '/' + date.slice(0,4);
const taskKindName = { due: 'Deadline', start: 'Bắt đầu', ongoing: 'Đang thực hiện' } as const;

function ScheduleMonthHeader({ month, today, onPreviousMonth, onNextMonth, onToday }: Pick<CommonScheduleProps,'month'|'today'|'onPreviousMonth'|'onNextMonth'|'onToday'>) {
  const bounds = getPlannerMonthBounds(month);
  return <div className="tanooki-planner-schedule-header">
    <div>
      <strong>{bounds ? monthNames[Number(month.slice(5))-1] + ' ' + month.slice(0,4) : month}</strong>
      <span>{today===month+'-01' ? 'Hôm nay là ngày đầu tháng' : 'Chọn một ngày để xem các công việc'}</span>
    </div>
    <div className="tanooki-planner-schedule-nav">
      <button type="button" aria-label="Tháng trước" onClick={onPreviousMonth}><ChevronLeft size={20} aria-hidden="true" /></button>
      <button type="button" className="is-today" onClick={onToday}>Hôm nay</button>
      <button type="button" aria-label="Tháng sau" onClick={onNextMonth}><ChevronRight size={20} aria-hidden="true" /></button>
    </div>
  </div>;
}

export function PlannerCalendarView(props: CommonScheduleProps & {
  selectedDate: string;
  onSelectDate: (date: string) => void;
}) {
  const { tasks,month,today,selectedDate,readonly,onSelectDate,onEditTask,onAddTask,onToggleDone }=props;
  const days=getPlannerCalendarDays(tasks,month,today);
  const agenda=getPlannerDayAgenda(tasks,selectedDate);
  const missingSchedule=tasks.filter(task=>!task.start_date && !task.due_date).length;
  return <section className="tanooki-planner-calendar" aria-label="Lịch công việc">
    <ScheduleMonthHeader {...props} />
    <div className="tanooki-planner-calendar-month">
      <div className="tanooki-planner-calendar-weekdays" aria-hidden="true">
        {dayNames.map(day=><span key={day}>{day}</span>)}
      </div>
      <div className="tanooki-planner-calendar-grid">
        {days.map(day=><button type="button" key={day.date}
          className={'tanooki-planner-calendar-day'+(day.inMonth?'':' is-other-month')+
            (day.isToday?' is-today':'')+(day.date===selectedDate?' is-selected':'')}
          aria-label={prettyDate(day.date)+', '+day.total+' công việc'}
          aria-pressed={day.date===selectedDate}
          onClick={()=>onSelectDate(day.date)}>
          <span className="tanooki-planner-calendar-day-number">{day.day}</span>
          {day.total>0 && <span className="tanooki-planner-calendar-dots" aria-hidden="true">
            <i className={day.hasOverdue?'is-overdue':'is-active'} />
            {day.total>1 && <b>{day.total}</b>}
          </span>}
        </button>)}
      </div>
    </div>
    <div className="tanooki-planner-agenda">
      <div className="tanooki-planner-agenda-header">
        <div><h4>{selectedDate===today?'Hôm nay · ':''}{prettyDate(selectedDate)}</h4>
          <p>{agenda.length?agenda.length+' công việc theo lịch':'Không có việc trong ngày này'}</p>
        </div>
        <button type="button" disabled={readonly} className="tanooki-planner-agenda-add"
          onClick={()=>onAddTask(selectedDate)}><Plus size={16} aria-hidden="true" /> Thêm việc</button>
      </div>
      {agenda.length ? <div className="tanooki-planner-agenda-list">
        {agenda.map(({task,kind})=><article key={task.id} className={'tanooki-planner-agenda-item is-'+task.status}>
          <button type="button" disabled={readonly}
            aria-label={(task.status==='done'?'Bỏ hoàn thành ':'Hoàn thành ')+task.title}
            onClick={()=>onToggleDone(task)}>{task.status==='done'?<CheckCircle2 size={20}/>:<Circle size={20}/>}</button>
          <button type="button" className="tanooki-planner-agenda-details" disabled={readonly} onClick={()=>onEditTask(task)}>
            <strong>{task.title}</strong><span>{taskKindName[kind]}{task.priority==='high'?' · Ưu tiên cao':''}</span>
          </button>
          {kind==='due' && <span className="tanooki-planner-agenda-due">Hạn</span>}
        </article>)}
      </div> : <p className="tanooki-planner-agenda-empty">Nhấn “Thêm việc” để đặt một deadline cho ngày đã chọn.</p>}
      {missingSchedule>0 && <p className="tanooki-planner-unscheduled-note">
        {missingSchedule} công việc chưa đặt ngày bắt đầu hoặc deadline nên chưa xuất hiện trên lịch.
      </p>}
    </div>
  </section>;
}

export function PlannerTimelineView(props: CommonScheduleProps) {
  const {tasks,month,today,readonly,onEditTask,onAddTask}=props;
  const timeline=getPlannerTimeline(tasks,month,today);
  const width=timeline.days.length*36;
  const scrollRef=useRef<HTMLDivElement | null>(null);
  useEffect(()=>{
    const element=scrollRef.current;
    if(!element) return;
    element.scrollLeft=timeline.todayIndex<0 ? 0 :
      Math.max(0,175+timeline.todayIndex*36-element.clientWidth/2);
  },[month,today,timeline.todayIndex]);
  return <section className="tanooki-planner-timeline" aria-label="Timeline dự án">
    <ScheduleMonthHeader {...props} />
    <p className="tanooki-planner-timeline-help">
      Thanh thể hiện khoảng từ ngày bắt đầu đến deadline. Công việc chỉ có một ngày sẽ hiện thành một mốc.
    </p>
    <div ref={scrollRef} className="tanooki-planner-timeline-scroll" role="region" tabIndex={0}
      aria-label="Timeline cuộn ngang để xem các ngày trong tháng">
      <div className="tanooki-planner-timeline-content" style={{width:width+175}}>
        <div className="tanooki-planner-timeline-heading">
          <div className="tanooki-planner-timeline-task-label is-heading">Công việc</div>
          <div className="tanooki-planner-timeline-days" style={{width}}>
            {timeline.days.map((date,i)=><span key={date} title={prettyDate(date)}
              className={(date===today?'is-today ':'')+([0,6].includes((new Date(date+'T00:00:00Z').getUTCDay()+6)%7)?'is-weekend':'')}
              style={{left:i*36,width:36}}>{date.slice(8)}</span>)}
          </div>
        </div>
        {timeline.rows.map(row=><div key={row.task.id} className="tanooki-planner-timeline-row">
          <button type="button" className="tanooki-planner-timeline-task-label"
            disabled={readonly} title={row.task.title} onClick={()=>onEditTask(row.task)}>
            {row.task.title}</button>
          <div className="tanooki-planner-timeline-track" style={{width}}>
            {timeline.todayIndex>=0 && <i className="tanooki-planner-timeline-today-line" aria-hidden="true"
              style={{left:timeline.todayIndex*36+18}} />}
            <button type="button" disabled={readonly}
              onClick={()=>onEditTask(row.task)}
              aria-label={'Sửa '+row.task.title+', từ '+prettyDate(row.start)+' đến '+prettyDate(row.end)}
              title={prettyDate(row.start)+' – '+prettyDate(row.end)}
              className={'tanooki-planner-timeline-bar is-'+row.task.status+(row.isOverdue?' is-overdue':'')+
                (row.isMilestone?' is-milestone':'')}
              style={{left:row.left*36+3,width:Math.max(30,row.span*36-6)}}>
              <span>{row.span>3?row.task.title:''}</span>
            </button>
          </div>
        </div>)}
        {!timeline.rows.length && <p className="tanooki-planner-timeline-empty">Không có công việc nào trong tháng này.</p>}
      </div>
    </div>
    <div className="tanooki-planner-timeline-footer">
      <span><i className="is-todo" /> Cần làm</span><span><i className="is-doing" /> Đang làm</span><span><i className="is-done" /> Hoàn thành</span>
    </div>
    <div className="tanooki-planner-timeline-summary">
      <p>{timeline.rows.length} công việc trong tháng · {timeline.outsideCount} công việc ở tháng khác
        {timeline.unscheduled.length?' · '+timeline.unscheduled.length+' chưa có lịch':''}</p>
      <button type="button" disabled={readonly} onClick={()=>onAddTask(today)}><Plus size={16}/> Thêm việc hôm nay</button>
    </div>
    {timeline.unscheduled.length>0 && <details className="tanooki-planner-timeline-backlog">
      <summary>{timeline.unscheduled.length} công việc chưa có lịch</summary>
      <div>{timeline.unscheduled.map(task=><button type="button" disabled={readonly} key={task.id}
        onClick={()=>onEditTask(task)}>{task.title}</button>)}</div>
    </details>}
  </section>;
}
