(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))t(e);new MutationObserver(e=>{for(let n of e)if(n.type===`childList`)for(let e of n.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&t(e)}).observe(document,{childList:!0,subtree:!0});function t(e){var t;if(e.ep)return;e.ep=!0;let n=(t={},e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t);fetch(e.href,n).catch(()=>{})}})();var o=/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;function t(e){let t=0x811c9dc5;for(let n=0;n<e.length;n++)t=Math.imul(t^e.charCodeAt(n),16777619);return(t>>>0).toString(16).padStart(8,`0`)}var n={context:` `,addition:`+`,deletion:`-`},r=(e,t)=>e.reduce((e,n)=>e+n.lines.filter(e=>e.kind===t).length,0);function i(e){let i=e.search(/^@@ /m),a=i===-1?e:e.slice(0,i),s=e=>e.exec(a)?.[1],c=s(/^diff --git a\/.+ b\/(.+)$/m);if(!c)throw Error(`Malformed diff: missing file header`);let l=s(/^(?:rename|copy) from (.+)$/m),u=`modified`;/^new file mode/m.test(a)?u=`added`:/^deleted file mode/m.test(a)?u=`removed`:/^rename from/m.test(a)?u=`renamed`:/^copy from/m.test(a)&&(u=`copied`);let d=i===-1?[]:function(e){let r=[],i,a=0,s=0,c=0,l=0;for(let t of e.split(`
`)){if(i&&t.startsWith(`\\`)){let e=i.lines.at(-1);e&&(e.noNewlineAtEnd=!0);continue}if(i&&(a<c||s<l)){let e={kind:t[0]===`+`?`addition`:t[0]===`-`?`deletion`:`context`,text:t.slice(1).replace(/\r$/,``),oldNumber:t[0]===`+`?null:a++,newNumber:t[0]===`-`?null:s++};i.lines.push(e);continue}let e=o.exec(t.replace(/\r$/,``));e&&(i={fingerprint:``,oldStart:Number(e[1]),oldLines:Number(e[2]??1),newStart:Number(e[3]),newLines:Number(e[4]??1),section:e[5]??``,lines:[]},a=i.oldStart,s=i.newStart,c=a+i.oldLines,l=s+i.newLines,r.push(i))}return function(e){let r=new Map;for(let i of e){let e=i.lines.map(e=>n[e.kind]+e.text).join(`
`),a=`${t(e)}-${e.length.toString(36)}`,o=r.get(a)??0;r.set(a,o+1),i.fingerprint=o===0?a:`${a}-${o}`}}(r),r}(e.slice(i)),f={path:c,status:u,additions:r(d,`addition`),deletions:r(d,`deletion`),hunks:d};l&&(f.previousPath=l);let p=s(/^index [\da-f]+\.\.([\da-f]+)/m);return p&&(f.contentId=p),d.length===0&&(f.noPatchReason=/^Binary files /m.test(a)?`binary`:u===`renamed`?`rename-only`:`unavailable`),f}var a=`diff --git a/src/sync/queue.ts b/src/sync/queue.ts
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
`,e={load:async()=>({id:`demo:lumen-notes#214`,reference:`lumen-notes#214`,title:`Save notes offline and sync them later`,description:`Until now, saving a note needed a connection, and an edit made on a train was lost when the tab closed. Edits now go into a local queue first and are sent when the server is reachable.

Start with the queue and the worker in src/sync. The 409 handling in the worker is the part I am least sure about. The database rename comes with a migration, so please check that too.`,author:{name:`mira-holt`},baseBranch:`main`,headBranch:`offline-sync`,headSha:`7c1e5b0d9a4f38261be07f5c2d94ea6b138f70c2`,state:`open`,files:a.split(/^(?=diff --git )/m).filter(e=>e.startsWith(`diff --git `)).map(i),threads:[],checks:[]})},s=/^[a-z\d][a-z\d_-]{0,99}$/i,c=/^(?!\.{1,2}$)[\w.-]{1,100}$/,l=/^([^/\s#]+)\/([^/\s#]+)#(\d+)$/,u=`https://github.com/owner/repo/pull/123`,d=e=>({ok:!1,message:e});function f(e,t,n){if(!s.test(e)||!c.test(t))return d(`That owner or repository name isn’t valid on GitHub. Check the link for typos.`);let r=Number(n);return!/^\d+$/.test(n)||!Number.isSafeInteger(r)||r<1?d(`The pull request number is missing or invalid. Try a link like ${u}.`):{ok:!0,reference:{owner:e,repo:t,number:r}}}function p(e,t){let n=e.trim();if(!n)return d(`Paste a pull request link first, for example ${u}.`);let r=l.exec(n);if(r)return f(r[1],r[2],r[3]);if(n.startsWith(`?`))return m(new URLSearchParams(n),t);let i=function(e){let t=/^(www\.)?github\.com\//i.test(e)?`https://${e}`:e;try{let e=new URL(t);return e.protocol===`https:`||e.protocol===`http:`?e:null}catch{return null}}(n);if(!i)return d(`That doesn’t look like a pull request. Try ${u} or owner/repo#123.`);if(!/^(www\.)?github\.com$/i.test(i.hostname))return i.searchParams.has(`pr`)?m(i.searchParams,t):d(`Only pull requests on github.com are supported right now.`);let[a,o,s,c]=i.pathname.split(`/`).filter(Boolean);return!a||!o||s!==`pull`?d(`That GitHub link isn’t a pull request. It should look like ${u}.`):f(a,o,c??``)}function m(e,t){let n=e.get(`pr`);return!t||!n?d(`That share link doesn’t contain a pull request. Ask for a new link.`):p(n,!1)}var h=({owner:e,repo:t,number:n})=>`${e}/${t}#${n}`,g=({owner:e,repo:t,number:n})=>`https://github.com/${e}/${t}/pull/${n}`,_=new Set([`package-lock.json`,`npm-shrinkwrap.json`,`pnpm-lock.yaml`,`yarn.lock`,`bun.lock`,`bun.lockb`,`composer.lock`,`cargo.lock`,`gemfile.lock`,`poetry.lock`,`uv.lock`,`go.sum`]),v=/(^|\/)(dist|vendor|generated|__generated__|__snapshots__)\/|\.(generated|gen|min)\.[^/]+$|\.snap$/i,y=/(^|\/)(tests?|__tests__|specs?|e2e|cypress)\/|\.(test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i,b=/(^|\/)docs?\/|\.(md|mdx|rst|adoc)$|(^|\/)(license|changelog|authors)(\.[^/]+)?$/i,x=/(^|\/)(package\.json|tsconfig[^/]*\.json|dockerfile[^/]*|makefile|go\.mod|cargo\.toml|pyproject\.toml|[^/]+\.config\.[^/]+)$/i,S=/^\.[^/]+(\/|$)|^[^/]+\.(ya?ml|toml|ini|json)$/i,C=new Set([`src`,`lib`,`app`]),w=new Set([`packages`,`apps`,`crates`,`services`]);function T(e){let t=e.slice(e.lastIndexOf(`/`)+1).toLowerCase();return _.has(t)||v.test(e)?`generated`:y.test(e)?`tests`:x.test(e)||S.test(e)?`config`:b.test(e)?`docs`:`source`}function E(e){let[t,n]=e.split(`/`).slice(0,-1);return t?n&&w.has(t)?`${t}/${n}`:n&&C.has(t)?n:t:`root`}var D={tests:`Tests`,docs:`Documentation`,config:`Configuration & CI`,generated:`Generated & lockfiles`},O=[`source`,`tests`,`docs`,`config`,`generated`];function k(e){let t=new Map;for(let n of e){let e=T(n.path),r=e===`source`?E(n.path):``,i=e===`source`?`source:${r}`:e,a=t.get(i);a||(a={id:i,kind:e,label:e===`source`?r:D[e],collapsedByDefault:e===`generated`,files:[]},t.set(i,a)),a.files.push(n)}let n=(e,t)=>e<t?-1:+(e>t);for(let e of t.values())e.files.sort((e,t)=>n(e.path,t.path));return[...t.values()].sort((e,t)=>O.indexOf(e.kind)-O.indexOf(t.kind)||n(e.label,t.label))}var A=`http://www.w3.org/2000/svg`,j=70*Math.PI/180;function ee(e,t){let n=document.createElementNS(A,`polygon`);return n.setAttribute(`points`,e.map(([e,t])=>`${e.toFixed(1)},${t.toFixed(1)}`).join(` `)),n.setAttribute(`class`,t),n}function M(e,t){let n=Math.cos(e)+.45;return[Math.sin(e)/n*520,(t-.5)*.62/n*520]}function N(e){let t=Math.max(...e.hunks.map(e=>e.oldStart+e.lines.length),40);return e.hunks.map(e=>{let n=Math.min(e.oldStart/t,.97),r=e.lines.some(e=>e.kind===`addition`),i=e.lines.some(e=>e.kind===`deletion`);return{top:n,bottom:Math.min(1,n+Math.max(.03,e.lines.length/t)),className:r&&i?`arc-changed`:r?`arc-added`:`arc-removed`}})}function P(e,t={},...n){let{attrs:r,...i}=t,a=Object.assign(document.createElement(e),i);for(let[e,t]of Object.entries(r??{}))a.setAttribute(e,t);return a.append(...n.filter(e=>!!e||e===``)),a}var F=(e,t)=>`${e} ${t}${e===1?``:`s`}`;function I({demo:e,sharedReference:t,onOpenDemo:n}){let r=P(`input`,{id:`pr-input`,type:`text`,inputMode:`url`,autocomplete:`off`,autocapitalize:`none`,spellcheck:!1,placeholder:`https://github.com/owner/repo/pull/123`,attrs:{"aria-describedby":`pr-message`}}),i=P(`div`,{id:`pr-message`,className:`message`,attrs:{role:`status`}}),a=()=>{let e=function(e){return p(e,!0)}(r.value);e.ok?(r.removeAttribute(`aria-invalid`),i.className=`message message--info`,i.replaceChildren(P(`strong`,{},h(e.reference)),` is a valid link, but loading pull requests from GitHub isn’t built yet. `,P(`a`,{href:g(e.reference),rel:`noreferrer`},`Open it on GitHub`),` or try the demo.`)):(r.setAttribute(`aria-invalid`,`true`),i.className=`message message--error`,i.replaceChildren(e.message))},o=P(`form`,{className:`entry`,noValidate:!0,onsubmit:e=>{e.preventDefault(),a(),r.hasAttribute(`aria-invalid`)&&r.focus()}},P(`label`,{htmlFor:`pr-input`},`GitHub pull request`),P(`div`,{className:`entry-row`},r,P(`button`,{type:`submit`,className:`button button--primary`},`Step inside`),P(`button`,{type:`button`,className:`button`,onclick:n},`Try the demo`)),i);return t!==null&&(r.value=t,a()),P(`main`,{className:`landing`},P(`div`,{className:`intro`},P(`h1`,{},`Pull Request Palace`),P(`p`,{className:`tagline`},`Step inside a pull request.`),o),P(`figure`,{className:`room`},function(e){let t=document.createElementNS(A,`svg`);t.setAttribute(`viewBox`,`-620 -206 1240 412`),t.setAttribute(`class`,`arc`),t.setAttribute(`aria-hidden`,`true`);let n=k(e.files),r=e.files.length+(n.length-1)*.9,i=j*2/r,a=-j;for(let e of n){for(let n of e.files){let e=a+i*.1,r=a+i*.9,o=(t,n,i)=>ee([M(e,t),M(r,t),M(r,n),M(e,n)],i);t.append(o(0,1,`arc-spine`));for(let e of N(n))t.append(o(e.top,e.bottom,e.className));a+=i}a+=i*.9}return t}(e),P(`figcaption`,{},`The demo pull request as seen from your chair: ${F(e.files.length,`file`)}, each a spine, with a band for every change.`)),P(`section`,{className:`why`,attrs:{"aria-labelledby":`why-title`}},P(`h2`,{id:`why-title`},`What VR adds`),P(`p`,{},`In a list, every file looks the same and disappears when you scroll. In a room, each file keeps its place. You remember that the migration was on the left, see how much is still open without counting, and keep the rest of the change in view while you read one part of it.`),P(`p`,{},`The room is designed for sitting still: everything is in front of you, and you never have to turn around. The 3D room and headset support are still being built. Today you can review the demo in 2D, on a computer or a phone.`)),P(`footer`,{className:`landing-footer`},`No account, no tracking, no server. Your review progress stays in this browser.`))}var L=e=>e.flatMap(({path:e,hunks:t})=>Array.from({length:Math.max(1,t.length)},(t,n)=>({path:e,hunk:n})));function R(e,t,n){let r=L(e);return r[r.findIndex(e=>e.path===t.path&&e.hunk===t.hunk)+n]??null}function z(e,t,n){let r=e[e.findIndex(({path:e})=>e===t.path)+n];return r?{path:r.path,hunk:0}:null}function B(e,t){return L(e).find(({path:e,hunk:n})=>!t.isReviewed(e,n))??null}function V(e,t){return e.hunks.length>0?e.hunks.map(e=>e.fingerprint):[`file:${e.status}:${e.previousPath??``}:${e.contentId??t}`]}var H=class{#e;#t;#n=new Map;#r=new Map;#i=null;constructor(e,t=null){this.#e=e,this.#t=t;for(let t of e.files)this.#n.set(t.path,V(t,e.headSha)),this.#r.set(t.path,new Set);this.#o()}unitCount(e){return this.#n.get(e)?.length??0}reviewedCount(e){return this.#r.get(e)?.size??0}isReviewed(e,t){let n=this.#n.get(e)?.[t];return n!==void 0&&this.#r.get(e).has(n)}isFileReviewed(e){return this.unitCount(e)>0&&this.reviewedCount(e)===this.unitCount(e)}setReviewed(e,t,n){let r=this.#n.get(e)?.[t];r!==void 0&&(this.#o(),n?this.#r.get(e).add(r):this.#r.get(e).delete(r),this.#s())}setFileReviewed(e,t){let n=this.#n.get(e);n&&(this.#o(),this.#r.set(e,new Set(t?n:[])),this.#s())}progress(){let e=[...this.#n.keys()],t=t=>e.reduce((e,n)=>e+t(n),0);return{reviewedHunks:t(e=>this.reviewedCount(e)),totalHunks:t(e=>this.unitCount(e)),reviewedFiles:e.filter(e=>this.isFileReviewed(e)).length,totalFiles:e.length}}get#a(){return`pr-palace:review:v1:${this.#e.id}`}#o(){try{let e=this.#t?.getItem(this.#a)??null;if(e===null||e===this.#i)return;this.#i=e;let t=JSON.parse(e)?.reviewed;for(let[e,n]of this.#n){let r=t?.[e],i=Array.isArray(r)?r:[];this.#r.set(e,new Set(n.filter(e=>i.includes(e))))}}catch{}}#s(){let e={};for(let[t,n]of this.#r)n.size>0&&(e[t]=[...n]);try{let t={headSha:this.#e.headSha,reviewed:e},n=JSON.stringify(t);this.#t?.setItem(this.#a,n),this.#i=n}catch{}}},U={added:`Added`,modified:`Modified`,removed:`Deleted`,renamed:`Renamed`,copied:`Copied`,changed:`Changed`},W={binary:`This is a binary file, so there is no text to compare.`,"rename-only":`The file was moved without changing its content.`,unavailable:`No diff is available for this file.`},G={context:` `,addition:`+`,deletion:`-`},K={context:``,addition:`Added: `,deletion:`Deleted: `};function q(e){let t=e=>P(`td`,{className:`line-number`,attrs:{"data-number":e?.toString()??``}});return P(`tr`,{className:`line line--${e.kind}`},t(e.oldNumber),t(e.newNumber),P(`td`,{className:`line-sign`,attrs:{"data-sign":G[e.kind]}}),P(`td`,{className:`line-text`},e.kind!==`context`&&P(`span`,{className:`visually-hidden`},K[e.kind]),e.text||P(`br`),!!e.noNewlineAtEnd&&P(`span`,{className:`line-note`},` (no newline at end of file)`)))}var te={added:`A`,modified:`M`,removed:`D`,renamed:`R`,copied:`C`,changed:`M`},J=[[`j`,`next-hunk`,`Next hunk`],[`k`,`previous-hunk`,`Previous hunk`],[`n`,`next-file`,`Next file`],[`p`,`previous-file`,`Previous file`],[`x`,`toggle-reviewed`,`Mark the current hunk reviewed or unreviewed`],[`u`,`first-unreviewed`,`Go to the first unreviewed hunk`],[`?`,`help`,`Show or close this list`]];function ne({changeSet:e,storage:t,onLeave:n}){let r=new H(e,t),i=k(e.files),a=i.flatMap(e=>e.files),o={path:a[0]?.path??``,hunk:0},s=null,c=P(`p`,{className:`announcement`,attrs:{role:`status`}}),l=P(`progress`,{attrs:{"aria-label":`Hunks reviewed`}}),u=P(`span`,{className:`progress-text`}),d=P(`main`,{className:`stage`,onscroll:()=>y()}),f=function(){let e=P(`dialog`,{className:`help`,attrs:{"aria-labelledby":`help-title`},onclick:t=>{t.target===e&&e.close()}},P(`div`,{className:`help-content`},P(`h2`,{id:`help-title`},`Keyboard shortcuts`),P(`dl`,{},...J.map(([e,,t])=>P(`div`,{},P(`dt`,{},P(`kbd`,{},e)),P(`dd`,{},t)))),P(`button`,{type:`button`,className:`button`,onclick:()=>e.close()},`Close`)));return e}(),p=function(e,t,n){let r=new Map,i=e.map(e=>{let t=P(`span`,{className:`group-count`}),i=P(`ul`,{},...e.files.map(e=>{let t=e.path.lastIndexOf(`/`)+1,i=P(`span`,{className:`entry-count`}),a=P(`button`,{type:`button`,className:`file-entry`,title:e.path,onclick:()=>n(e.path)},P(`span`,{className:`status-letter status--${e.status}`,title:U[e.status]},P(`span`,{attrs:{"aria-hidden":`true`}},te[e.status]),P(`span`,{className:`visually-hidden`},`${U[e.status]} `)),P(`span`,{className:`entry-path`},P(`span`,{className:`entry-name`},e.path.slice(t)),t>0&&P(`span`,{className:`entry-directory`},e.path.slice(0,t))),i);return r.set(e.path,{button:a,count:i}),P(`li`,{},a)}));return{group:e,details:P(`details`,{className:`group`,open:!e.collapsedByDefault},P(`summary`,{},P(`span`,{className:`group-label`},e.label),t),i),count:t}});return{element:P(`nav`,{className:`file-list`,attrs:{"aria-label":`Changed files`}},...i.map(({details:e})=>e)),update(e){for(let[n,{button:i,count:a}]of r){let r=t.unitCount(n),o=t.reviewedCount(n),s=o===r;i.classList.toggle(`is-reviewed`,s),a.replaceChildren(P(`span`,{attrs:{"aria-hidden":`true`}},s?`✓`:`${o}/${r}`),P(`span`,{className:`visually-hidden`},s?` reviewed`:` ${o} of ${r} hunks reviewed`)),n===e?i.setAttribute(`aria-current`,`true`):i.removeAttribute(`aria-current`)}for(let{group:e,count:n}of i){let r=e.files.filter(e=>t.isFileReviewed(e.path)).length;n.textContent=`${r}/${e.files.length}`,n.setAttribute(`aria-label`,`${r} of ${e.files.length} files reviewed`)}},reveal(e){let t=r.get(e)?.button,n=t?.closest(`details`);n&&(n.open=!0),t?.scrollIntoView({block:`nearest`})},focus(e){r.get(e)?.button.focus()}}}(i,r,e=>{if(e!==o.path)return v({path:e,hunk:0});D.dataset.pane=`diff`,s?.focusHunk(o.hunk,{scroll:!1})}),m=P(`button`,{type:`button`,className:`button button--primary`,onclick:()=>S(`toggle-reviewed`)}),h=e=>{c.textContent=e},g=()=>{p.update(o.path),s?.update(o.hunk);let e=r.progress();l.max=Math.max(1,e.totalHunks),l.value=e.reviewedHunks,u.textContent=`${e.reviewedHunks} of ${F(e.totalHunks,`hunk`)}, ${e.reviewedFiles} of ${F(e.totalFiles,`file`)} reviewed`,m.textContent=r.isReviewed(o.path,o.hunk)?`Reviewed ✓`:`Mark reviewed`},_=e=>{let t=a.find(t=>t.path===e);t?(s=function(e){let{file:t,review:n,onSelect:r,onToggleHunk:i,onToggleFile:a}=e,o=n.unitCount(t.path),s=P(`input`,{type:`checkbox`,onchange:()=>a(s.checked)}),c=(e,n)=>{let a=P(`input`,{type:`checkbox`,onchange:()=>i(n,a.checked)}),s=e?`Hunk ${n+1} of ${o}`:`Whole file`;return{element:P(`section`,{className:`hunk`,tabIndex:-1,attrs:{"aria-label":s},onclick:e=>{e.target!==a&&r(n)}},P(`header`,{className:`hunk-header`},P(`span`,{className:`hunk-title`},s),!!e?.section&&P(`code`,{className:`hunk-section`},e.section),P(`label`,{className:`check`},a,`Reviewed`)),e?P(`table`,{className:`lines`},P(`tbody`,{},...e.lines.map(q))):P(`p`,{className:`no-patch`},W[t.noPatchReason??`unavailable`])),checkbox:a}},l=t.hunks.length>0?t.hunks.map(c):[c(null,0)],u=P(`header`,{className:`file-header`},P(`h2`,{},t.path),P(`p`,{className:`file-meta`},P(`span`,{className:`status status--${t.status}`},U[t.status]),P(`span`,{className:`added`},`+${t.additions}`),P(`span`,{className:`removed`},`−${t.deletions}`),!!t.previousPath&&P(`span`,{},`from `,P(`code`,{},t.previousPath))),P(`label`,{className:`check`},s,`File reviewed`));return{element:P(`article`,{className:`file`},u,...l.map(e=>e.element)),update(e){let r=n.reviewedCount(t.path);s.checked=r===o,s.indeterminate=r>0&&r<o,l.forEach((r,i)=>{let a=n.isReviewed(t.path,i);r.checkbox.checked=a,r.element.classList.toggle(`is-reviewed`,a),i===e?r.element.setAttribute(`aria-current`,`true`):r.element.removeAttribute(`aria-current`)})},hunkInView(e,t){let n=Math.max(t.top,u.getBoundingClientRect().bottom),r=l.map(e=>{let r=e.element.getBoundingClientRect();return Math.min(r.bottom,t.bottom)-Math.max(r.top,n)}),i=l[e]?.element.offsetHeight??0;if((r[e]??0)>=Math.min(48,i))return e;let a=Math.max(...r);return a>0?r.indexOf(a):e},focusHunk(e,{scroll:t}={scroll:!0}){let n=l[e]?.element;n?.focus({preventScroll:!0}),n&&t&&(n.style.scrollMarginTop=`${u.offsetHeight+16}px`,n.scrollIntoView({block:`start`}))}}}({file:t,review:r,onSelect:t=>{t!==o.hunk&&(o={path:e,hunk:t},g())},onToggleHunk:(t,n)=>b({path:e,hunk:t},n),onToggleFile:t=>{r.setFileReviewed(e,t),g(),h(t?`File reviewed ✓`:`File reopened`)}}),d.replaceChildren(s.element)):d.replaceChildren(P(`p`,{className:`no-patch`},`This pull request changes no files.`))},v=e=>{e.path!==o.path&&_(e.path),o=e,D.dataset.pane=`diff`,g(),p.reveal(e.path),s?.focusHunk(e.hunk)},y=()=>{if(!s||d.clientHeight===0)return;let e=s.hunkInView(o.hunk,d.getBoundingClientRect());e!==o.hunk&&(o={...o,hunk:e},g())},b=(e,t)=>{o=e,r.setReviewed(e.path,e.hunk,t),g();let n=t&&r.isFileReviewed(e.path);h(n?`Reviewed ✓ File complete`:t?`Reviewed ✓`:`Reopened`)},x=(e,t,n)=>{let r=e(a,o,t);r?(v(r),h(`${t===1?`Next`:`Previous`} ${n}`)):h(t===1?`This is the last ${n}`:`This is the first ${n}`)},S=e=>{switch(e){case`next-hunk`:return x(R,1,`hunk`);case`previous-hunk`:return x(R,-1,`hunk`);case`next-file`:return x(z,1,`file`);case`previous-file`:return x(z,-1,`file`);case`toggle-reviewed`:return d.clientHeight===0?v(o):b(o,!r.isReviewed(o.path,o.hunk));case`first-unreviewed`:{let e=B(a,r);return e&&v(e),h(e?`First unreviewed hunk`:`Everything is reviewed ✓`)}case`help`:return f.open?f.close():f.showModal()}},C=e=>{let t=function(e){if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.target instanceof Element&&e.target.closest(`input:not([type="checkbox"]), textarea, select, [contenteditable]`))return null;let t=J.find(([t])=>t===e.key.toLowerCase())?.[1]??null;return e.repeat&&(t===`toggle-reviewed`||t===`help`)?null:t}(e);!t||a.length===0||f.open&&t!==`help`||(e.preventDefault(),S(t))},w=(e,t)=>P(`button`,{type:`button`,className:`button`,onclick:()=>S(t)},e),T=a.reduce((e,t)=>e+t.additions,0),E=a.reduce((e,t)=>e+t.deletions,0),D=P(`div`,{className:`review`},P(`header`,{className:`review-header`},P(`button`,{type:`button`,className:`home`,onclick:n},`Pull Request Palace`),P(`div`,{className:`review-title`},P(`h1`,{},e.title),P(`span`,{className:`reference`},e.reference)),P(`div`,{className:`progress`},l,u)),P(`aside`,{className:`sidebar`},P(`details`,{className:`about`,open:!0},P(`summary`,{},`About this pull request`),P(`p`,{className:`about-meta`},`${e.author.name} wants to merge `,P(`code`,{},e.headBranch),` into `,P(`code`,{},e.baseBranch),`. ${F(a.length,`file`)}, `,P(`span`,{className:`added`},`+${T}`),` `,P(`span`,{className:`removed`},`−${E}`)),...e.description.split(`

`).map(e=>P(`p`,{},e))),p.element),d,P(`div`,{className:`actions`,attrs:{role:`group`,"aria-label":`Review actions`}},P(`button`,{type:`button`,className:`button files-button`,onclick:()=>{D.dataset.pane=`files`,p.reveal(o.path),p.focus(o.path)}},`Files`),w(`Previous`,`previous-hunk`),m,w(`Next`,`next-hunk`),c,P(`button`,{type:`button`,className:`button help-button`,onclick:()=>S(`help`)},`Shortcuts`)),f);return D.dataset.pane=`files`,_(o.path),g(),document.addEventListener(`keydown`,C),{element:D,destroy:()=>document.removeEventListener(`keydown`,C)}}var Y=document.querySelector(`#app`),X=await e.load(),Z=null;function Q(e){history.pushState(null,``,`${location.pathname}${e}`),$();let t=Y.querySelector(`h1`);t?.setAttribute(`tabindex`,`-1`),t?.focus()}function $(){let e=new URLSearchParams(location.search);Z?.destroy(),Z=null,e.has(`demo`)?(Z=ne({changeSet:X,storage:function(){try{return window.localStorage}catch{return null}}(),onLeave:()=>Q(``)}),document.title=`${X.title} · Pull Request Palace`,Y.replaceChildren(Z.element)):(document.title=`Pull Request Palace`,Y.replaceChildren(I({demo:X,sharedReference:e.get(`pr`),onOpenDemo:()=>Q(`?demo`)}))),window.scrollTo(0,0)}window.addEventListener(`popstate`,$),$();