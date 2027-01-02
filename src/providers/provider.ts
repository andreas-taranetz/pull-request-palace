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
  load(reference: Reference, signal?: AbortSignal): Promise<ChangeSet>;
}

export type LoadErrorKind =
  'not-found' | 'rate-limit' | 'network' | 'bad-token' | 'forbidden' | 'server';

/** Carries no response text or request details, so it can never leak a token. */
export class LoadError extends Error {
  readonly kind: LoadErrorKind;
  /** When a rate limit ends, if the host says so. */
  readonly resetAt: Date | null;

  constructor(kind: LoadErrorKind, resetAt: Date | null = null) {
    super(`Loading failed: ${kind}`);
    this.name = 'LoadError';
    this.kind = kind;
    this.resetAt = resetAt;
  }
}
