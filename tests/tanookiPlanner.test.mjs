import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import {
  getPlannerProgress, getPlannerDeadlineLabel, getPlannerBoardGroups,
  getProjectPlannerTasks, plannerToday, validatePlannerProject, validatePlannerTask,
} from '../src/features/planner/plannerModel.mjs';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const stranger = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const projectA = '11111111-1111-4111-8111-111111111111';
const projectB = '22222222-2222-4222-8222-222222222222';
const taskA = '33333333-3333-4333-8333-333333333333';
const db = new PGlite();
await db.exec([
  'create role anon nologin;',
  'create role authenticated nologin;',
  'create role service_role nologin bypassrls;',
  'create schema auth;',
  'create table auth.users (id uuid primary key);',
  "insert into auth.users (id) values ('" + owner + "'), ('" + stranger + "');",
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;",
  'grant usage on schema auth to authenticated;',
  'grant execute on function auth.uid() to authenticated;',
].join('\n'));

const migration = await readFile(new URL('../supabase/migrations/20261212050000_tanooki_planner_foundation.sql', import.meta.url),'utf8');
await db.exec(migration);

async function asUser(id, action) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('set role authenticated');
  try { return await action(); }
  finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
  }
}

test('progress counts only completed tasks and handles empty projects', () => {
  assert.deepEqual(getPlannerProgress([]), {done:0,total:0,percent:0});
  assert.deepEqual(getPlannerProgress([{status:'done'},{status:'todo'},{status:'doing'}]), {done:1,total:3,percent:33});
  assert.deepEqual(getPlannerProgress([{status:'done'},{status:'done'}]), {done:2,total:2,percent:100});
});

test('deadlines are local calendar based, overdue only when unfinished', () => {
  assert.equal(plannerToday(new Date(2026,11,12)), '2026-12-12');
  assert.equal(getPlannerDeadlineLabel(null,false,'2026-12-12').tone,'neutral');
  assert.equal(getPlannerDeadlineLabel('2026-12-11',false,'2026-12-12').tone,'overdue');
  assert.equal(getPlannerDeadlineLabel('2026-12-11',true,'2026-12-12').tone,'done');
  assert.equal(getPlannerDeadlineLabel('2026-12-12',false,'2026-12-12').tone,'today');
  assert.equal(getPlannerDeadlineLabel('2026-12-13',false,'2026-12-12').tone,'upcoming');
});

test('Kanban uses the same task data and completion status as progress', () => {
  const tasks = [
    {id:'1', project_id:'p',status:'done'},
    {id:'2', project_id:'p',status:'todo'},
    {id:'3', project_id:'p',status:'doing'},
  ];
  const groups = getPlannerBoardGroups(tasks);
  assert.deepEqual(groups.map(group => [group.status,group.tasks.length]), [
    ['todo',1], ['doing',1], ['done',1],
  ]);
  assert.deepEqual(groups.flatMap(group => group.tasks.map(t=>t.id)).sort(),['1','2','3']);
});

test('project sorting prioritizes open deadlines then high priority; project isolation', () => {
  const base = { project_id:'p', status:'todo', sort_order:0, created_at:'2026-12-12T01:00:00Z',priority:'normal' };
  const tasks = [
    { ...base,id:'a',due_date:null },
    { ...base,id:'b',due_date:'2026-12-15' },
    { ...base,id:'c',due_date:'2026-12-14' },
    { ...base,id:'d',status:'done',due_date:'2026-12-01' },
    { ...base,id:'e',priority:'high',due_date:null },
    { ...base,id:'foreign',project_id:'q',due_date:'2026-12-01' },
  ];
  assert.deepEqual(getProjectPlannerTasks(tasks,'p').map(t=>t.id),['c','b','e','a','d']);
});

test('Planner validates empty and excessive titles without discarding user input', () => {
  assert.ok(validatePlannerProject('   '));
  assert.ok(validatePlannerProject('x'.repeat(121)));
  assert.equal(validatePlannerProject('  Worldbuilding  '),null);
  assert.ok(validatePlannerTask(' '));
  assert.ok(validatePlannerTask('x'.repeat(161)));
  assert.equal(validatePlannerTask('Thiết kế nhân vật'),null);
});

