import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import {
  validPlannerDate, dateOrdinal, offsetPlannerDate, offsetPlannerMonth,
  getPlannerMonthBounds, getPlannerCalendarDays, getPlannerDayAgenda,
  getPlannerTimeline, getPlannerTaskInterval, validatePlannerDateRange,
} from '../src/features/planner/calendarModel.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const project='11111111-1111-4111-8111-111111111111';
const rowId='33333333-3333-4333-8333-333333333333';
const baseTask={
  project_id:project,user_id:owner,status:'todo',priority:'normal',
  start_date:null,due_date:null,sort_order:0,created_at:'2026-12-11T00:00:00Z',
};
const task=(id,title,start_date,due_date,status='todo')=>({
  ...baseTask,id,title,start_date,due_date,status,
});

test('Calendar uses exact date-only arithmetic across leap years and year boundaries',()=>{
  assert.equal(validPlannerDate('2028-02-29'),true);
  assert.equal(validPlannerDate('2026-02-29'),false);
  assert.equal(validPlannerDate('2026-04-31'),false);
  assert.equal(validPlannerDate('2026-01-01'),true);
  assert.equal(offsetPlannerDate('2026-12-31',1),'2027-01-01');
  assert.equal(offsetPlannerDate('2028-02-28',1),'2028-02-29');
  assert.equal(offsetPlannerDate('2028-02-29',1),'2028-03-01');
  assert.equal(dateOrdinal('2026-02-29'),null);
  assert.equal(offsetPlannerMonth('2026-12',1),'2027-01');
  assert.equal(offsetPlannerMonth('2026-01',-1),'2025-12');
  assert.equal(offsetPlannerMonth('2027-02',12),'2028-02');
  assert.deepEqual(getPlannerMonthBounds('2028-02'),{first:'2028-02-01',last:'2028-02-29',days:29});
  assert.equal(offsetPlannerMonth('2026-13',1),null);
});

test('Dates cannot be reversed, invalid or silently synthesized from created_at',()=>{
  assert.equal(validatePlannerDateRange('2026-12-21','2026-12-20'),'Deadline phải bằng hoặc sau ngày bắt đầu.');
  assert.equal(validatePlannerDateRange('2026-12-20','2026-12-20'),null);
  assert.equal(validatePlannerDateRange('', '2026-12-25'),null);
  assert.equal(validatePlannerDateRange('2028-02-29', ''),null);
  assert.equal(validatePlannerDateRange('2026-02-29',''),'Ngày bắt đầu không hợp lệ.');
  assert.equal(validatePlannerDateRange('', '2026-02-29'),'Deadline không hợp lệ.');
  assert.equal(getPlannerTaskInterval(task('a','Undated',null,null)),null);
  assert.deepEqual(getPlannerTaskInterval(task('b','Milestone',null,'2026-12-12')),
    {start:'2026-12-12',end:'2026-12-12',hasStart:false,hasDue:true});
});

test('Calendar grid starts on Monday, includes adjacent month and marks today',()=>{
  const days=getPlannerCalendarDays([], '2026-12','2026-12-12');
  assert.equal(days.length,42);
  assert.equal(days[0].date,'2026-11-30');
  assert.equal(days[1].date,'2026-12-01');
  assert.equal(days.find(d=>d.date==='2026-12-12').isToday,true);
  assert.equal(days.find(d=>d.date==='2026-11-30').inMonth,false);
  assert.equal(days.find(d=>d.date==='2026-12-31').inMonth,true);
  assert.equal(days.find(d=>d.date==='2027-01-01').inMonth,false);
  assert.equal(getPlannerCalendarDays([], 'not-a-month','2026-12-12').length,0);
});

test('Calendar includes date ranges and distinct start, due and ongoing agenda kinds',()=>{
  const tasks=[
    task('a','Worldbuilding','2026-12-10','2026-12-15'),
    task('b','Submit sketch',null,'2026-12-12'),
    task('c','Only start','2026-12-12',null),
    task('d','Finished task','2026-12-11','2026-12-12','done'),
    task('e','Unscheduled',null,null),
  ];
  const agenda=getPlannerDayAgenda(tasks,'2026-12-12');
  assert.deepEqual(agenda.map(a=>[a.task.id,a.kind]),[['b','due'],['d','due'],['c','start'],['a','ongoing']]);
  assert.equal(getPlannerDayAgenda(tasks,'2026-12-16').length,0);
  const cell=getPlannerCalendarDays(tasks,'2026-12','2026-12-15').find(x=>x.date==='2026-12-12');
  assert.equal(cell.total,4);
  assert.equal(cell.dueCount,2);
  assert.equal(cell.hasOverdue,true);
});

test('Timeline clips spans at monthly boundaries, keeps milestones and undated backlog',()=>{
  const tasks=[
    task('a','Cross month','2026-11-28','2026-12-04'),
    task('b','Other cross','2026-12-30','2027-01-12','doing'),
    task('c','Milestone',null,'2026-12-11'),
    task('d','Only start','2026-12-12',null),
    task('e','Backlog',null,null),
    task('f','Elsewhere','2027-02-02','2027-02-04'),
  ];
  const result=getPlannerTimeline(tasks,'2026-12','2026-12-12');
  assert.equal(result.days.length,31);
  assert.equal(result.todayIndex,11);
  assert.deepEqual(result.rows.map(x=>x.task.id),['a','c','d','b']);
  assert.equal(result.rows[0].left,0);
  assert.equal(result.rows[0].span,4);
  assert.equal(result.rows[0].startClipped,true);
  assert.equal(result.rows.find(x=>x.task.id==='b').span,2);
  assert.equal(result.rows.find(x=>x.task.id==='b').endClipped,true);
  assert.equal(result.rows.find(x=>x.task.id==='c').isMilestone,true);
  assert.deepEqual(result.unscheduled.map(x=>x.id),['e']);
  assert.equal(result.outsideCount,1);
});

