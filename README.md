# loom

A Claude Code mod for a roster of 64 specialized subagents that work together.

- **Enforced edit claims:** an agent claims each file it writes, per worktree. Other agents cannot edit a claimed file until the claim is released.
- **Tracked file state:** every finished write bumps the file's version and is broadcast with its diff to agents on the same worktree. An edit based on a stale read is blocked until the agent re-reads.
- **Shared discussion:** findings, questions and replies reach every agent in the swarm, across worktrees.

Status: planning.

## License

MIT. See [LICENSE](LICENSE).
