import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { buildPlannerAIPrompt,parsePlannerAIResponse } from '../src/features/planner/aiAssist.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const stranger='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const project='11111111-1111-4111-8111-111111111111';
const otherProject='22222222-2222-4222-8222-222222222222';
const taskId='33333333-3333-4333-8333-333333333333';
const strangerTask='44444444-4444-4444-8444-444444444444';
const noteId='my-personal-note';
const strangerNote='another-person-note';

test('AI prompt is explicit that user controls copying and excludes Notes bodies',()=>{
  const projectData={name:'Worldbuild',description:'Dark fantasy novel',due_date:null};
  const tasks=[{title:'Create character',status:'todo',due_date:null,content:'SECRET_NOTES_BODY'}];
  const prompt=buildPlannerAIPrompt(projectData,tasks);
  assert.match(prompt,/Chỉ trả về một object JSON/);
  assert.match(prompt,/Worldbuild/);
  assert.match(prompt,/Create character/);
  assert.doesNotMatch(prompt,/SECRET_NOTES_BODY/);
  assert.match(prompt,/không gồm nội dung ghi chú/);
  assert.ok(prompt.length<8000);
});

test('AI accepts strict JSON or fenced JSON and generates no tasks automatically',()=>{
  const input=JSON.stringify({tasks:[
    {title:'Thiết kế UI',description:'Nút trang chủ',priority:'high',start_date:'2026-12-12',due_date:'2026-12-14'},
    {title:'Viết tài liệu',priority:'low',due_date:null,start_date:null},
  ]});
  let result=parsePlannerAIResponse(input,project);
  assert.equal(result.error,null);
  assert.equal(result.tasks.length,2);
  assert.equal(result.tasks[0].priority,'high');
  assert.equal(result.tasks[0].project_id,project);
  assert.equal(result.tasks[1].description,'');
  assert.equal(result.tasks[0].parent_task_id,null);
  assert.equal(parsePlannerAIResponse(String.fromCharCode(96,96,96)+'json\n'+input+'\n'+String.fromCharCode(96,96,96),project).tasks.length,2);
});

test('AI rejects invalid output, huge batches, inconsistent dates, duplicate titles and unexpected priorities',()=>{
  const parse=x=>parsePlannerAIResponse(x,project);
  assert.ok(parse('not JSON').error);
  assert.ok(parse('{"tasks":[]}').error);
  assert.ok(parse(JSON.stringify({tasks:Array.from({length:21},(_,i)=>({title:String(i)}))})).error);
  assert.ok(parse(JSON.stringify({tasks:[{title:'Task',start_date:'2026-12-14',due_date:'2026-12-12'}]})).error);
  assert.ok(parse(JSON.stringify({tasks:[{title:'Task',priority:'admin'}]})).error);
  assert.ok(parse(JSON.stringify({tasks:[{title:'Task'},{title:'task'}]})).error);
  assert.ok(parse(JSON.stringify({tasks:[{title:' '.repeat(3)}]})).error);
  assert.ok(parse(JSON.stringify({tasks:[{title:'Task',description:{malicious:1}}]})).error);
  assert.ok(parse(JSON.stringify({tasks:[{title:'Task',start_date:'2026-02-29'}]})).error);
});

const db=new PGlite();
await db.exec([
  'create role anon nologin;',
  'create role authenticated nologin;',
  'create role service_role nologin bypassrls;',
  'create schema auth;',
  'create table auth.users(id uuid primary key);',
  "insert into auth.users(id) values ('"+owner+"'),('"+stranger+"');",
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
  'grant usage on schema auth to authenticated;',
  'grant execute on function auth.uid() to authenticated;',
  'create table public.notes(id text primary key, user_id uuid not null references auth.users(id), title text not null default \'\');',
  'alter table public.notes enable row level security;',
  'create policy notes_owner on public.notes for all to authenticated using ((select auth.uid())=user_id) with check((select auth.uid())=user_id);',
  'grant select,insert,update,delete on public.notes to authenticated;',
].join('\n'));
for(const file of [
  '20261212050407_tanooki_planner_foundation.sql',
  '20261212051300_planner_mindmap_graph.sql',
  '20261212052135_planner_timeline_calendar.sql',
  '20261212091906_planner_note_links.sql',
  '20261212091946_planner_note_links_minimal_grants.sql',
]){
  await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
}
async function asUser(id,action) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('set role authenticated');
  try{return await action();}
  finally{
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
  }
}

