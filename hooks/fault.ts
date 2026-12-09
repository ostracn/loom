import { gate } from './state'

// One place a hook fault is recorded: bus -> error log + session log + debug line. Never throws.
export function fault(where: string, err: unknown): void {
  try {
    gate.bus.emit({ type: 'error', where, message: err instanceof Error ? err.message : String((err as any)?.message ?? err) })
  } catch {}
}
