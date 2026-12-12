import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migrationFiles = [
  '20260921201942_create_notes_folders_tables.sql',
  '20260926010000_add_note_revision_cas.sql',
  '20261003020000_folder_cas_and_tombstones.sql',
  '20261212120000_notebook_covers.sql',
];
const [migrations, mobileHome] = await Promise.all([
  Promise.all(migrationFiles.map((file) => readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))),
  readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8'),
]);

const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('notebook cover migration supports text folder IDs, account-scoped CRUD and cross-device image sync', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
      INSERT INTO auth.users VALUES ('${userA}'), ('${userB}');
    `);
    await db.exec(migrations[0]);
    await db.exec(migrations[1]);
    await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON public.notes, public.folders TO authenticated;
      CREATE PUBLICATION supabase_realtime FOR TABLE public.notes, public.folders;`);
    await db.exec(migrations[2]);
    await db.exec(`INSERT INTO public.folders (id,user_id,name) VALUES
      ('folder-a-not-uuid','${userA}','A'), ('folder-b','${userB}','B');`);
    const noteColumnsBefore = await db.query(`SELECT column_name,data_type FROM information_schema.columns
      WHERE table_schema='public' AND table_name='notes' ORDER BY ordinal_position`);
    const notePoliciesBefore = await db.query("SELECT policyname,qual,with_check FROM pg_policies WHERE tablename='notes' ORDER BY policyname");
    const folderPoliciesBefore = await db.query("SELECT policyname,qual,with_check FROM pg_policies WHERE tablename='folders' ORDER BY policyname");
    const noteFunctionBefore = await db.query("SELECT pg_get_functiondef('public.save_note_versioned(jsonb,bigint)'::regprocedure) AS definition");
    const publicationBefore = await db.query("SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime' ORDER BY tablename");
    await db.exec(migrations[3]);

    const folderColumn = await db.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'folders' AND column_name = 'id'
    `);
    const coverColumn = await db.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'notebook_covers' AND column_name = 'folder_id'
    `);
    assert.equal(folderColumn.rows[0].data_type, 'text');
    assert.equal(coverColumn.rows[0].data_type, 'text');
    assert.deepEqual((await db.query(`SELECT column_name,data_type FROM information_schema.columns
      WHERE table_schema='public' AND table_name='notes' ORDER BY ordinal_position`)).rows, noteColumnsBefore.rows);
    assert.deepEqual((await db.query("SELECT policyname,qual,with_check FROM pg_policies WHERE tablename='notes' ORDER BY policyname")).rows, notePoliciesBefore.rows);
    assert.deepEqual((await db.query("SELECT policyname,qual,with_check FROM pg_policies WHERE tablename='folders' ORDER BY policyname")).rows, folderPoliciesBefore.rows);
    assert.deepEqual((await db.query("SELECT pg_get_functiondef('public.save_note_versioned(jsonb,bigint)'::regprocedure) AS definition")).rows, noteFunctionBefore.rows);
    assert.deepEqual((await db.query("SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime' ORDER BY tablename")).rows, publicationBefore.rows);

    const asUser = async (userId, action) => {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
      await db.exec('SET ROLE authenticated');
      try { return await action(); }
      finally { await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub', '', false)"); }
    };
    const coverImage = 'data:image/png;base64,aGVsbG8=';

    await asUser(userA, async () => {
      await db.query(`INSERT INTO public.notebook_covers (folder_id, color, title, image)
        VALUES ('folder-a-not-uuid', '#925044', 'Travel', $1)`, [coverImage]);
      const created = await db.query(`SELECT color,title,image FROM public.notebook_covers WHERE folder_id='folder-a-not-uuid'`);
      assert.deepEqual(created.rows[0], { color: '#925044', title: 'Travel', image: coverImage });
    });

    await asUser(userB, async () => {
      assert.deepEqual((await db.query('SELECT * FROM public.notebook_covers')).rows, []);
      await assert.rejects(db.query(`INSERT INTO public.notebook_covers (user_id,folder_id,color,image)
        VALUES ('${userA}','folder-a-not-uuid','#925044','')`));
      await assert.rejects(db.query(`INSERT INTO public.notebook_covers (folder_id,color,image)
        VALUES ('folder-a-not-uuid','#925044','')`));
    });

    // A second device signs in as the same account and reads the server copy.
    await asUser(userA, async () => {
      const synced = await db.query(`SELECT image FROM public.notebook_covers WHERE folder_id='folder-a-not-uuid'`);
      assert.equal(synced.rows[0].image, coverImage);
    });

    await asUser(userA, async () => {
      const updatedImage = 'data:image/webp;base64,dXBkYXRlZA==';
      await db.query(`UPDATE public.notebook_covers SET color='#526b58', title='Updated', image=$1
        WHERE folder_id='folder-a-not-uuid'`, [updatedImage]);
    });
    await asUser(userA, async () => {
      const synced = await db.query(`SELECT color,title,image FROM public.notebook_covers WHERE folder_id='folder-a-not-uuid'`);
      assert.deepEqual(synced.rows[0], { color: '#526b58', title: 'Updated', image: 'data:image/webp;base64,dXBkYXRlZA==' });
      await db.query(`UPDATE public.notebook_covers SET image='' WHERE folder_id='folder-a-not-uuid'`);
    });
    await asUser(userA, async () => {
      const cleared = await db.query(`SELECT image FROM public.notebook_covers WHERE folder_id='folder-a-not-uuid'`);
      assert.equal(cleared.rows[0].image, '');
      await db.query(`DELETE FROM public.notebook_covers WHERE folder_id='folder-a-not-uuid'`);
    });
    await asUser(userA, async () => {
      assert.deepEqual((await db.query(`SELECT * FROM public.notebook_covers WHERE folder_id='folder-a-not-uuid'`)).rows, []);
    });

    await db.exec('SET ROLE anon');
    await assert.rejects(db.query('SELECT * FROM public.notebook_covers'), /permission denied/);
  } finally {
    await db.close();
  }
});

test('NotebookCard loads and persists cover state through Supabase, while Guest Mode stays local', () => {
  assert.match(mobileHome, /if \(guest\) return;[\s\S]*supabase\.from\('notebook_covers'\)\.select/);
  assert.match(mobileHome, /if \(guest \|\| !cloudReady\) return;[\s\S]*supabase\.from\('notebook_covers'\)\.upsert/);
  assert.match(mobileHome, /localStorage\.setItem\(storageKey \+ ':image', reader\.result\)/);
  assert.match(mobileHome, /setCoverImage\(''\)/);
  assert.match(mobileHome, /accept="image\/png,image\/jpeg,image\/webp"/);
});
