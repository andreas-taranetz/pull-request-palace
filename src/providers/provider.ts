import type { ChangeSet } from '../core/model';

/** Optional features. The UI hides whatever a provider does not support. */
export interface ProviderCapabilities {
  comments: boolean;
  checks: boolean;
  viewedStateSync: boolean;
  suggestions: boolean;
}

export interface ChangeSetProvider<Reference = void> {
  id: string;
  capabilities: ProviderCapabilities;
  load(reference: Reference): Promise<ChangeSet>;
}
