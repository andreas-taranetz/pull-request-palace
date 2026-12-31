import type { ChangeSet } from '../../core/model';
import { parseGitDiff } from '../../core/patch';
import type { ChangeSetProvider } from '../provider';
import patch from './demo.patch?raw';

const createDemoChangeSet = (): ChangeSet => ({
  id: 'demo:lumen-notes#214',
  reference: 'lumen-notes#214',
  title: 'Save notes offline and sync them later',
  description: [
    'Until now, saving a note needed a connection, and an edit made on a train was lost when the tab closed. Edits now go into a local queue first and are sent when the server is reachable.',
    'Start with the queue and the worker in src/sync. The 409 handling in the worker is the part I am least sure about. The database rename comes with a migration, so please check that too.',
  ].join('\n\n'),
  author: { name: 'mira-holt' },
  baseBranch: 'main',
  headBranch: 'offline-sync',
  headSha: '7c1e5b0d9a4f38261be07f5c2d94ea6b138f70c2',
  state: 'open',
  files: parseGitDiff(patch),
  threads: [],
  checks: [],
});

/** A fictional pull request that ships with the app and never touches the network. */
export const demoProvider: ChangeSetProvider = {
  id: 'demo',
  capabilities: { comments: false, checks: false, viewedStateSync: false, suggestions: false },
  load: async () => createDemoChangeSet(),
};