test('owner RLS for Planner projects and tasks prevents account leaks and malicious reassignment', async () => {
  await asUser(owner,async () => {
    const project = await db.query(
      'insert into public.planner_projects (id,user_id,name,due_date) values($1,$2,$3,$4::date) returning id, status',
      [projectA,owner,'Worldbuilding','2027-02-01']);
    assert.equal(project.rows[0].status,'active');
    const task = await db.query(
      'insert into public.planner_tasks(id,project_id,user_id,title,priority) values($1,$2,$3,$4,$5) returning status',
      [taskA,projectA,owner,'Thiết kế nhân vật','high']);
    assert.equal(task.rows[0].status,'todo');
    assert.equal((await db.query('select * from public.planner_projects')).rowCount,1);
    assert.equal((await db.query('select * from public.planner_tasks')).rowCount,1);
  });
  await asUser(stranger,async () => {
    assert.equal((await db.query('select * from public.planner_projects')).rowCount,0);
    assert.equal((await db.query('select * from public.planner_tasks')).rowCount,0);
    assert.equal((await db.query('update public.planner_tasks set status=$1 where id=$2', ['done',taskA])).rowCount,0);
    assert.equal((await db.query('delete from public.planner_projects where id=$1',[projectA])).rowCount,0);
    await assert.rejects(db.query('insert into public.planner_tasks(project_id,user_id,title) values($1,$2,$3)',[projectA,stranger,'Bad task']));
    await assert.rejects(db.query('insert into public.planner_projects(id,user_id,name) values($1,$2,$3)',[projectB,owner,'Bad project']));
    await db.query('insert into public.planner_projects(id,user_id,name) values($1,$2,$3)',[projectB,stranger,'Different project']);
    await assert.rejects(db.query('update public.planner_projects set user_id=$1 where id=$2',[owner,projectB]));
  });
});

test('composite foreign key blocks adding a task to another account project; cascade removes tasks', async () => {
  await asUser(stranger,async () => {
    await assert.rejects(db.query('insert into public.planner_tasks(project_id,user_id,title) values($1,$2,$3)',[projectA,stranger,'In чуж project']));
  });
  await asUser(owner,async () => {
    const update = await db.query('update public.planner_tasks set status=$1 where id=$2 returning status',['done',taskA]);
    assert.equal(update.rows[0].status,'done');
    const deleted = await db.query('delete from public.planner_projects where id=$1 returning id',[projectA]);
    assert.equal(deleted.rowCount,1);
    assert.equal((await db.query('select * from public.planner_tasks')).rowCount,0);
  });
});

test('desktop and iPhone navigation includes Planner without Notes toolbar, and guest data is local-only', async () => {
  const [app,mobile,side,more,nav,hook,workspace] = await Promise.all([
    readFile(new URL('../src/App.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/MobileHome.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/DesktopSidebar.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/MobileAppNavigation.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/lib/mobileNavigation.js',import.meta.url),'utf8'),
    readFile(new URL('../src/features/planner/usePlannerData.ts',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerWorkspace.tsx',import.meta.url),'utf8'),
  ]);
  assert.match(app,/showPlanner = view.kind === 'planner'/);
  assert.match(app,/!showHabits && !showPlanner && !showSettings/);
  assert.match(app,/<PlannerWorkspace userId=\{user\?\.id \?\? null\} onBackToHome=\{openMobileHome\} \/>/);
  assert.match(mobile,/label="Planner" iconClass="is-planner"/);
  assert.match(side,/label: 'Planner'/);
  assert.match(more,/label: 'Planner'/);
  assert.match(nav,/view.kind !== 'planner'/);
  assert.match(hook,/localStorage\.setItem\(GUEST_PLANNER_KEY/);
  assert.match(hook,/\.eq\('user_id', userId\)/);
  assert.match(workspace,/getPlannerProgress/);
  assert.match(workspace,/getPlannerBoardGroups/);
  assert.match(workspace,/PlannerMapPreview/);
});

test.after(async () => { await db.close(); });
