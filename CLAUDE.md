# Claude Code — entry point

All operating instructions live in `AGENTS.md` (read it first: boundaries, doc routing,
gates, environment facts). The engineering constitution — rules, mandatory workflow,
precedence, Definition of Done — is `docs/CONSTITUTION.md`.

Static gate: `bun run verify` (tsc + eslint + convention gate) · E2E: `bun run test`.
