import { Gate } from './gate'

// One module instance serves the main conversation and every subagent, so this is the swarm's table.
export const gate = new Gate({ read: async () => null, now: () => Date.now() })
