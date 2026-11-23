import { VybeApp } from "@/components/vybe/VybeApp";
import { MissionControlGate } from "@/components/mission-control/Gate";

export default function Home() {
  return (
    <>
      <VybeApp />
      {/* Mission Control: the project meta layer (status, blockers, release
          gates) mounted read-only at the SPA root beside the product shell.
          [R23-A8] gated behind ?ops=1 so the public landing stays a marketing
          surface (the pill's blocker sheet and delivery % are internal ops). */}
      <MissionControlGate />
    </>
  );
}