test('Planner note links enforce same-user task and note foreign keys plus RLS',async()=>{
  await asUser(owner,async()=>{
    await db.query('insert into public.planner_projects(id,user_id,name) values ($1,$2,$3)',[project,owner,'My Project']);
    await db.query('insert into public.planner_tasks(id,project_id,user_id,title) values ($1,$2,$3,$4)',[taskId,project,owner,'My task']);
    await db.query('insert into public.notes(id,user_id,title) values ($1,$2,$3)',[noteId,owner,'My note']);
    await db.query('insert into public.planner_note_links(task_id,note_id,user_id) values ($1,$2,$3)',[taskId,noteId,owner]);
    assert.equal((await db.query('select * from public.planner_note_links')).rowCount,1);
    assert.equal((await db.query("select has_table_privilege('authenticated','public.planner_note_links','UPDATE') as can_update")).rows[0].can_update,false);
    await assert.rejects(db.query('insert into public.planner_note_links(task_id,note_id,user_id) values($1,$2,$3)',[taskId,noteId,owner]),/planner_note_links_pkey/);
  });
  await asUser(stranger,async()=>{
    await db.query('insert into public.planner_projects(id,user_id,name) values($1,$2,$3)',[otherProject,stranger,'Other']);
    await db.query('insert into public.planner_tasks(id,project_id,user_id,title) values($1,$2,$3,$4)',[strangerTask,otherProject,stranger,'Other task']);
    await db.query('insert into public.notes(id,user_id,title) values($1,$2,$3)',[strangerNote,stranger,'Other note']);
    assert.equal((await db.query('select * from public.planner_note_links')).rowCount,0);
    await assert.rejects(db.query('insert into public.planner_note_links(task_id,note_id,user_id) values ($1,$2,$3)',[strangerTask,noteId,stranger]));
    await assert.rejects(db.query('insert into public.planner_note_links(task_id,note_id,user_id) values ($1,$2,$3)',[taskId,strangerNote,stranger]));
    assert.equal((await db.query('delete from public.planner_note_links where note_id=$1 returning task_id',[noteId])).rowCount,0);
  });
  await asUser(owner,async()=>{
    await assert.rejects(db.query('insert into public.planner_note_links(task_id,note_id,user_id) values ($1,$2,$3)',[taskId,strangerNote,owner]));
    assert.equal((await db.query('select * from public.planner_note_links')).rowCount,1);
    await db.query('delete from public.notes where id=$1',[noteId]);
    assert.equal((await db.query('select * from public.planner_note_links')).rowCount,0);
  });
});

test('guest link persistence and app Planner→Note→Planner navigation are wired without duplicating note content',async()=>{
  const [hook,app,workspace,picker,ai]=await Promise.all([
    readFile(new URL('../src/features/planner/usePlannerData.ts',import.meta.url),'utf8'),
    readFile(new URL('../src/App.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerWorkspace.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerTaskNotes.tsx',import.meta.url),'utf8'),
    readFile(new URL('../src/components/PlannerAIAssistant.tsx',import.meta.url),'utf8'),
  ]);
  assert.match(hook,/localStorage\.setItem\(GUEST_PLANNER_KEY, JSON\.stringify\(\{ projects, tasks, links \}\)\)/);
  assert.match(hook,/supabase\.from\('planner_note_links'\)/);
  assert.match(hook,/\.eq\('user_id', userId\)/);
  assert.match(hook,/\.eq\('task_id', taskId\)\.eq\('note_id', noteId\)/);
  assert.match(app,/setPlannerNoteReturn\(true\)/);
  assert.match(app,/mobileBackLabel=\{plannerNoteReturn \? 'Planner'/);
  assert.match(app,/initialProjectId=\{plannerProjectId\}/);
  assert.match(workspace,/onOpenNote=\{onOpenNote\}/);
  assert.match(workspace,/<PlannerAIAssistant/);
  assert.match(picker,/Gỡ liên kết, không xóa ghi chú/);
  assert.match(picker,/note\.revision==='number'/);
  assert.match(ai,/navigator\.clipboard\.writeText\(prompt\)/);
  assert.match(ai,/window\.confirm/);
  assert.match(ai,/onImport\(unique\)/);
  assert.doesNotMatch(ai,/fetch\(|api\.openai\.com|VITE_OPENAI_API_KEY/);
});

test.after(async()=>{await db.close();});
