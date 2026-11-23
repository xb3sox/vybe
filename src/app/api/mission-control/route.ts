import path from "node:path";
import { ok, handleError } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";
import { computeState, getHead, readState } from "@/lib/mission-control/state";

// ---------- GET /api/mission-control — read-only project-state projection ----
// Serves the git-persisted project-state/state.json (repo meta only: statuses,
// evidence refs, blockers, gates — no secrets, no PII) plus the computed
// dimensions / blockers / next action / readiness. No writes over HTTP: the
// state is mutated exclusively through scripts/mc.ts. Force-dynamic so every
// panel open reflects the current file and HEAD (freshness is commit-based).
//
// [R25] ADMIN-gated: although the payload carries no secrets or PII, it does
// disclose internal delivery state (blockers, gate statuses, git HEAD) that
// has no business being world-readable. The public landing's ops pill
// (?ops=1) is viewed by operators signed in as admin; MissionControl's
// PanelError renders the 401/403 message with retry for anyone else.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireRole("ADMIN");
    const file = path.join(process.cwd(), "project-state", "state.json");
    const state = readState(file);
    const computed = computeState(state, getHead(), Date.now());
    return ok({ state, computed }, 200);
  } catch (e) {
    return handleError(e);
  }
}
