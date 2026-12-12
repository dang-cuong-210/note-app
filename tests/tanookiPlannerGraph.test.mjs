import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import {
  getPlannerMapLayout, mayParentPlannerTask, clampMapCoordinate,
  kanbanMovePatch,
} from '../src/features/planner/graphModel.mjs';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const stranger = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const project = '11111111-1111-4111-8111-111111111111';
const otherProject = '22222222-2222-4222-8222-222222222222';
const a = '33333333-3333-4333-8333-333333333333';
const b = '44444444-4444-4444-8444-444444444444';
const c = '55555555-5555-4555-8555-555555555555';
const db = new PGlite();

const baseTask = {
  project_id: project, user_id: owner, sort_order: 0,
  status: 'todo', created_at: '2026-12-12T00:00:00Z',
  parent_task_id: null, map_x: null, map_y: null,
};

test('Mind Map layout represents real task rows and persisted node coordinates', () => {
  const tasks = [
    {...baseTask, id: a, title: 'Phát triển game'},
    {...baseTask, id: b, title: 'Thiết kế nhân vật', parent_task_id: a, map_x: 850, map_y: 310},
    {...baseTask, id: c, title: 'Đổ bóng', parent_task_id: b},
    {...baseTask, id: 'dddd', title: 'Kiểm thử', sort_order: 2},
  ];
  const layout = getPlannerMapLayout(tasks);
  assert.equal(layout.nodes.length,4);
  assert.equal(layout.edges.length,4);
  const child = layout.nodes.find(x=>x.id===b);
  assert.equal(child.x,850);
  assert.equal(child.y,310);
  assert.equal(child.parentId,a);
  assert.ok(layout.width>=child.x+child.width);
  assert.ok(layout.height>=child.y+child.height);
  assert.equal(layout.edges.find(x=>x.id===b).from.x,
    layout.nodes.find(x=>x.id===a).x+layout.nodes.find(x=>x.id===a).width);
  assert.equal(layout.edges.find(x=>x.id===a).from.x,layout.root.x+layout.root.width);
});

test('layout handles empty projects, bad guest parent pointers, cycles and coordinate bounds', () => {
  const empty=getPlannerMapLayout([]);
  assert.equal(empty.nodes.length,0);
  assert.ok(empty.height>0);
  assert.equal(clampMapCoordinate(-200,80),0);
  assert.equal(clampMapCoordinate(4500,80),4000);
  assert.equal(clampMapCoordinate(null,90),90);
  const cycle=[
    {...baseTask,id:a,title:'A',parent_task_id:b},
    {...baseTask,id:b,title:'B',parent_task_id:a},
  ];
  assert.equal(getPlannerMapLayout(cycle).nodes.length,2);
});

test('reparenting blocks self, descendants, other projects and other accounts', () => {
  const tasks=[
    {...baseTask,id:a,parent_task_id:null},
    {...baseTask,id:b,parent_task_id:a},
    {...baseTask,id:c,parent_task_id:b},
    {...baseTask,id:'foreign',project_id:otherProject},
    {...baseTask,id:'stranger',user_id:stranger},
  ];
  assert.equal(mayParentPlannerTask(tasks,a,null),true);
  assert.equal(mayParentPlannerTask(tasks,c,a),true);
  assert.equal(mayParentPlannerTask(tasks,a,a),false);
  assert.equal(mayParentPlannerTask(tasks,a,b),false);
  assert.equal(mayParentPlannerTask(tasks,a,c),false);
  assert.equal(mayParentPlannerTask(tasks,b,'foreign'),false);
  assert.equal(mayParentPlannerTask(tasks,b,'stranger'),false);
});

test('Kanban moves preserve state, column order and do not rewrite unchanged tasks',()=>{
  const tasks=[
    {...baseTask,id:a,sort_order:4,status:'todo'},
    {...baseTask,id:b,sort_order:2,status:'doing'},
    {...baseTask,id:c,sort_order:9,status:'doing'},
  ];
  assert.deepEqual(kanbanMovePatch(tasks,a,'doing'),{status:'doing',sort_order:10});
  assert.equal(kanbanMovePatch(tasks,a,'todo'),null);
  assert.equal(kanbanMovePatch(tasks,a,'invalid'),null);
  assert.equal(kanbanMovePatch(tasks,'no-such-task','done'),null);
  assert.deepEqual(kanbanMovePatch(tasks,b,'done'),{status:'done',sort_order:0});
});