const db=new PGlite();
await db.exec([
  'create role authenticated nologin;',
  'create role anon nologin;',
  'create role service_role nologin bypassrls;',
  'create schema auth;',
  'create table auth.users (id uuid primary key);',
  "insert into auth.users (id) values ('"+owner+"'), ('"+other+"');",
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
  'grant usage on schema auth to authenticated;',
  'grant execute on function auth.uid() to authenticated;',
].join('\n'));
async function runMigration(filename){
  await db.exec(await readFile(new URL('../supabase/migrations/'+filename,import.meta.url),'utf8'));
}
async function asUser(id,operation){
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('set role authenticated');
  try{return await operation();}
  finally{await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub','',false)");}
}

test('adding start_date preserves existing tasks, RLS and the graph schema', async()=>{
  await runMigration('20261212050407_tanooki_planner_foundation.sql');
  await runMigration('20261212051300_planner_mindmap_graph.sql');
  await asUser(owner,async()=>{
    await db.query('insert into public.planner_projects(id,user_id,name) values($1,$2::uuid,$3)',[project,owner,'Worldbuilding']);
    await db.query('insert into public.planner_tasks(id,project_id,user_id,title,due_date) values($1,$2,$3::uuid,$4,$5::date)',
      [rowId,project,owner,'Existing task','2026-12-23']);
  });
  await runMigration('20261212090000_planner_timeline_calendar.sql');
  await asUser(owner,async()=>{
    const original=await db.query('select start_date::text as start_date,due_date::text as due_date,title,map_x,parent_task_id from public.planner_tasks where id=$1',[rowId]);
    assert.equal(original.rows[0].start_date,null);
    assert.equal(original.rows[0].title,'Existing task');
    assert.equal(original.rows[0].due_date,'2026-12-23');
    assert.equal(original.rows[0].parent_task_id,null);
    await db.query('update public.planner_tasks set start_date=$1::date where id=$2',['2026-12-12',rowId]);
    const read=await db.query('select start_date::text as start_date from public.planner_tasks where id=$1',[rowId]);
    assert.equal(read.rows[0].start_date,'2026-12-12');
    await assert.rejects(db.query('update public.planner_tasks set start_date=$1::date where id=$2',['2027-01-01',rowId]),/planner_tasks_date_range_valid/);
    await db.query('update public.planner_tasks set start_date=null where id=$1',[rowId]);
    await db.query('update public.planner_tasks set due_date=null,start_date=$1::date where id=$2',['2026-12-20',rowId]);
  });
  await asUser(other,async()=>{
    assert.equal((await db.query('select * from public.planner_tasks')).rowCount,0);
    assert.equal((await db.query('update public.planner_tasks set start_date=$1::date where id=$2 returning id',['2026-12-25',rowId])).rowCount,0);
  });
  const check=await db.query("select conname from pg_constraint where conrelid='public.planner_tasks'::regclass and conname='planner_tasks_date_range_valid'");
  assert.equal(check.rowCount,1);
  const rls=await db.query("select relrowsecurity from pg_class where oid='public.planner_tasks'::regclass");
  assert.equal(rls.rows[0].relrowsecurity,true);
});

test('UI uses real start_date in form, timeline and calendar without replacing other Planner views',async()=>{
  const [workspace,hook,component,style]=await Promise.all([
    readFile(new URL('../src/components/PlannerWorkspace.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/features/planner/usePlannerData.ts',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerScheduleViews.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/index.css',import.meta.url),'utf8'),
  ]);
  assert.match(workspace,/validatePlannerDateRange\(taskDraft\.start_date, taskDraft\.due_date\)/);
  assert.match(workspace,/start_date: taskDraft\.start_date \|\| null/);
  assert.match(workspace,/start_date: task\.start_date \?\? ''/);
  assert.match(workspace,/<PlannerCalendarView/);
  assert.match(workspace,/<PlannerTimelineView/);
  assert.match(workspace,/<PlannerKanbanBoard/);
  assert.match(workspace,/<PlannerMindMap/);
  assert.match(workspace,/mode === 'calendar'/);
  assert.match(workspace,/mode === 'timeline'/);
  assert.match(hook,/start_date: input\.start_date \|\| null/);
  assert.match(component,/getPlannerDayAgenda/);
  assert.match(component,/getPlannerTimeline/);
  assert.match(component,/onAddTask\(selectedDate\)/);
  assert.match(component,/aria-label="Timeline cuộn ngang để xem các ngày trong tháng"/);
  assert.match(style,/\.tanooki-planner-calendar-grid/);
  assert.match(style,/\.tanooki-planner-timeline-scroll/);
  assert.match(style,/overflow-x: auto/);
});

test.after(async()=>{await db.close();});
