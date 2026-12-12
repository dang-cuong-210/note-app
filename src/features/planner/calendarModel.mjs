/** Pure, timezone-stable calendar and Timeline selectors for date-only Planner fields. */
const ONE_DAY = 86_400_000;

export function validPlannerDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year,month,day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year && date.getUTCMonth()===month-1 && date.getUTCDate()===day;
}

export function dateOrdinal(value) {
  if (!validPlannerDate(value)) return null;
  const [year,month,day]=value.split('-').map(Number);
  return Math.floor(Date.UTC(year,month-1,day)/ONE_DAY);
}
export function ordinalDate(value) {
  return new Date(value*ONE_DAY).toISOString().slice(0,10);
}
export function offsetPlannerDate(value,days) {
  const number=dateOrdinal(value);
  return number===null ? null : ordinalDate(number+days);
}
export function plannerMonthKey(date) {
  return validPlannerDate(date) ? date.slice(0,7) : null;
}
export function offsetPlannerMonth(month,offset) {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const [y,m]=month.split('-').map(Number);
  if (m<1||m>12) return null;
  const date=new Date(Date.UTC(y,m-1+offset,1));
  return date.toISOString().slice(0,7);
}
export function getPlannerMonthBounds(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year,m]=month.split('-').map(Number);
  const days=new Date(Date.UTC(year,m,0)).getUTCDate();
  const first=month+'-01';
  return { first,last:month+'-'+String(days).padStart(2,'0'),days };
}
export function validatePlannerDateRange(start,due) {
  if (start && !validPlannerDate(start)) return 'Ngày bắt đầu không hợp lệ.';
  if (due && !validPlannerDate(due)) return 'Deadline không hợp lệ.';
  if (start && due && start>due) return 'Deadline phải bằng hoặc sau ngày bắt đầu.';
  return null;
}
export function getPlannerTaskInterval(task) {
  const start=validPlannerDate(task.start_date) ? task.start_date : null;
  const due=validPlannerDate(task.due_date) ? task.due_date : null;
  if (!start && !due) return null;
  if (start && due && start>due) return null;
  return { start:start??due, end:due??start, hasStart:Boolean(start), hasDue:Boolean(due) };
}

export function getPlannerDayAgenda(tasks,date) {
  if (!validPlannerDate(date)) return [];
  const priorities={ high:0, normal:1, low:2 };
  return tasks.flatMap(task=>{
    const interval=getPlannerTaskInterval(task);
    if (!interval || interval.start>date || interval.end<date) return [];
    const kind=task.due_date===date?'due':task.start_date===date?'start':'ongoing';
    return [{task,kind}];
  }).sort((a,b)=>{
    const ranks={due:0,start:1,ongoing:2};
    return ranks[a.kind]-ranks[b.kind] ||
      Number(a.task.status==='done')-Number(b.task.status==='done') ||
      (priorities[a.task.priority]??1)-(priorities[b.task.priority]??1) ||
      a.task.title.localeCompare(b.task.title);
  });
}

export function getPlannerCalendarDays(tasks,month,today) {
  const bounds=getPlannerMonthBounds(month);
  if (!bounds) return [];
  const firstOrdinal=dateOrdinal(bounds.first);
  const mondayOffset=(new Date(firstOrdinal*ONE_DAY).getUTCDay()+6)%7;
  const start=firstOrdinal-mondayOffset;
  return Array.from({length:42},(_,index)=>{
    const date=ordinalDate(start+index);
    const agenda=getPlannerDayAgenda(tasks,date);
    return {
      date, day:Number(date.slice(8)), month:date.slice(0,7), inMonth:date.slice(0,7)===month,
      isToday:date===today, agenda, total:agenda.length,
      dueCount:agenda.filter(item=>item.kind==='due').length,
      hasOverdue:agenda.some(item=>item.task.status!=='done' && item.kind==='due' && date<today),
    };
  });
}

export function getPlannerTimeline(tasks,month,today) {
  const bounds=getPlannerMonthBounds(month);
  if (!bounds) return {days:[],rows:[],unscheduled:[],outsideCount:0,todayIndex:-1};
  const first=dateOrdinal(bounds.first);
  const last=dateOrdinal(bounds.last);
  const days=Array.from({length:bounds.days},(_,i)=>ordinalDate(first+i));
  const unscheduled=[];
  const rows=[];
  let outsideCount=0;
  for(const task of tasks){
    const span=getPlannerTaskInterval(task);
    if (!span){unscheduled.push(task);continue;}
    if (span.end<bounds.first || span.start>bounds.last){outsideCount++;continue;}
    const left=Math.max(0,dateOrdinal(span.start)-first);
    const right=Math.min(bounds.days-1,dateOrdinal(span.end)-first);
    rows.push({
      task,left,span:right-left+1,start:span.start,end:span.end,
      startClipped:span.start<bounds.first,endClipped:span.end>bounds.last,
      isMilestone:span.start===span.end,
      isOverdue:task.status!=='done' && task.due_date!==null && task.due_date<today,
    });
  }
  rows.sort((a,b)=>a.left-b.left || Number(a.task.status==='done')-Number(b.task.status==='done') ||
    a.task.title.localeCompare(b.task.title));
  return {days,rows,unscheduled,outsideCount,todayIndex:days.indexOf(today)};
}
