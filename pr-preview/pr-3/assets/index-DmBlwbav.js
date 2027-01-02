(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))t(e);new MutationObserver(e=>{for(let n of e)if(n.type===`childList`)for(let e of n.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&t(e)}).observe(document,{childList:!0,subtree:!0});function t(e){var t;if(e.ep)return;e.ep=!0;let n=(t={},e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t);fetch(e.href,n).catch(()=>{})}})();var ee=/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;function t(e){let t=0x811c9dc5;for(let n=0;n<e.length;n++)t=Math.imul(t^e.charCodeAt(n),16777619);return(t>>>0).toString(16).padStart(8,`0`)}var n={context:` `,addition:`+`,deletion:`-`};function r(e){let r=[],i,a=0,o=0,s=0,c=0;for(let t of e.split(`
`)){if(i&&t.startsWith(`\\`)){let e=i.lines.at(-1);e&&(e.noNewlineAtEnd=!0);continue}if(i&&(a<s||o<c)){let e={kind:t[0]===`+`?`addition`:t[0]===`-`?`deletion`:`context`,text:t.slice(1).replace(/\r$/,``),oldNumber:t[0]===`+`?null:a++,newNumber:t[0]===`-`?null:o++};i.lines.push(e);continue}let e=ee.exec(t.replace(/\r$/,``));e&&(i={fingerprint:``,oldStart:Number(e[1]),oldLines:Number(e[2]??1),newStart:Number(e[3]),newLines:Number(e[4]??1),section:e[5]??``,lines:[]},a=i.oldStart,o=i.newStart,s=a+i.oldLines,c=o+i.newLines,r.push(i))}return function(e){let r=new Map;for(let i of e){let e=i.lines.map(e=>n[e.kind]+e.text+(e.noNewlineAtEnd?`
\\`:``)).join(`
`),a=`${t(e)}-${e.length.toString(36)}`,o=r.get(a)??0;r.set(a,o+1),i.fingerprint=o===0?a:`${a}-${o}`}}(r),r}var i=(e,t)=>e.reduce((e,n)=>e+n.lines.filter(e=>e.kind===t).length,0);function a(e){let t=e.search(/^@@ /m),n=t===-1?e:e.slice(0,t),a=e=>e.exec(n)?.[1],o=a(/^diff --git a\/.+ b\/(.+)$/m);if(!o)throw Error(`Malformed diff: missing file header`);let s=a(/^(?:rename|copy) from (.+)$/m),c=`modified`;/^new file mode/m.test(n)?c=`added`:/^deleted file mode/m.test(n)?c=`removed`:/^rename from/m.test(n)?c=`renamed`:/^copy from/m.test(n)&&(c=`copied`);let l=t===-1?[]:r(e.slice(t)),u={path:o,status:c,additions:i(l,`addition`),deletions:i(l,`deletion`),hunks:l};s&&(u.previousPath=s);let d=a(/^index [\da-f]+\.\.([\da-f]+)/m);return d&&(u.contentId=d),l.length===0&&(u.noPatchReason=/^Binary files /m.test(n)?`binary`:c===`renamed`?`rename-only`:`unavailable`),u}var o=`diff --git a/src/sync/queue.ts b/src/sync/queue.ts
new file mode 100644
index 0000000..f9c0b94
--- /dev/null
+++ b/src/sync/queue.ts
@@ -0,0 +1,41 @@
+import { openDatabase } from '../storage/database';
+import type { NoteChange } from '../api/schema.generated';
+
+export interface QueuedChange {
+  id: number;
+  change: NoteChange;
+  attempts: number;
+  queuedAt: number;
+}
+
+const STORE = 'sync-queue';
+
+/** Adds a change to the queue, replacing an older pending change to the same note. */
+export async function enqueue(change: NoteChange): Promise<void> {
+  const db = await openDatabase();
+  const tx = db.transaction(STORE, 'readwrite');
+  const pending = await tx.store.index('noteId').get(change.noteId);
+
+  if (pending) {
+    await tx.store.put({ ...pending, change, queuedAt: Date.now() });
+  } else {
+    await tx.store.add({ change, attempts: 0, queuedAt: Date.now() });
+  }
+
+  await tx.done;
+}
+
+export async function peek(limit = 20): Promise<QueuedChange[]> {
+  const db = await openDatabase();
+  return db.getAllFromIndex(STORE, 'queuedAt', undefined, limit);
+}
+
+export async function remove(id: number): Promise<void> {
+  const db = await openDatabase();
+  await db.delete(STORE, id);
+}
+
+export async function size(): Promise<number> {
+  const db = await openDatabase();
+  return db.count(STORE);
+}
diff --git a/src/sync/conflict.ts b/src/sync/conflict.ts
new file mode 100644
index 0000000..67aca7b
--- /dev/null
+++ b/src/sync/conflict.ts
@@ -0,0 +1,34 @@
+import type { Note } from '../api/schema.generated';
+
+export type Resolution = 'local' | 'remote' | 'merged';
+
+export interface ResolvedConflict {
+  note: Note;
+  resolution: Resolution;
+}
+
+/**
+ * Three-way merge by paragraph. If both sides edited the same paragraph,
+ * the newer edit wins and the older one is kept in the note's history.
+ */
+export function resolveConflict(base: Note, local: Note, remote: Note): ResolvedConflict {
+  if (local.body === base.body) return { note: remote, resolution: 'remote' };
+  if (remote.body === base.body) return { note: local, resolution: 'local' };
+
+  const baseParts = base.body.split('\\n\\n');
+  const localParts = local.body.split('\\n\\n');
+  const remoteParts = remote.body.split('\\n\\n');
+  const localIsNewer = local.updatedAt > remote.updatedAt;
+
+  const length = Math.max(localParts.length, remoteParts.length);
+  const merged = Array.from({ length }, (_, i) => {
+    if (localParts[i] === baseParts[i]) return remoteParts[i];
+    if (remoteParts[i] === baseParts[i]) return localParts[i];
+    return localIsNewer ? localParts[i] : remoteParts[i];
+  });
+
+  return {
+    note: { ...remote, body: merged.filter(Boolean).join('\\n\\n') },
+    resolution: 'merged',
+  };
+}
diff --git a/src/sync/worker.ts b/src/sync/worker.ts
index 0b25549..6b1bccf 100644
--- a/src/sync/worker.ts
+++ b/src/sync/worker.ts
@@ -1,7 +1,11 @@
-import { pushNote } from '../api/client';
+import { ApiError, fetchNote, pushChange } from '../api/client';
+import { resolveConflict } from './conflict';
+import { enqueue, peek, remove, size } from './queue';
 import { emit } from './events';
 
-const RETRY_DELAY = 5_000;
+const BASE_DELAY = 1_000;
+const MAX_DELAY = 60_000;
 
 let running = false;
+let failures = 0;
 
@@ -18,8 +22,9 @@ export function startSyncWorker(): () => void {
   running = true;
-  const timer = setInterval(flush, RETRY_DELAY);
+  window.addEventListener('online', flush);
+  void flush();
 
   return () => {
     running = false;
-    clearInterval(timer);
+    window.removeEventListener('online', flush);
   };
 }
@@ -34,7 +39,23 @@ async function flush(): Promise<void> {
   if (!running || !navigator.onLine) return;
 
-  for (const note of dirtyNotes) {
-    await pushNote(note);
-    dirtyNotes.delete(note);
+  for (const item of await peek()) {
+    try {
+      await pushChange(item.change);
+      await remove(item.id);
+      failures = 0;
+    } catch (error) {
+      if (error instanceof ApiError && error.status === 409) {
+        const { base, local } = item.change;
+        const remote = await fetchNote(item.change.noteId);
+        const { note } = resolveConflict(base, local, remote);
+        await enqueue({ ...item.change, base: remote, local: note });
+        continue;
+      }
+      failures += 1;
+      scheduleRetry();
+      break;
+    }
   }
+
+  emit('sync:pending', await size());
 }
@@ -52,3 +73,8 @@
 export function isRunning(): boolean {
   return running;
 }
+
+function scheduleRetry(): void {
+  const delay = Math.min(MAX_DELAY, BASE_DELAY * 2 ** failures);
+  setTimeout(flush, delay + Math.random() * 250);
+}
diff --git a/src/sync/index.ts b/src/sync/index.ts
index e73baeb..2fce10c 100644
--- a/src/sync/index.ts
+++ b/src/sync/index.ts
@@ -1,2 +1,4 @@
-export { startSyncWorker } from './worker';
+export { startSyncWorker, isRunning } from './worker';
+export { enqueue, size as pendingCount } from './queue';
+export type { Resolution } from './conflict';
 export { on, off } from './events';
diff --git a/src/api/client.ts b/src/api/client.ts
index 7bafea5..1ff4942 100644
--- a/src/api/client.ts
+++ b/src/api/client.ts
@@ -1,5 +1,15 @@
-import type { Note } from './schema.generated';
+import type { Note, NoteChange } from './schema.generated';
 import { authHeader } from './auth';
 
 const BASE_URL = import.meta.env.VITE_API_URL;
+const TIMEOUT = 10_000;
+
+export class ApiError extends Error {
+  constructor(
+    readonly status: number,
+    message: string,
+  ) {
+    super(message);
+  }
+}
 
@@ -9,7 +19,10 @@ async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
   const response = await fetch(\`\${BASE_URL}\${path}\`, {
     ...init,
+    signal: AbortSignal.timeout(TIMEOUT),
     headers: { 'Content-Type': 'application/json', ...(await authHeader()), ...init.headers },
   });
-  if (!response.ok) throw new Error(\`Request failed: \${response.status}\`);
+  if (!response.ok) {
+    throw new ApiError(response.status, \`\${init.method ?? 'GET'} \${path} failed\`);
+  }
   return response.json();
 }
@@ -31,6 +44,11 @@ export function fetchNote(id: string): Promise<Note> {
   return request(\`/notes/\${id}\`);
 }
 
-export function pushNote(note: Note): Promise<Note> {
-  return request(\`/notes/\${note.id}\`, { method: 'PUT', body: JSON.stringify(note) });
+/** Fails with a 409 ApiError if the note changed on the server since \`change.base\`. */
+export function pushChange(change: NoteChange): Promise<Note> {
+  return request(\`/notes/\${change.noteId}\`, {
+    method: 'PUT',
+    headers: { 'If-Match': change.base.revision },
+    body: JSON.stringify(change.local),
+  });
 }
diff --git a/src/api/auth.ts b/src/api/auth.ts
index c6371c5..3c57af3 100644
--- a/src/api/auth.ts
+++ b/src/api/auth.ts
@@ -12,5 +12,5 @@ let session: Session | null = null;
 export async function authHeader(): Promise<Record<string, string>> {
   if (!session) return {};
-  if (session.expiresAt < Date.now()) await refresh();
+  if (session.expiresAt < Date.now() + 30_000) await refresh();
   return { Authorization: \`Bearer \${session.token}\` };
 }
@@ -27,5 +27,8 @@ async function refresh(): Promise<void> {
+  // Offline is not a reason to sign out: keep the session and let the queue retry.
+  if (!navigator.onLine) return;
+
   const response = await fetch('/auth/refresh', { method: 'POST', credentials: 'include' });
   if (!response.ok) {
     session = null;
     return;
   }
diff --git a/src/api/schema.generated.ts b/src/api/schema.generated.ts
index 304641a..65ca195 100644
--- a/src/api/schema.generated.ts
+++ b/src/api/schema.generated.ts
@@ -1,8 +1,9 @@
-// Generated from openapi.yaml (version 1.8.0). Do not edit.
+// Generated from openapi.yaml (version 1.9.0). Do not edit.
 
 export interface Note {
   id: string;
   title: string;
   body: string;
+  revision: string;
   updatedAt: number;
 }
@@ -24,3 +25,9 @@ export interface Notebook {
   name: string;
   noteIds: string[];
 }
+
+export interface NoteChange {
+  noteId: string;
+  base: Note;
+  local: Note;
+}
diff --git a/src/editor/NoteEditor.tsx b/src/editor/NoteEditor.tsx
index 1c7228e..ff74af5 100644
--- a/src/editor/NoteEditor.tsx
+++ b/src/editor/NoteEditor.tsx
@@ -1,4 +1,5 @@
 import { useState } from 'react';
 import type { Note } from '../api/schema.generated';
+import { SyncBadge } from '../ui/SyncBadge';
 import { useAutosave } from './useAutosave';
 
@@ -14,10 +15,9 @@ export function NoteEditor({ note }: Props) {
   const [body, setBody] = useState(note.body);
-  const { saving, error } = useAutosave(note, body);
+  const { state } = useAutosave(note, body);
 
   return (
     <article className="editor">
       <header>
         <h1>{note.title}</h1>
-        {saving && <span>Saving…</span>}
-        {error && <span role="alert">Could not save</span>}
+        <SyncBadge state={state} />
       </header>
diff --git a/src/editor/useAutosave.ts b/src/editor/useAutosave.ts
index 35a061d..4253d92 100644
--- a/src/editor/useAutosave.ts
+++ b/src/editor/useAutosave.ts
@@ -1,6 +1,8 @@
-import { useEffect, useState } from 'react';
-import { pushNote } from '../api/client';
+import { useEffect, useRef, useState } from 'react';
+import { enqueue } from '../sync';
 import type { Note } from '../api/schema.generated';
 
 const DEBOUNCE = 800;
 
+export type SaveState = 'saved' | 'editing' | 'queued';
+
@@ -9,21 +11,17 @@ const DEBOUNCE = 800;
 export function useAutosave(note: Note, body: string) {
-  const [saving, setSaving] = useState(false);
-  const [error, setError] = useState<Error | null>(null);
+  const [state, setState] = useState<SaveState>('saved');
+  const base = useRef(note);
 
   useEffect(() => {
-    if (body === note.body) return;
+    if (body === base.current.body) return;
+    setState('editing');
     const timer = setTimeout(async () => {
-      setSaving(true);
-      try {
-        await pushNote({ ...note, body });
-      } catch (cause) {
-        setError(cause as Error);
-      } finally {
-        setSaving(false);
-      }
+      const local = { ...note, body, updatedAt: Date.now() };
+      await enqueue({ noteId: note.id, base: base.current, local });
+      setState('queued');
     }, DEBOUNCE);
     return () => clearTimeout(timer);
   }, [note, body]);
 
-  return { saving, error };
+  return { state };
 }
diff --git a/src/storage/indexed-db.ts b/src/storage/database.ts
similarity index 88%
rename from src/storage/indexed-db.ts
rename to src/storage/database.ts
index 6500ea1..2a5479f 100644
--- a/src/storage/indexed-db.ts
+++ b/src/storage/database.ts
@@ -1,6 +1,7 @@
 import { openDB, type IDBPDatabase } from 'idb';
 import { addNotebooks } from './migrations/002_notebooks';
 import { addSearchIndex } from './migrations/003_search_index';
+import { addSyncQueue } from './migrations/004_sync_queue';
 
-const VERSION = 3;
+const VERSION = 4;
 
@@ -15,5 +16,6 @@ export function openDatabase(): Promise<IDBPDatabase> {
     upgrade(db, oldVersion, _newVersion, tx) {
       if (oldVersion < 2) addNotebooks(db);
       if (oldVersion < 3) addSearchIndex(tx);
+      if (oldVersion < 4) addSyncQueue(db);
     },
   });
diff --git a/src/storage/migrations/004_sync_queue.ts b/src/storage/migrations/004_sync_queue.ts
new file mode 100644
index 0000000..0bd74a9
--- /dev/null
+++ b/src/storage/migrations/004_sync_queue.ts
@@ -0,0 +1,7 @@
+import type { IDBPDatabase } from 'idb';
+
+export function addSyncQueue(db: IDBPDatabase): void {
+  const store = db.createObjectStore('sync-queue', { keyPath: 'id', autoIncrement: true });
+  store.createIndex('noteId', 'change.noteId', { unique: true });
+  store.createIndex('queuedAt', 'queuedAt');
+}
diff --git a/src/ui/SyncBadge.tsx b/src/ui/SyncBadge.tsx
new file mode 100644
index 0000000..9220157
--- /dev/null
+++ b/src/ui/SyncBadge.tsx
@@ -0,0 +1,15 @@
+import type { SaveState } from '../editor/useAutosave';
+
+const LABELS: Record<SaveState, string> = {
+  saved: 'All changes saved',
+  editing: 'Editing…',
+  queued: 'Saved on this device',
+};
+
+export function SyncBadge({ state }: { state: SaveState }) {
+  return (
+    <span className={\`sync-badge sync-badge--\${state}\`} role="status">
+      {LABELS[state]}
+    </span>
+  );
+}
diff --git a/src/ui/StatusBar.tsx b/src/ui/StatusBar.tsx
index f037fb2..a97c303 100644
--- a/src/ui/StatusBar.tsx
+++ b/src/ui/StatusBar.tsx
@@ -1,12 +1,21 @@
+import { useEffect, useState } from 'react';
 import { useOnline } from '../hooks/useOnline';
-import { OfflineBanner } from './OfflineBanner';
+import { off, on, pendingCount } from '../sync';
 
 export function StatusBar() {
   const online = useOnline();
+  const [pending, setPending] = useState(0);
+
+  useEffect(() => {
+    void pendingCount().then(setPending);
+    on('sync:pending', setPending);
+    return () => off('sync:pending', setPending);
+  }, []);
 
   return (
     <footer className="status-bar">
-      {!online && <OfflineBanner />}
+      <span>{online ? 'Online' : 'Offline'}</span>
+      {pending > 0 && <span>{pending} waiting to sync</span>}
     </footer>
   );
 }
diff --git a/src/ui/OfflineBanner.tsx b/src/ui/OfflineBanner.tsx
deleted file mode 100644
index 3f6643d..0000000
--- a/src/ui/OfflineBanner.tsx
+++ /dev/null
@@ -1,7 +0,0 @@
-export function OfflineBanner() {
-  return (
-    <div className="offline-banner" role="alert">
-      You are offline. Changes will be lost if you close this tab.
-    </div>
-  );
-}
diff --git a/src/ui/online.ts b/src/hooks/useOnline.ts
similarity index 100%
rename from src/ui/online.ts
rename to src/hooks/useOnline.ts
diff --git a/tests/sync/queue.test.ts b/tests/sync/queue.test.ts
new file mode 100644
index 0000000..8375a75
--- /dev/null
+++ b/tests/sync/queue.test.ts
@@ -0,0 +1,29 @@
+import 'fake-indexeddb/auto';
+import { describe, expect, it } from 'vitest';
+import { enqueue, peek, remove, size } from '../../src/sync/queue';
+import { change } from '../factories';
+
+describe('sync queue', () => {
+  it('returns changes oldest first', async () => {
+    await enqueue(change({ noteId: 'a' }));
+    await enqueue(change({ noteId: 'b' }));
+    const items = await peek();
+    expect(items.map((item) => item.change.noteId)).toEqual(['a', 'b']);
+  });
+
+  it('keeps one entry per note', async () => {
+    await enqueue(change({ noteId: 'c', body: 'first' }));
+    await enqueue(change({ noteId: 'c', body: 'second' }));
+    const items = await peek();
+    const matching = items.filter((item) => item.change.noteId === 'c');
+    expect(matching).toHaveLength(1);
+    expect(matching[0].change.local.body).toBe('second');
+  });
+
+  it('removes delivered changes', async () => {
+    const [first] = await peek(1);
+    const before = await size();
+    await remove(first.id);
+    expect(await size()).toBe(before - 1);
+  });
+});
diff --git a/tests/sync/conflict.test.ts b/tests/sync/conflict.test.ts
new file mode 100644
index 0000000..6c84c39
--- /dev/null
+++ b/tests/sync/conflict.test.ts
@@ -0,0 +1,20 @@
+import { describe, expect, it } from 'vitest';
+import { resolveConflict } from '../../src/sync/conflict';
+import { note } from '../factories';
+
+const base = note({ body: 'one\\n\\ntwo', updatedAt: 1 });
+
+describe('resolveConflict', () => {
+  it('takes the remote note when nothing changed locally', () => {
+    const remote = note({ body: 'one\\n\\n2', updatedAt: 2 });
+    expect(resolveConflict(base, base, remote).resolution).toBe('remote');
+  });
+
+  it('merges edits to different paragraphs', () => {
+    const local = note({ body: '1\\n\\ntwo', updatedAt: 3 });
+    const remote = note({ body: 'one\\n\\n2', updatedAt: 2 });
+    const result = resolveConflict(base, local, remote);
+    expect(result.resolution).toBe('merged');
+    expect(result.note.body).toBe('1\\n\\n2');
+  });
+});
diff --git a/tests/api/client.test.ts b/tests/api/client.test.ts
index a8c711d..8a326ae 100644
--- a/tests/api/client.test.ts
+++ b/tests/api/client.test.ts
@@ -3,4 +3,4 @@
-import { fetchNote, pushNote } from '../../src/api/client';
-import { note } from '../factories';
+import { fetchNote, pushChange } from '../../src/api/client';
+import { change } from '../factories';
 
 describe('api client', () => {
@@ -22,5 +22,10 @@ describe('api client', () => {
-  it('throws when saving fails', async () => {
-    server.respondWith(500);
-    await expect(pushNote(note())).rejects.toThrow('Request failed: 500');
+  it('sends the base revision', async () => {
+    await pushChange(change({ revision: 'r7' }));
+    expect(server.lastRequest.headers.get('If-Match')).toBe('r7');
+  });
+
+  it('exposes the status when saving fails', async () => {
+    server.respondWith(409);
+    await expect(pushChange(change())).rejects.toMatchObject({ status: 409 });
   });
 });
diff --git a/e2e/offline.spec.ts b/e2e/offline.spec.ts
new file mode 100644
index 0000000..0879fd8
--- /dev/null
+++ b/e2e/offline.spec.ts
@@ -0,0 +1,16 @@
+import { expect, test } from '@playwright/test';
+
+test('an edit made offline survives a reload and syncs later', async ({ page, context }) => {
+  await page.goto('/notes/welcome');
+  await context.setOffline(true);
+
+  await page.getByRole('textbox').fill('Written on a train');
+  await expect(page.getByText('Saved on this device')).toBeVisible();
+  await expect(page.getByText('1 waiting to sync')).toBeVisible();
+
+  await context.setOffline(false);
+  await expect(page.getByText('waiting to sync')).toBeHidden();
+
+  await page.reload();
+  await expect(page.getByRole('textbox')).toHaveValue('Written on a train');
+});
diff --git a/docs/offline-sync.md b/docs/offline-sync.md
new file mode 100644
index 0000000..a2a7e79
--- /dev/null
+++ b/docs/offline-sync.md
@@ -0,0 +1,17 @@
+# Offline sync
+
+Edits are written to a queue in IndexedDB first and sent to the server second. The editor never
+waits for the network.
+
+![How an edit travels from the editor to the server](images/sync-flow.png)
+
+## Conflicts
+
+Each queued change stores the note it was based on. If the server has a newer revision, it answers
+with \`409 Conflict\` and the client merges paragraph by paragraph. When both sides changed the same
+paragraph, the newer edit wins.
+
+## Retries
+
+Failed requests are retried with exponential backoff, starting at one second and capped at one
+minute. Coming back online triggers a retry immediately.
diff --git a/docs/images/sync-flow.png b/docs/images/sync-flow.png
new file mode 100644
index 0000000..99455a8
Binary files /dev/null and b/docs/images/sync-flow.png differ
diff --git a/README.md b/README.md
index 76f1291..0e26a76 100644
--- a/README.md
+++ b/README.md
@@ -5,6 +5,7 @@
 A small notebook that stays out of your way.
 
 - Markdown with live preview
 - Full-text search
+- Works offline and syncs when you are back
 - Keyboard-first
 
@@ -31,6 +32,7 @@ ## Development
 | Command         | What it does             |
 | --------------- | ------------------------ |
 | \`npm run dev\`   | Start the dev server     |
 | \`npm test\`      | Run unit tests           |
+| \`npm run e2e\`   | Run browser tests        |
 
-Saving requires a connection to the API.
+See [Offline sync](docs/offline-sync.md) for how saving works without a connection.
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index 0a4a6e7..e3dfbca 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -18,3 +18,10 @@ jobs:
       - run: npm ci
       - run: npm run lint
       - run: npm test
+      - run: npx playwright install --with-deps chromium
+      - run: npm run e2e
+      - uses: actions/upload-artifact@v4
+        if: failure()
+        with:
+          name: playwright-report
+          path: playwright-report/
diff --git a/package.json b/package.json
index 6da2597..b776d3c 100644
--- a/package.json
+++ b/package.json
@@ -1,4 +1,4 @@
 {
   "name": "lumen-notes",
-  "version": "1.8.2",
+  "version": "1.9.0",
   "type": "module",
@@ -8,4 +8,5 @@
     "build": "tsc && vite build",
     "lint": "eslint .",
-    "test": "vitest run"
+    "test": "vitest run",
+    "e2e": "playwright test"
   },
@@ -21,3 +22,5 @@
   "devDependencies": {
+    "@playwright/test": "^1.52.0",
     "eslint": "^9.26.0",
+    "fake-indexeddb": "^6.0.0",
     "typescript": "^5.8.3",
diff --git a/vite.config.ts b/vite.config.ts
index 729da1a..1c53a0a 100644
--- a/vite.config.ts
+++ b/vite.config.ts
@@ -6,5 +6,6 @@ export default defineConfig({
   plugins: [react()],
   test: {
     environment: 'jsdom',
+    exclude: ['e2e/**', 'node_modules/**'],
   },
 });
diff --git a/package-lock.json b/package-lock.json
index 95135e6..0835db6 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1,4 +1,4 @@
 {
   "name": "lumen-notes",
-  "version": "1.8.2",
+  "version": "1.9.0",
   "lockfileVersion": 3,
@@ -6,6 +6,8 @@
   "packages": {
     "": {
       "name": "lumen-notes",
-      "version": "1.8.2",
+      "version": "1.9.0",
       "devDependencies": {
+        "@playwright/test": "^1.52.0",
         "eslint": "^9.26.0",
+        "fake-indexeddb": "^6.0.0",
@@ -1184,0 +1187,14 @@
+    "node_modules/@playwright/test": {
+      "version": "1.52.0",
+      "dev": true,
+      "license": "Apache-2.0",
+      "dependencies": {
+        "playwright": "1.52.0"
+      },
+      "bin": {
+        "playwright": "cli.js"
+      },
+      "engines": {
+        "node": ">=18"
+      }
+    },
@@ -2790,0 +2807,8 @@
+    "node_modules/fake-indexeddb": {
+      "version": "6.0.0",
+      "dev": true,
+      "license": "Apache-2.0",
+      "engines": {
+        "node": ">=18"
+      }
+    },
`,s={id:`demo`,capabilities:{comments:!1,checks:!1,viewedStateSync:!1,suggestions:!1},load:async()=>({id:`demo:lumen-notes#214`,reference:`lumen-notes#214`,title:`Save notes offline and sync them later`,description:`Until now, saving a note needed a connection, and an edit made on a train was lost when the tab closed. Edits now go into a local queue first and are sent when the server is reachable.

Start with the queue and the worker in src/sync. The 409 handling in the worker is the part I am least sure about. The database rename comes with a migration, so please check that too.`,author:{name:`mira-holt`},baseBranch:`main`,headBranch:`offline-sync`,headSha:`7c1e5b0d9a4f38261be07f5c2d94ea6b138f70c2`,state:`open`,files:o.split(/^(?=diff --git )/m).filter(e=>e.startsWith(`diff --git `)).map(a),threads:[],checks:[]})},c=class extends Error{kind;resetAt;constructor(e,t=null){super(`Loading failed: ${e}`),this.name=`LoadError`,this.kind=e,this.resetAt=t}};async function l(e){let{status:t,headers:n}=e;return t===401?new c(`bad-token`):t===404?new c(`not-found`):t===403||t===429?t===429||n.get(`x-ratelimit-remaining`)===`0`||n.has(`retry-after`)||/rate limit/i.test(await e.text().catch(()=>``))?new c(`rate-limit`,function(e){let t=Number(e.headers.get(`retry-after`));if(t>0)return new Date(Date.now()+t*1e3);let n=Number(e.headers.get(`x-ratelimit-reset`));return n>0&&e.headers.get(`x-ratelimit-remaining`)===`0`?new Date(n*1e3):null}(e)):new c(`forbidden`):new c(`server`)}var u=e=>Number(/[?&]page=(\d+)[^>]*>; rel="last"/.exec(e.headers.get(`link`)??``)?.[1]??1);function d(e,t=(...e)=>fetch(...e)){async function n(n,r){let i={Accept:`application/vnd.github+json`,"X-GitHub-Api-Version":`2022-11-28`},a=e(),o;a&&(i.Authorization=`Bearer ${a}`);try{o=await t(`https://api.github.com${n}`,{headers:i,signal:r??null,credentials:`omit`,referrerPolicy:`no-referrer`,cache:`no-store`})}catch{throw r?.throwIfAborted(),new c(`network`)}if(!o.ok)throw await l(o);try{return{body:await o.json(),response:o}}catch{throw r?.throwIfAborted(),new c(`network`)}}return{get:async(e,t)=>(await n(e,t)).body,async getAll(e,t,r){let i=t=>n(`${e}?per_page=100&page=${t}`,r),a=await i(1),o=u(a.response);return{items:[a,...await Promise.all(Array.from({length:Math.min(o,30)-1},(e,t)=>i(t+2)))].flatMap(({body:e})=>t(e)),complete:o<=30}}}}var f=new Set([`e69de29bb2d1d6434b8b29ae775ad8c2e48c5391`,`473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813`]),p=e=>e&&/^https?:\/\//i.test(e)?{url:e}:{},m=e=>e?{name:e.login,...p(e.html_url)}:{name:`ghost`},h=e=>(e??``).replace(/\r\n/g,`
`).replace(/(`{3,}|~{3,}|`)[\s\S]*?\1|<!--[\s\S]*?-->/g,e=>e.startsWith(`<!--`)?``:e).trim(),g=(e,t)=>e.reduce((e,n)=>e+n.lines.filter(e=>e.kind===t).length,0);function _(e){let t=r(e.patch??``),n={path:e.filename,status:e.status===`unchanged`?`changed`:e.status,additions:e.additions,deletions:e.deletions,hunks:t};return e.previous_filename&&(n.previousPath=e.previous_filename),e.sha&&(n.contentId=e.sha),t.length===0?n.noPatchReason=e.changes>0?`too-large`:e.status===`renamed`||e.status===`copied`?`rename-only`:e.sha&&f.has(e.sha)?`empty`:e.status===`modified`||e.status===`changed`?`no-text-changes`:`binary`:(g(t,`addition`)<e.additions||g(t,`deletion`)<e.deletions)&&(n.patchTruncated=!0),n}var v={success:`success`,failure:`failure`,startup_failure:`failure`,timed_out:`timed-out`,action_required:`action-required`,neutral:`neutral`,skipped:`skipped`,cancelled:`cancelled`,stale:`stale`},y=e=>({id:`status:${e.id}`,name:e.context,status:e.state===`error`?`failure`:e.state===`pending`?`running`:e.state,...p(e.target_url)}),b=e=>({id:`check:${e.id}`,name:e.name,status:e.status===`completed`?v[e.conclusion??``]??`neutral`:e.status===`in_progress`?`running`:`queued`,...p(e.html_url)});async function x(e,t){let n=crypto.subtle;if(!n)return e;let r=await n.digest(`SHA-256`,new TextEncoder().encode(t));return`${e}#diff-${[...new Uint8Array(r)].map(e=>e.toString(16).padStart(2,`0`)).join(``)}`}async function S(e,t){try{let{items:t,complete:n}=await e;return n?{items:t}:{items:t,problem:`Only the first 3,000 are shown.`}}catch(e){if(!(e instanceof c))throw e;return{items:[],problem:t(e)}}}var C=/^(?!.*-$)[a-z\d][a-z\d-]{0,38}$/i,w=/^(?!\.{1,2}$)[\w.-]{1,100}$/,T=/^([^/\s#]+)\/([^/\s#]+)#(\d+)$/,E=`https://github.com/owner/repo/pull/123`,D=e=>({ok:!1,message:e});function O(e,t,n){if(!C.test(e)||!w.test(t))return D(`That owner or repository name isn’t valid on GitHub. Check the link for typos.`);let r=Number(n);return!/^\d+$/.test(n)||!Number.isSafeInteger(r)||r<1?D(`The pull request number is missing or invalid. Try a link like ${E}.`):{ok:!0,reference:{owner:e,repo:t,number:r}}}function k(e){return A(e,!0)}function A(e,t){let n=e.trim();if(!n)return D(`Paste a pull request link first, for example ${E}.`);let r=T.exec(n);if(r)return O(r[1],r[2],r[3]);if(n.startsWith(`?`))return j(new URLSearchParams(n),t);let i=function(e){let t=/^(www\.)?github\.com\//i.test(e)?`https://${e}`:e;try{let e=new URL(t);return e.protocol===`https:`||e.protocol===`http:`?e:null}catch{return null}}(n);if(!i)return D(`That doesn’t look like a pull request. Try ${E} or owner/repo#123.`);if(!/^(www\.)?github\.com$/i.test(i.hostname))return i.searchParams.has(`pr`)?j(i.searchParams,t):D(`Only pull requests on github.com are supported right now.`);let[a,o,s,c]=i.pathname.split(`/`).filter(Boolean);return!a||!o||s!==`pull`?D(`That GitHub link isn’t a pull request. It should look like ${E}.`):O(a,o,c??``)}function j(e,t){let n=e.get(`pr`);return!t||!n?D(`That share link doesn’t contain a pull request. Ask for a new link.`):A(n,!1)}var M=({owner:e,repo:t,number:n})=>`${e}/${t}#${n}`,N=({owner:e,repo:t,number:n})=>`https://github.com/${e}/${t}/pull/${n}`,P=`pr-palace:github-token`,e=class{#e;#t=null;constructor(e){this.#e=e;try{this.#t=e?.getItem(P)??null}catch{}}get=()=>this.#t;set(e){let t=e.trim();if(!/^[\x21-\x7e]{20,}$/.test(t))return!1;this.#t=t;try{this.#e?.setItem(P,t)}catch{}return!0}clear(){this.#t=null;try{this.#e?.removeItem(P)}catch{}}},te=new Set([`package-lock.json`,`npm-shrinkwrap.json`,`pnpm-lock.yaml`,`yarn.lock`,`bun.lock`,`bun.lockb`,`composer.lock`,`cargo.lock`,`gemfile.lock`,`poetry.lock`,`uv.lock`,`go.sum`]),ne=/(^|\/)(dist|vendor|generated|__generated__|__snapshots__)\/|\.(generated|gen|min)\.[^/]+$|\.snap$/i,re=/(^|\/)(tests?|__tests__|specs?|e2e|cypress)\/|\.(test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i,ie=/(^|\/)docs?\/|\.(md|mdx|rst|adoc)$|(^|\/)(license|changelog|authors)(\.[^/]+)?$/i,ae=/(^|\/)(package\.json|tsconfig[^/]*\.json|dockerfile[^/]*|makefile|go\.mod|cargo\.toml|pyproject\.toml|[^/]+\.config\.[^/]+)$/i,oe=/^\.[^/]+(\/|$)|^[^/]+\.(ya?ml|toml|ini|json)$/i,se=new Set([`src`,`lib`,`app`]),ce=new Set([`packages`,`apps`,`crates`,`services`]);function le(e){let t=e.slice(e.lastIndexOf(`/`)+1).toLowerCase();return te.has(t)||ne.test(e)?`generated`:re.test(e)?`tests`:ae.test(e)||oe.test(e)?`config`:ie.test(e)?`docs`:`source`}function ue(e){let[t,n]=e.split(`/`).slice(0,-1);return t?n&&ce.has(t)?`${t}/${n}`:n&&se.has(t)?n:t:`root`}var de={tests:`Tests`,docs:`Documentation`,config:`Configuration & CI`,generated:`Generated & lockfiles`},et=[`source`,`tests`,`docs`,`config`,`generated`];function tt(e){let t=new Map;for(let n of e){let e=le(n.path),r=e===`source`?ue(n.path):``,i=e===`source`?`source:${r}`:e,a=t.get(i);a||(a={id:i,kind:e,label:e===`source`?r:de[e],collapsedByDefault:e===`generated`,files:[]},t.set(i,a)),a.files.push(n)}let n=(e,t)=>e<t?-1:+(e>t);for(let e of t.values())e.files.sort((e,t)=>n(e.path,t.path));return[...t.values()].sort((e,t)=>et.indexOf(e.kind)-et.indexOf(t.kind)||n(e.label,t.label))}var nt=`http://www.w3.org/2000/svg`,F=70*Math.PI/180,I=.9,rt=.45,it=.62,L=520;function at(e,t){let n=document.createElementNS(nt,`polygon`);return n.setAttribute(`points`,e.map(([e,t])=>`${e.toFixed(1)},${t.toFixed(1)}`).join(` `)),n.setAttribute(`class`,t),n}function R(e,t){let n=Math.cos(e)+rt;return[Math.sin(e)/n*L,(t-.5)*it/n*L]}function ot(e){let t=Math.max(...e.hunks.map(e=>e.oldStart+e.lines.length),40);return e.hunks.map(e=>{let n=Math.min(e.oldStart/t,.97),r=e.lines.some(e=>e.kind===`addition`),i=e.lines.some(e=>e.kind===`deletion`);return{top:n,bottom:Math.min(1,n+Math.max(.03,e.lines.length/t)),className:r&&i?`arc-changed`:r?`arc-added`:`arc-removed`}})}function z(e,t={},...n){let{attrs:r,...i}=t,a=Object.assign(document.createElement(e),i);for(let[e,t]of Object.entries(r??{}))a.setAttribute(e,t);return a.append(...n.filter(e=>!!e||e===``)),a}var B=(e,...t)=>z(`a`,{href:e,target:`_blank`,rel:`noopener noreferrer`},...t),V=(e,t)=>`${e} ${t}${e===1?``:`s`}`;function st({tokens:e,open:t,onChange:n}){let r=z(`p`,{id:`token-status`,attrs:{role:`status`}}),i=z(`input`,{id:`token-input`,className:`token-input`,type:`text`,autocomplete:`off`,autocapitalize:`none`,spellcheck:!1,attrs:{"aria-describedby":`token-status`}}),a=z(`button`,{type:`button`,className:`button`,onclick:()=>{e.clear(),o(`The token was cleared.`),i.focus(),n()}},`Clear token`),o=t=>{r.textContent=t,a.hidden=e.get()===null};return o(e.get()?`A token is in use in this tab.`:``),z(`details`,{className:`token`,open:t},z(`summary`,{},`Access token for private pull requests and higher limits`),z(`p`,{},`Public pull requests need no token. For private ones, `,B(`https://github.com/settings/personal-access-tokens/new`,`create a fine-grained token`),` for the repository with read access to Metadata, Contents, Pull requests and Commit statuses. It stays in this browser tab, is sent only to api.github.com, and is gone when you close the tab.`),z(`form`,{noValidate:!0,onsubmit:t=>{t.preventDefault();let r=e.set(i.value);i.value=``,r?(o(`The token is in use in this tab.`),n()):(o(`That doesn’t look like a GitHub token. Copy the whole token and try again.`),i.focus())}},z(`label`,{htmlFor:`token-input`},`GitHub access token`),z(`div`,{className:`entry-row`},i,z(`button`,{type:`submit`,className:`button`},`Use token`),a)),r)}function ct(e,t){if(!e)return`Try again in a few minutes.`;let n=Math.max(1,Math.ceil((e.getTime()-t.getTime())/6e4));return`You can try again at ${e.toLocaleTimeString([],{hour:`2-digit`,minute:`2-digit`})}, in ${n===1?`about a minute`:`${n} minutes`}.`}function lt(e,t,n=new Date){switch(e?.kind){case`not-found`:return{text:t?`was not found. It doesn’t exist, or your access token may not read this repository.`:`was not found. It doesn’t exist, or it is private. To open a private pull request, add an access token below.`,tokenHelps:!0};case`rate-limit`:return{text:`can’t be loaded right now because GitHub’s request limit is used up. ${ct(e.resetAt,n)}${t?``:` With an access token the limit is much higher.`}`,tokenHelps:!t};case`bad-token`:return{text:`can’t be loaded because GitHub rejected your access token. It may have expired or be incomplete. Clear it or enter a new one below.`,tokenHelps:!0};case`forbidden`:return{text:t?`can’t be loaded because GitHub doesn’t accept this access token here. The organization may have to approve it first. For a public pull request, clear the token and try again.`:`can’t be loaded because GitHub refused access.`,tokenHelps:!0};case`network`:return{text:`can’t be loaded because GitHub couldn’t be reached. Check your connection and try again.`,tokenHelps:!1};case`server`:return{text:`can’t be loaded because GitHub answered with an error. Try again in a moment.`,tokenHelps:!1};default:return{text:`can’t be shown because something unexpected went wrong here. Try again, or open it on GitHub.`,tokenHelps:!1}}}var ut=(e,t)=>z(`main`,{className:`loading`},z(`h1`,{},`Opening ${e}`),z(`p`,{attrs:{role:`status`}},`Loading the changes, comments and checks from GitHub…`),z(`progress`,{attrs:{"aria-label":`Loading`}}),z(`button`,{type:`button`,className:`button`,onclick:t},`Cancel`)),H=e=>e.flatMap(({path:e,hunks:t})=>Array.from({length:Math.max(1,t.length)},(t,n)=>({path:e,hunk:n})));function dt(e,t,n){let r=H(e);return r[r.findIndex(e=>e.path===t.path&&e.hunk===t.hunk)+n]??null}function en(e,t,n){let r=e[e.findIndex(({path:e})=>e===t.path)+n];return r?{path:r.path,hunk:0}:null}function tn(e,t){return H(e).find(({path:e,hunk:n})=>!t.isReviewed(e,n))??null}function nn(e,{headSha:t,baseBranch:n}){let r=e.hunks.map(e=>e.fingerprint);if(r.length>0&&!e.patchTruncated)return r;let i=`${e.contentId??t}:${n}:+${e.additions}-${e.deletions}`;return r.length>0?r.map(e=>`${e}@${i}`):[`file:${e.status}:${e.previousPath??``}:${i}`]}var rn=class{#e;#t;#n=new Map;#r=new Map;#i=null;constructor(e,t=null){this.#e=e,this.#t=t;for(let t of e.files)this.#n.set(t.path,nn(t,e)),this.#r.set(t.path,new Set);this.#o()}unitCount(e){return this.#n.get(e)?.length??0}reviewedCount(e){return this.#r.get(e)?.size??0}isReviewed(e,t){let n=this.#n.get(e)?.[t];return n!==void 0&&this.#r.get(e).has(n)}isFileReviewed(e){return this.unitCount(e)>0&&this.reviewedCount(e)===this.unitCount(e)}setReviewed(e,t,n){let r=this.#n.get(e)?.[t];r!==void 0&&(this.#o(),n?this.#r.get(e).add(r):this.#r.get(e).delete(r),this.#c())}setFileReviewed(e,t){let n=this.#n.get(e);n&&(this.#o(),this.#r.set(e,new Set(t?n:[])),this.#c())}progress(){let e=[...this.#n.keys()],t=t=>e.reduce((e,n)=>e+t(n),0);return{reviewedHunks:t(e=>this.reviewedCount(e)),totalHunks:t(e=>this.unitCount(e)),reviewedFiles:e.filter(e=>this.isFileReviewed(e)).length,totalFiles:e.length}}get#a(){return`pr-palace:review:v1:${this.#e.id}`}#o(){try{let e=this.#t?.getItem(this.#a)??null;if(e===null||e===this.#i)return;let t=JSON.parse(e)?.reviewed;this.#i=e;for(let[e,n]of this.#n){let r=t?.[e],i=Array.isArray(r)?r:[];this.#r.set(e,new Set(n.filter(e=>i.includes(e))))}}catch{}}#s(){let e=JSON.parse(this.#i??`null`),t=Object.create(null);for(let[n,r]of Object.entries(e?.reviewed??{})){let e=this.#n.get(n)??[],i=Array.isArray(r)?r.filter(t=>!e.includes(t)):[];i.length>0&&(t[n]=i)}return t}#c(){try{let e=this.#s();for(let[t,n]of this.#r)n.size>0&&(e[t]=[...e[t]??[],...n]);let t={headSha:this.#e.headSha,reviewed:e},n=JSON.stringify(t);this.#t?.setItem(this.#a,n),this.#i=n}catch{}}};function an({state:e,author:t,headBranch:n,baseBranch:r}){let i=z(`code`,{},n),a=z(`code`,{},r);switch(e){case`merged`:return[i,` by ${t.name} was merged into `,a,`. `];case`closed`:return[i,` by ${t.name} was closed without merging into `,a,`. `];default:return[e===`draft`?`Draft: `:``,`${t.name} wants to merge `,i,` into `,a,`. `]}}var U={failure:{label:`failed`,tone:`bad`},"timed-out":{label:`timed out`,tone:`bad`},"action-required":{label:`needs action`,tone:`bad`},cancelled:{label:`cancelled`,tone:`none`},stale:{label:`stale`,tone:`none`},running:{label:`running`,tone:`open`},queued:{label:`queued`,tone:`open`},success:{label:`passed`,tone:`good`},neutral:{label:`neutral`,tone:`none`},skipped:{label:`skipped`,tone:`none`}},W=Object.keys(U);function on({outdated:e,position:t}){return e?`Outdated: these lines have changed since`:t?`On ${t.side===`old`?`old line`:`line`} ${t.line}`:`On the whole file`}function sn(e,{showPath:t}={showPath:!1}){return z(`article`,{className:`thread`,attrs:{"aria-label":`Comment thread`}},z(`header`,{},z(`span`,{className:e.outdated?`outdated`:``},on(e)),!!e.url&&B(e.url,`View thread on GitHub`)),t&&z(`code`,{className:`thread-path`},e.path),...e.comments.map(({author:e,body:t,createdAt:n})=>z(`div`,{className:`comment`},z(`p`,{className:`comment-meta`},z(`strong`,{},e.name),` `,z(`time`,{dateTime:n},new Date(n).toLocaleDateString())),z(`div`,{className:`comment-body`},t))))}var G={added:`Added`,modified:`Modified`,removed:`Deleted`,renamed:`Renamed`,copied:`Copied`,changed:`Changed`},cn={binary:`This is a binary file, so there is no text to compare.`,"rename-only":`The file was moved. None of its text changed.`,empty:`This file is empty.`,"no-text-changes":`No text changed here. Either this is a binary file, or only its permissions changed.`,"too-large":`This diff is too large to be shown here.`,unavailable:`No diff is available for this file.`},ln={context:` `,addition:`+`,deletion:`-`},un={context:``,addition:`Added: `,deletion:`Deleted: `},dn=(e,{position:t})=>t!==void 0&&(t.side===`old`?e.oldNumber:e.newNumber)===t.line,er=3e3,tr=48,nr={added:`A`,modified:`M`,removed:`D`,renamed:`R`,copied:`C`,changed:`M`},K=[[`j`,`next-hunk`,`Next hunk`],[`k`,`previous-hunk`,`Previous hunk`],[`n`,`next-file`,`Next file`],[`p`,`previous-file`,`Previous file`],[`x`,`toggle-reviewed`,`Mark the current hunk reviewed or unreviewed`],[`u`,`first-unreviewed`,`Go to the first unreviewed hunk`],[`?`,`help`,`Show or close this list`]],rr=`input:not([type="checkbox"]), textarea, select, [contenteditable]`;function ir(e){try{return window[e]}catch{return null}}var ar=document.querySelector(`#app`),or=function(){let e=ir(`localStorage`),t=/\/pr-preview\/(pr-\d+)\//.exec(location.pathname)?.[1];return!e||!t?e:{getItem:n=>e.getItem(`${t}:${n}`),setItem:(n,r)=>e.setItem(`${t}:${n}`,r)}}(),q=new e(ir(`sessionStorage`)),sr=function(e,t){let n=d(e,t),r=(t,n)=>({kind:r})=>r===`rate-limit`?`GitHub’s request limit was reached before the ${t} loaded.`:e()&&(r===`forbidden`||r===`not-found`)?n:`The ${t} couldn’t be loaded. Reload the page to try again.`;return{id:`github`,capabilities:{comments:!0,checks:!0,viewedStateSync:!1,suggestions:!1},async load(e,t){let{owner:i,repo:a,number:o}=e,s=await n.get(`/repos/${i}/${a}/pulls/${o}`,t),c=`/repos/${s.base.repo.full_name}`,l=`${c}/pulls/${o}`,u=await n.getAll(`${l}/files`,e=>e,t),[d,f,g]=await Promise.all([S(n.getAll(`${l}/comments`,e=>e,t),r(`comments`,`The access token may not read the comments.`)),S(n.getAll(`${c}/commits/${s.head.sha}/check-runs`,e=>e.check_runs,t),r(`check runs`,`GitHub doesn’t let fine-grained tokens read check runs of private repositories, which include GitHub Actions results.`)),S(n.getAll(`${c}/commits/${s.head.sha}/status`,e=>e.statuses,t),r(`commit statuses`,`To see commit statuses, the access token needs read access to Commit statuses.`))]),v=function(e){let t=`${e.base.repo.full_name}#${e.number}`,n=e.head.repo?.full_name!==e.base.repo.full_name;return{id:`github:${e.base.repo.id}#${e.number}`,reference:t,title:e.title,description:h(e.body),author:m(e.user),baseBranch:e.base.ref,headBranch:n&&e.head.repo?`${e.head.repo.full_name}:${e.head.ref}`:e.head.ref,headSha:e.head.sha,state:e.merged?`merged`:e.state===`closed`?`closed`:e.draft?`draft`:`open`,...p(e.html_url),totals:{files:e.changed_files,additions:e.additions,deletions:e.deletions}}}(s),C=u.items.map(_);for(let e of C)v.url&&(e.noPatchReason||e.patchTruncated)&&(e.url=await x(`${v.url}/files`,e.path));return{...v,files:C,threads:function(e){let t=new Map;for(let n of[...e].sort((e,t)=>e.id-t.id)){let e=n.in_reply_to_id??n.id,r=t.get(e);if(!r){let i=n.line??null,a=n.subject_type===`file`;r={id:String(e),path:n.path,outdated:!a&&i===null,comments:[],...p(n.html_url)},!a&&i!==null&&(r.position={side:n.side===`LEFT`?`old`:`new`,line:i}),t.set(e,r)}r.comments.push({id:String(n.id),author:m(n.user),body:h(n.body),createdAt:n.created_at,...p(n.html_url)})}return[...t.values()]}(d.items),checks:[...f.items.map(b),...g.items.map(y)],incomplete:{...d.problem&&{threads:d.problem},...f.problem||g.problem?{checks:[f.problem,g.problem].filter(Boolean).join(` `)}:{}}}}}}(q.get),cr=await s.load(),J=null,lr=null,ur=()=>Y(`?demo`);function Y(e){history.pushState(null,``,`${location.pathname}${e}`),$(),X(`h1`)}function X(e){let t=ar.querySelector(e);t?.setAttribute(`tabindex`,`-1`),t?.focus()}function Z(e,t){J?.destroy(),J=null,document.title=e?`${e} · Pull Request Palace`:`Pull Request Palace`,ar.replaceChildren(t),window.scrollTo(0,0)}function dr(e,t){let n=function(e){let{changeSet:t,capabilities:n,storage:r,onLeave:i}=e,a=new rn(t,r),o=tt(t.files),s=o.flatMap(e=>e.files),c=new Map(s.flatMap(e=>e.status===`renamed`&&e.previousPath?[[e.previousPath,e.path]]:[]));for(let e of s)c.set(e.path,e.path);let l=new Map,u=[];for(let e of t.threads){let t=c.get(e.path);t===void 0?u.push(e):l.set(t,[...l.get(t)??[],e])}let d=e=>l.get(e)??[],f={path:s[0]?.path??``,hunk:0},p=null,m=z(`p`,{className:`announcement`,attrs:{role:`status`}}),h=z(`progress`,{attrs:{"aria-label":`Hunks reviewed`}}),g=z(`span`,{className:`progress-text`}),_=z(`main`,{className:`stage`,onscroll:()=>T()}),v=function(){let e=z(`dialog`,{className:`help`,attrs:{"aria-labelledby":`help-title`},onclick:t=>{t.target===e&&e.close()}},z(`div`,{className:`help-content`},z(`h2`,{id:`help-title`},`Keyboard shortcuts`),z(`dl`,{},...K.map(([e,,t])=>z(`div`,{},z(`dt`,{},z(`kbd`,{},e)),z(`dd`,{},t)))),z(`button`,{type:`button`,className:`button`,onclick:()=>e.close()},`Close`)));return e}(),y=function(e,t,n,r){let i=new Map,a,o=e.map(e=>{let t=z(`span`,{className:`group-count`}),a=z(`ul`,{},...e.files.map(e=>{let t=e.path.lastIndexOf(`/`)+1,a=z(`span`,{className:`entry-count`}),o=n(e.path),s=z(`button`,{type:`button`,className:`file-entry`,title:e.path,onclick:()=>r(e.path)},z(`span`,{className:`status-letter status--${e.status}`,title:G[e.status]},z(`span`,{attrs:{"aria-hidden":`true`}},nr[e.status]),z(`span`,{className:`visually-hidden`},`${G[e.status]} `)),z(`span`,{className:`entry-path`},z(`span`,{className:`entry-name`},e.path.slice(t)),t>0&&z(`span`,{className:`entry-directory`},e.path.slice(0,t)),o>0&&z(`span`,{className:`entry-threads`},V(o,`comment thread`))),a);return i.set(e.path,{button:s,count:a,reviewed:null}),z(`li`,{},s)}));return{group:e,details:z(`details`,{className:`group`,open:!e.collapsedByDefault},z(`summary`,{},z(`span`,{className:`group-label`},e.label),t),a),count:t}});return{element:z(`nav`,{className:`file-list`,attrs:{"aria-label":`Changed files`}},...o.map(({details:e})=>e)),update(e){a?.removeAttribute(`aria-current`),a=i.get(e)?.button,a?.setAttribute(`aria-current`,`true`);for(let[e,n]of i){let r=t.reviewedCount(e);if(r===n.reviewed)continue;n.reviewed=r;let{button:i,count:a}=n,o=t.unitCount(e),s=r===o;i.classList.toggle(`is-reviewed`,s),a.replaceChildren(z(`span`,{attrs:{"aria-hidden":`true`}},s?`✓`:`${r}/${o}`),z(`span`,{className:`visually-hidden`},s?` reviewed`:` ${r} of ${o} hunks reviewed`))}for(let{group:e,count:n}of o){let r=e.files.filter(e=>t.isFileReviewed(e.path)).length;n.textContent=`${r}/${e.files.length}`,n.setAttribute(`aria-label`,`${r} of ${e.files.length} files reviewed`)}},reveal(e){let t=i.get(e)?.button,n=t?.closest(`details`);n&&(n.open=!0),t?.scrollIntoView({block:`nearest`})},focus(e){i.get(e)?.button.focus()}}}(o,a,e=>d(e).length,e=>{if(e!==f.path)return w({path:e,hunk:0});j.dataset.pane=`diff`,p?.focusHunk(f.hunk,{scroll:!1})}),b=z(`button`,{type:`button`,className:`button button--primary`,onclick:()=>O(`toggle-reviewed`)}),x=e=>{m.textContent=e},S=()=>{y.update(f.path),p?.update(f.hunk);let e=a.progress();h.max=Math.max(1,e.totalHunks),h.value=e.reviewedHunks,g.textContent=`${e.reviewedHunks} of ${V(e.totalHunks,`hunk`)}, ${e.reviewedFiles} of ${V(e.totalFiles,`file`)} reviewed`,b.textContent=a.isReviewed(f.path,f.hunk)?`Reviewed ✓`:`Mark reviewed`},C=e=>{let t=s.find(t=>t.path===e);t?(p=function(e){let{file:t,threads:n,review:r,onSelect:i,onToggleHunk:a,onToggleFile:o}=e,s=r.unitCount(t.path),c=z(`input`,{type:`checkbox`,onchange:()=>o(c.checked)}),l=new Map(n.map(e=>[e,sn(e)])),u=e=>{let t=[...l].filter(([t])=>dn(e,t));for(let[e]of t)l.delete(e);let n=function(e){let t=e=>z(`td`,{className:`line-number`,attrs:{"data-number":e?.toString()??``}});return z(`tr`,{className:`line line--${e.kind}`},t(e.oldNumber),t(e.newNumber),z(`td`,{className:`line-sign`,attrs:{"data-sign":ln[e.kind]}}),z(`td`,{className:`line-text`},e.kind!==`context`&&z(`span`,{className:`visually-hidden`},un[e.kind]),e.text||z(`br`),!!e.noNewlineAtEnd&&z(`span`,{className:`line-note`},` (no newline at end of file)`)))}(e);return t.length===0?[n]:[n,z(`tr`,{className:`thread-row`},z(`td`,{colSpan:4},...t.map(([,e])=>e)))]},d=er,f=e=>{let t=Math.min(e.lines.length,d);d-=t;let n=z(`tbody`,{},...e.lines.slice(0,t).flatMap(u)),r=z(`table`,{className:`lines`},n);if(t===e.lines.length)return[r];let i=z(`button`,{type:`button`,className:`button more-lines`,onclick:()=>{n.append(...e.lines.slice(t).flatMap(u)),i.remove(),l.size===0&&h.remove()}},`Show ${t>0?`the other `:``}${V(e.lines.length-t,`line`)} of this hunk`);return[r,i]},p=(e,n)=>{let r=z(`input`,{type:`checkbox`,onchange:()=>a(n,r.checked)}),o=e?`Hunk ${n+1} of ${s}`:`Whole file`;return{element:z(`section`,{className:`hunk`,tabIndex:-1,attrs:{"aria-label":o},onclick:e=>{e.target!==r&&i(n)}},z(`header`,{className:`hunk-header`},z(`span`,{className:`hunk-title`},o),!!e?.section&&z(`code`,{className:`hunk-section`},e.section),z(`label`,{className:`check`},r,`Reviewed`)),...e?f(e):[z(`p`,{className:`no-patch`},cn[t.noPatchReason??`unavailable`],!!t.url&&` `,!!t.url&&B(t.url,`Open the file’s changes on GitHub`))]),checkbox:r}},m=t.hunks.length>0?t.hunks.map(p):[p(null,0)],h=z(`section`,{className:`file-threads`,attrs:{"aria-label":`Other comments on this file`}},z(`h3`,{},`Other comments on this file`),...l.values()),g=z(`header`,{className:`file-header`},z(`h2`,{},t.path),z(`p`,{className:`file-meta`},z(`span`,{className:`status status--${t.status}`},G[t.status]),z(`span`,{className:`added`},`+${t.additions}`),z(`span`,{className:`removed`},`−${t.deletions}`),n.length>0&&z(`span`,{},V(n.length,`comment thread`)),!!t.previousPath&&z(`span`,{},`from `,z(`code`,{},t.previousPath))),z(`label`,{className:`check`},c,`File reviewed`));return{element:z(`article`,{className:`file`},g,...m.map(e=>e.element),!!t.patchTruncated&&z(`p`,{className:`notice`},`The diff is cut off here because it is too long. `,!!t.url&&B(t.url,`See the rest on GitHub`)),l.size>0&&h),update(e){let n=r.reviewedCount(t.path);c.checked=n===s,c.indeterminate=n>0&&n<s,m.forEach((n,i)=>{let a=r.isReviewed(t.path,i);n.checkbox.checked=a,n.element.classList.toggle(`is-reviewed`,a),i===e?n.element.setAttribute(`aria-current`,`true`):n.element.removeAttribute(`aria-current`)})},hunkInView(e,t){let n=Math.max(t.top,g.getBoundingClientRect().bottom),r=m.map(e=>{let r=e.element.getBoundingClientRect();return Math.min(r.bottom,t.bottom)-Math.max(r.top,n)}),i=m[e]?.element.offsetHeight??0;if((r[e]??0)>=Math.min(tr,i))return e;let a=Math.max(...r);return a>0?r.indexOf(a):e},focusHunk(e,{scroll:t}={scroll:!0}){let n=m[e]?.element;n?.focus({preventScroll:!0}),n&&t&&(n.style.scrollMarginTop=`${g.offsetHeight+16}px`,n.scrollIntoView({block:`start`}))}}}({file:t,threads:d(e),review:a,onSelect:t=>{t!==f.hunk&&(f={path:e,hunk:t},S())},onToggleHunk:(t,n)=>E({path:e,hunk:t},n),onToggleFile:t=>{a.setFileReviewed(e,t),S(),x(t?`File reviewed ✓`:`File reopened`)}}),_.replaceChildren(p.element)):_.replaceChildren(z(`p`,{className:`no-patch`},`This pull request changes no files.`))},w=e=>{e.path!==f.path&&C(e.path),f=e,j.dataset.pane=`diff`,S(),y.reveal(e.path),p?.focusHunk(e.hunk)},T=()=>{if(!p||_.clientHeight===0)return;let e=p.hunkInView(f.hunk,_.getBoundingClientRect());e!==f.hunk&&(f={...f,hunk:e},S())},E=(e,t)=>{f=e,a.setReviewed(e.path,e.hunk,t),S();let n=t&&a.isFileReviewed(e.path);x(n?`Reviewed ✓ File complete`:t?`Reviewed ✓`:`Reopened`)},D=(e,t,n)=>{let r=e(s,f,t);r?(w(r),x(`${t===1?`Next`:`Previous`} ${n}`)):x(t===1?`This is the last ${n}`:`This is the first ${n}`)},O=e=>{switch(e){case`next-hunk`:return D(dt,1,`hunk`);case`previous-hunk`:return D(dt,-1,`hunk`);case`next-file`:return D(en,1,`file`);case`previous-file`:return D(en,-1,`file`);case`toggle-reviewed`:return _.clientHeight===0?w(f):E(f,!a.isReviewed(f.path,f.hunk));case`first-unreviewed`:{let e=tn(s,a);return e&&w(e),x(e?`First unreviewed hunk`:`Everything is reviewed ✓`)}case`help`:return v.open?v.close():v.showModal()}},k=e=>{let t=function(e){if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.target instanceof Element&&e.target.closest(rr))return null;let t=K.find(([t])=>t===e.key.toLowerCase())?.[1]??null;return e.repeat&&(t===`toggle-reviewed`||t===`help`)?null:t}(e);!t||s.length===0||v.open&&t!==`help`||(e.preventDefault(),O(t))},A=(e,t)=>z(`button`,{type:`button`,className:`button`,onclick:()=>O(t)},e),j=z(`div`,{className:`review`},z(`header`,{className:`review-header`},z(`button`,{type:`button`,className:`home`,onclick:i},`Pull Request Palace`),z(`div`,{className:`review-title`},z(`h1`,{},t.title),z(`span`,{className:`reference`},t.reference)),z(`div`,{className:`progress`},h,g)),z(`aside`,{className:`sidebar`},function(e){let{files:t,url:n,description:r}=e,i=e.totals??{files:t.length,additions:t.reduce((e,t)=>e+t.additions,0),deletions:t.reduce((e,t)=>e+t.deletions,0)},a=z(`button`,{type:`button`,className:`button`,onclick:async()=>{try{await navigator.clipboard.writeText(location.href),a.textContent=`Link copied ✓`}catch{a.textContent=`Copy it from the address bar`}}},`Copy share link`);return z(`details`,{className:`about`,open:!0},z(`summary`,{},`About this pull request`),z(`p`,{className:`about-meta`},...an(e),`${V(i.files,`file`)}, `,z(`span`,{className:`added`},`+${i.additions}`),` `,z(`span`,{className:`removed`},`−${i.deletions}`)),i.files>t.length&&z(`p`,{className:`notice`},`GitHub only delivers the first ${t.length} files. The other ${i.files-t.length} are missing here and don’t count towards your progress.`),!!r&&z(`div`,{className:`description`,tabIndex:0,attrs:{role:`region`,"aria-label":`Description`}},r),!!n&&z(`div`,{className:`about-actions`},a,B(n,`Open on GitHub`)))}(t),n.checks&&function(e,t){let n=[...e].sort((e,t)=>W.indexOf(e.status)-W.indexOf(t.status)||e.name.localeCompare(t.name));return z(`details`,{className:`checks`,open:!!t||e.some(({status:e})=>U[e].tone===`bad`)},z(`summary`,{},z(`span`,{className:`group-label`},`Checks`),z(`span`,{className:`group-count`},function(e){return W.map(t=>({count:e.filter(e=>e.status===t).length,label:U[t].label})).filter(({count:e})=>e>0).map(({count:e,label:t})=>`${e} ${t}`).join(`, `)}(e)||(t?`not loaded`:`none`))),!!t&&z(`p`,{className:`notice`},t),n.length>0&&z(`ul`,{},...n.map(({name:e,url:t,status:n})=>z(`li`,{className:`check-run`},t?B(t,e):z(`span`,{},e),z(`span`,{className:`tone--${U[n].tone}`},U[n].label)))))}(t.checks,t.incomplete?.checks),n.comments&&function(e,t){return e.length===0&&!t?null:z(`details`,{className:`stray-threads`,open:!!t},z(`summary`,{},z(`span`,{className:`group-label`},e.length?`Comments elsewhere`:`Comments`),z(`span`,{className:`group-count`},e.length?V(e.length,`thread`):`not loaded`)),!!t&&z(`p`,{className:`notice`},t),e.length>0&&z(`p`,{},`These are on files that are not part of the changes shown here.`),...e.map(e=>sn(e,{showPath:!0})))}(u,t.incomplete?.threads),y.element),_,z(`div`,{className:`actions`,attrs:{role:`group`,"aria-label":`Review actions`}},z(`button`,{type:`button`,className:`button files-button`,onclick:()=>{j.dataset.pane=`files`,y.reveal(f.path),y.focus(f.path)}},`Files`),A(`Previous`,`previous-hunk`),b,A(`Next`,`next-hunk`),m,z(`button`,{type:`button`,className:`button help-button`,onclick:()=>O(`help`)},`Shortcuts`)),v);return j.dataset.pane=`files`,C(f.path),S(),document.addEventListener(`keydown`,k),{element:j,destroy:()=>document.removeEventListener(`keydown`,k)}}({changeSet:e,capabilities:t,storage:or,onLeave:()=>Y(``)});Z(e.title,n.element),J=n}function Q(e=``,t=null){Z(``,function(e){let{demo:t,tokens:n,failed:r,onOpen:i,onRetry:a,onOpenDemo:o}=e,s=z(`input`,{id:`pr-input`,type:`text`,inputMode:`url`,autocomplete:`off`,autocapitalize:`none`,spellcheck:!1,placeholder:`https://github.com/owner/repo/pull/123`,value:e.input,attrs:{"aria-describedby":`pr-message`}}),c=z(`div`,{id:`pr-message`,className:`message`,attrs:{role:`status`}}),l=()=>{let e=k(s.value);return e.ok?e.reference:(s.setAttribute(`aria-invalid`,`true`),c.className=`message message--error`,c.replaceChildren(e.message),null)},u=z(`form`,{className:`entry`,noValidate:!0,onsubmit:e=>{e.preventDefault();let t=l();t?i(t):s.focus()}},z(`label`,{htmlFor:`pr-input`},`GitHub pull request`),z(`div`,{className:`entry-row`},s,z(`button`,{type:`submit`,className:`button button--primary`},`Step inside`),z(`button`,{type:`button`,className:`button`,onclick:o},`Try the demo`)),c);return r?(c.className=`message message--error`,c.replaceChildren(z(`p`,{},z(`strong`,{},M(r.reference)),` ${r.problem.text}`),z(`div`,{className:`entry-row`},z(`button`,{type:`button`,className:`button`,onclick:a},`Try again`),B(N(r.reference),`Open it on GitHub`)))):e.input&&l(),z(`main`,{className:`landing`},z(`div`,{className:`intro`},z(`h1`,{},`Pull Request Palace`),z(`p`,{className:`tagline`},`Step inside a pull request.`),u,st({tokens:n,open:r?.problem.tokenHelps??!1,onChange:()=>{r&&a()}})),z(`figure`,{className:`room`},function(e){let t=document.createElementNS(nt,`svg`);t.setAttribute(`viewBox`,`-620 -206 1240 412`),t.setAttribute(`class`,`arc`),t.setAttribute(`aria-hidden`,`true`);let n=tt(e.files),r=e.files.length+(n.length-1)*I,i=F*2/r,a=-F;for(let e of n){for(let n of e.files){let e=a+i*.1,r=a+i*.9,o=(t,n,i)=>at([R(e,t),R(r,t),R(r,n),R(e,n)],i);t.append(o(0,1,`arc-spine`));for(let e of ot(n))t.append(o(e.top,e.bottom,e.className));a+=i}a+=i*I}return t}(t),z(`figcaption`,{},`The demo pull request as seen from your chair: ${V(t.files.length,`file`)}, each a spine, with a band for every change.`)),z(`section`,{className:`why`,attrs:{"aria-labelledby":`why-title`}},z(`h2`,{id:`why-title`},`What VR adds`),z(`p`,{},`In a list, every file looks the same and disappears when you scroll. In a room, each file keeps its place. You remember that the migration was on the left, see how much is still open without counting, and keep the rest of the change in view while you read one part of it.`),z(`p`,{},`The room is designed for sitting still: everything is in front of you, and you never have to turn around. The 3D room and headset support are still being built. Today you can review pull requests in 2D, on a computer or a phone.`)),z(`footer`,{className:`landing-footer`},`No account, no tracking, no server. Pull requests come straight from GitHub, and your review progress stays in this browser.`))}({demo:cr,tokens:q,input:e,failed:t,onOpen:e=>Y(`?pr=${encodeURIComponent(N(e))}`),onRetry:()=>{$(),X(`h1`)},onOpenDemo:ur}))}async function ei(e){let t=new AbortController;lr=t,Z(M(e),ut(M(e),()=>Y(``)));try{let n=await sr.load(e,t.signal);if(t.signal.aborted)return;dr(n,sr.capabilities),X(`h1`)}catch(n){if(t.signal.aborted)return;let r=n instanceof c?n:null;r||console.error(n),Q(N(e),{reference:e,problem:lt(r,q.get()!==null)}),X(`#pr-message`)}}function $(){lr?.abort();let e=new URLSearchParams(location.search),t=e.get(`pr`);if(e.has(`demo`))return dr(cr,s.capabilities);if(t===null)return Q();let n=k(t);n.ok?ei(n.reference):Q(t)}window.addEventListener(`popstate`,$),$();