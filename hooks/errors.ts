export type ErrorKind =
  | 'turn-error'
  | 'turn-aborted'
  | 'turn-refusal'
  | 'agent-failed'
  | 'agent-stopped'
  | 'tool-error'
  | 'api:rate-limit'
  | 'api:overload'
  | 'api:server'
  | 'api:auth'
  | 'api:billing'
  | 'api:invalid-request'
  | 'api:unknown'
  | 'compaction'
  | 'loom-fault'
  | 'log-failure'

export type ErrorRec = { at: number; kind: ErrorKind; agentId?: string; role?: string; instance?: string; worktree?: string; message: string }

const API: Record<string, ErrorKind> = {
  rate_limit: 'api:rate-limit',
  overloaded: 'api:overload',
  server_error: 'api:server',
  authentication_failed: 'api:auth',
  oauth_org_not_allowed: 'api:auth',
  account_on_hold: 'api:auth',
  verification_required: 'api:auth',
  cloud_credential_error: 'api:auth',
  billing_error: 'api:billing',
  invalid_request: 'api:invalid-request',
  model_not_found: 'api:invalid-request',
  max_output_tokens: 'api:invalid-request',
}
export const apiKind = (error: unknown): ErrorKind => API[String(error)] ?? 'api:unknown'

const CAP = 500

// State the Errors tab reads: newest first, counts by kind, and how many the person has not looked at.
export class ErrorLog {
  private list: ErrorRec[] = []
  readonly counts: Partial<Record<ErrorKind, number>> = {}
  unseen = 0
  total = 0

  add(r: ErrorRec): void {
    this.list.unshift(r)
    if (this.list.length > CAP) this.list.length = CAP
    this.counts[r.kind] = (this.counts[r.kind] ?? 0) + 1
    this.total++
    this.unseen++
  }

  recent(): readonly ErrorRec[] {
    return this.list
  }

  markSeen(): void {
    this.unseen = 0
  }
}