test('actual UI uses pointer capture for iPhone drag with status controls fallback and saved graph edits', async()=>{
  const [kanban,map,workspace,hook,styles] = await Promise.all([
    readFile(new URL('../src/components/PlannerKanbanBoard.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerMindMap.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerWorkspace.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/features/planner/usePlannerData.ts',import.meta.url),'utf8'),
    readFile(new URL('../src/index.css',import.meta.url),'utf8'),
  ]);
  assert.match(kanban,/onPointerDown=\{event=>begin\(event,task\)\}/);
  assert.match(kanban,/setPointerCapture/);
  assert.match(kanban,/document\.elementFromPoint/);
  assert.match(kanban,/onPointerUp=\{end\}/);
  assert.match(kanban,/aria-label=\{'Chuyển trạng thái '/);
  assert.match(map,/onPointerDown=\{event=>startDrag/);
  assert.match(map,/getPlannerMapLayout/);
  assert.match(map,/onMoveNode\(state\.id,state\.x,state\.y\)/);
  assert.match(map,/mayParentPlannerTask/);
  assert.match(map,/onAddChild\(node\.id\)/);
  assert.match(map,/aria-label="Vùng Mind Map có thể cuộn ngang và dọc"/);
  assert.match(workspace,/parent_task_id: newTaskParentId/);
  assert.match(workspace,/map_x:null,map_y:null/);
  assert.match(workspace,/<PlannerMindMap/);
  assert.match(workspace,/<PlannerKanbanBoard/);
  assert.match(hook,/map_x: null, map_y: null/);
  assert.match(hook,/parent_task_id: input\.parent_task_id/);
  assert.match(styles,/\.tanooki-planner-map-drag-handle[\s\S]*?touch-action: none/);
  assert.match(styles,/\.tanooki-planner-drag-handle[\s\S]*?touch-action: none/);
});

await db.exec([
  'create role authenticated nologin;',
  'create role anon nologin;',
  'create role service_role nologin bypassrls;',
  'create schema auth;',
  'create table auth.users (id uuid primary key);',
  "insert into auth.users (id) values ('" + owner + "'), ('" + stranger + "');",
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;",
  'grant usage on schema auth to authenticated;',
  'grant execute on function auth.uid() to authenticated;',
].join('\n'));
for (const filename of [
  '20261212050407_tanooki_planner_foundation.sql',
  '20261212060000_planner_mindmap_graph.sql',
]) {
  const sql=await readFile(new URL('../supabase/migrations/'+filename,import.meta.url),'utf8');
  await db.exec(sql);
}
async function asUser(id,act) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('set role authenticated');
  try {return await act();}
  finally {await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub','',false)");}
}

test('SQL graph migration keeps original project/task data and restricts owner permissions',async()=>{
  const policies=await db.query("select relname,relrowsecurity from pg_class where relname='planner_tasks'");
  assert.equal(policies.rows[0].relrowsecurity,true);
  const columns=await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='planner_tasks' and column_name in ('parent_task_id','map_x','map_y')");
  assert.deepEqual(columns.rows.map(x=>x.column_name).sort(),['map_x','map_y','parent_task_id']);
  await asUser(owner,async()=>{
    await db.query('insert into public.planner_projects(id,user_id,name) values ($1,$2::uuid,$3)',[project,owner,'Worldbuilding']);
    await db.query('insert into public.planner_tasks(id,user_id,project_id,title) values ($1,$2::uuid,$3,$4)',[a,owner,project,'Character']);
    await db.query('insert into public.planner_tasks(id,user_id,project_id,title,parent_task_id,map_x,map_y) values ($1,$2::uuid,$3,$4,$5,$6,$7)',[b,owner,project,'Sketch',a,525,325]);
    const x=await db.query('select title,parent_task_id,map_x,map_y from public.planner_tasks where id=$1',[b]);
    assert.equal(x.rows[0].parent_task_id,a);
    assert.equal(x.rows[0].map_x,525);
    assert.equal(x.rows[0].map_y,325);
  });
  await asUser(stranger,async()=>{
    assert.equal((await db.query('select * from public.planner_tasks')).rowCount,0);
    await assert.rejects(db.query('update public.planner_tasks set map_x=800 where id=$1 returning id',[b]).then(r=>{
      if(r.rowCount!==0)throw Error('unexpected update');
      throw Error('RLS blocked edit');
    }),/RLS blocked edit/);
    await assert.rejects(db.query('insert into public.planner_tasks(user_id,project_id,title,parent_task_id) values ($1::uuid,$2,$3,$4)',[stranger,project,'Leak',a]));
  });
});

test('SQL refuses cross-project links, direct cycles and self-parent pointers',async()=>{
  await asUser(owner,async()=>{
    await db.query('insert into public.planner_projects(id,user_id,name) values ($1,$2::uuid,$3)',[otherProject,owner,'Another']);
    await db.query('insert into public.planner_tasks(id,user_id,project_id,title) values ($1,$2::uuid,$3,$4)',[c,owner,otherProject,'Different project']);
    await assert.rejects(db.query('update public.planner_tasks set parent_task_id=$1 where id=$2',[c,a]),/same project/);
    await assert.rejects(db.query('update public.planner_tasks set parent_task_id=$1 where id=$2',[a,a]),/own parent/);
    await assert.rejects(db.query('update public.planner_tasks set parent_task_id=$1 where id=$2',[b,a]),/cycles/);
    await assert.rejects(db.query('update public.planner_tasks set map_y=5000 where id=$1',[b]),/planner_map_y_bounds/);
    await db.query('delete from public.planner_tasks where id=$1',[a]);
    const child=await db.query('select parent_task_id from public.planner_tasks where id=$1',[b]);
    assert.equal(child.rows[0].parent_task_id,null);
  });
});

test.after(async()=>{await db.close();});
