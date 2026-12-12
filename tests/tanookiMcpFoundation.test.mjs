import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../supabase/functions/tanooki-mcp/index.ts',import.meta.url),'utf8');

test('MCP endpoint requires verified user OAuth and never uses privileged service keys',()=>{
  assert.match(source,/withOAuthProtectedResource\(\)/);
  assert.match(source,/withSupabase\(\{auth:"user"\}\)/);
  assert.match(source,/supabase\.auth\.getUser\(\)/);
  assert.match(source,/if\(error \|\| !data\.user\)/);
  assert.doesNotMatch(source,/createClient\(.+service_role|SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|bypassrls/);
  assert.match(source,/eq\("user_id",userId\)/);
});

test('MCP Phase 1 tools are read-only, bounded, and project scoped',()=>{
  const tools=[...source.matchAll(/server\.registerTool\("([^"]+)"/g)].map(x=>x[1]);
  assert.deepEqual(tools,['list_planner_projects','list_planner_tasks','get_planner_progress']);
  assert.match(source,/z\.string\(\)\.uuid\(\)/);
  assert.match(source,/\.eq\("project_id",project_id\)/);
  assert.match(source,/\.eq\("id",project_id\)\.eq\("user_id",userId\)/);
  assert.match(source,/\.limit\(100\)/);
  assert.match(source,/\.limit\(200\)/);
  assert.match(source,/\.limit\(2000\)/);
  assert.doesNotMatch(source,/\.insert\(|\.update\(|\.delete\(|\.upsert\(|\.rpc\(/);
});

test('MCP cannot access Notes, Habit Tracker, attachments or OAuth tokens',()=>{
  assert.doesNotMatch(source,/from\("notes"\)|from\("habits"\)|from\("habit_logs"\)/);
  assert.doesNotMatch(source,/console\.log\(|console\.error\(|Authorization:|Bearer /);
  assert.doesNotMatch(source,/Deno\.env\.get\(/);
});
