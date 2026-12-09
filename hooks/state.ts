import { Gate } from './gate'

// One module instance serves the main conversation and every subagent, so this is the swarm's table.
// Metrics and errors for the pane live on gate.tel (gate.tel.metrics, gate.tel.errors, gate.tel.errors.unseen).
export const gate = new Gate({ read: async () => null, now: () => Date.now(), exists: async () => false })
