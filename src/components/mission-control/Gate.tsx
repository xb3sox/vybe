"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

// [R36/QA4-1] lazy like the dashboards (VybeApp.tsx pattern): a static import
// ships the ops panel (and its mission-control client) inside the public chunk
// for every visitor, while the gate only ever mounts it behind ?ops=1.
const MissionControl = dynamic(
  () => import("./MissionControl").then((m) => ({ default: m.MissionControl })),
  { ssr: false }
);

// [R23-A8] the internal ops pill (delivery %, blockers) no longer renders for
// the public: it mounts only when the URL carries ?ops=1 (owner/evaluator
// entry point). The tool itself is unchanged and fully available behind the
// flag; the marketing surface stays clean, and the public landing no longer
// triggers /api/mission-control (which currently 500s on a corrupt state file).
export function MissionControlGate() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    setEnabled(new URLSearchParams(window.location.search).has("ops"));
  }, []);
  return enabled ? <MissionControl /> : null;
}
