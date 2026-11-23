// VYBE node-only instrumentation runtime.
//
// [R5-E-4] All Node-API usage (node:net, node:child_process, process signal
// handlers) lives here instead of instrumentation.ts. Next statically compiles
// instrumentation.ts into BOTH the Node and Edge bundles (an edge bundle exists
// because proxy.ts is present), and every Node API reachable from that
// entry — even behind the NEXT_RUNTIME guard — produced seven "not supported in
// the Edge Runtime" build warnings per boot. Dynamic imports of first-party
// modules (./instrumentation-node, @/lib/jobs) become separate chunks that the
// edge entry never executes (the NEXT_RUNTIME guard below returns first), and
// unlike node: builtins they emit no warnings.
//
// [R5-E-6] also registers process-level rejection hooks: background async work
// (jobs tick, chat watchdog) must never die silently.

let jobsInterval: ReturnType<typeof setInterval> | null = null;
let chatRespawnLogAt = 0;
let shuttingDown = false;

// [A3-14] grace window for in-flight requests to finish after a stop signal,
// mirroring the chat-service close-then-force-exit pattern (mini-services/
// chat-service/index.ts shutdown()). The supervisor restarts the process
// either way; the window only prevents dropped in-flight responses.
const SHUTDOWN_DRAIN_MS = 3_000;

/**
 * [A3-14] Next does not expose its http.Server handle to instrumentation, so
 * the drain path locates it via Node's active-handle inspection when that is
 * available (it is on the runtimes this file executes under) and falls back to
 * a timed drain when it is not. Failures here must never block exit.
 */
async function findHttpServer(): Promise<import("node:http").Server | null> {
  try {
    const http = await import("node:http");
    const handles =
      (process as unknown as { _getActiveHandles?: () => unknown[] })
        ._getActiveHandles?.() ?? [];
    for (const h of handles) {
      if (h instanceof http.Server && (h as import("node:http").Server).listening) {
        return h as import("node:http").Server;
      }
    }
  } catch {
    // handle inspection unavailable — timed drain still runs below
  }
  return null;
}

export async function registerNodeRuntime(): Promise<void> {
  const { runJobs } = await import("@/lib/jobs");
  // Round-4 audit [B-F8]: the chat-service "keep alive" used to be a one-shot
  // boot probe — if the child died mid-session nothing restarted it until the
  // Next server itself restarted. The 60s jobs tick now re-probes the port and
  // respawns when needed (ensureChatService no-ops while the port is open).
  const watchdogChat =
    process.env.NODE_ENV !== "production" ||
    process.env.CHAT_SERVICE_AUTOSPAWN === "1";
  // Kick immediately, then every 60s
  setTimeout(() => {
    runJobs().catch((e) => console.error("[jobs] boot run failed:", e));
    jobsInterval = setInterval(() => {
      runJobs().catch((e) => console.error("[jobs] interval failed:", e));
      if (watchdogChat)
        ensureChatService().catch((e) =>
          console.error("[vybe] chat watchdog failed:", e)
        );
    }, 60_000);
  }, 5000);

  // [A3-14] release the interval, then drain instead of exiting instantly:
  // stop accepting new connections, let in-flight requests finish (grace
  // window), then exit 0 — mirroring the chat-service shutdown pattern.
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (jobsInterval) {
      clearInterval(jobsInterval);
      jobsInterval = null;
    }
    console.log(`[vybe] ${signal} received: draining in-flight requests`);
    // hard deadline no matter which drain path is taken below
    const hardExit = setTimeout(
      () => process.exit(0),
      SHUTDOWN_DRAIN_MS + 500
    ).unref();
    void findHttpServer()
      .then((server) => {
        if (!server) return;
        // idle keep-alive sockets would otherwise stall close()
        server.closeIdleConnections?.();
        server.close(() => {
          clearTimeout(hardExit);
          process.exit(0);
        });
        // force-drop stragglers so close() can complete within the window
        setTimeout(() => server.closeAllConnections?.(), SHUTDOWN_DRAIN_MS).unref();
      })
      .catch(() => undefined);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  // [R5-E-6] stray async rejections must be observable, not silent
  process.on("unhandledRejection", (reason) => {
    console.error("[vybe] unhandledRejection:", reason);
  });
  // [A3-14] fail loud: the supervisor restarts a dead process, but a
  // half-broken one lingers and serves corrupted state. Mirrors the
  // chat-service pattern (httpServer error -> process.exit(1)).
  process.on("uncaughtException", (err) => {
    console.error("[vybe] uncaughtException:", err);
    process.exit(1);
  });

  // keep the chat mini-service alive in dev (normally started via start.sh).
  // [A1-14/A6-3] production relies on its own supervisor — auto-spawn is
  // disabled there unless CHAT_SERVICE_AUTOSPAWN=1 opts back in.
  // [B-F8] the 60s jobs interval keeps re-probing (see above).
  if (watchdogChat) {
    ensureChatService().catch((e) =>
      console.error("[vybe] chat service bootstrap failed:", e)
    );
  }

  console.log("[vybe] background jobs registered");
}

async function ensureChatService(): Promise<void> {
  const net = await import("node:net");
  // [B8] same port the chat service itself listens on (CHAT_SERVICE_PORT, 3003)
  const chatPort = Number(process.env.CHAT_SERVICE_PORT) || 3003;
  const portOpen = await new Promise<boolean>((resolve) => {
    const probe = net.createConnection({ host: "127.0.0.1", port: chatPort });
    probe.setTimeout(800);
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("timeout", () => {
      probe.destroy();
      resolve(false);
    });
    probe.once("error", () => resolve(false));
  });
  if (portOpen) return; // already running

  const { spawn } = await import("node:child_process");
  const path = await import("node:path");
  // [R5-E-1] the port travels in the child argv so test teardowns can target
  // exactly this child (`pkill -f "index.ts --port=3103"`) without touching a
  // differently-launched dev chat service
  const child = spawn("bun", [
    "index.ts",
    `--port=${Number(process.env.CHAT_SERVICE_PORT) || 3003}`,
  ], {
    cwd: path.join(process.cwd(), "mini-services/chat-service"),
    detached: true,
    stdio: "ignore",
    env: process.env,
  });
  // [A1-14] surface spawn failures (missing binary, cwd missing, …)
  child.on("error", (err) =>
    console.error("[vybe] chat-service spawn error:", err)
  );
  child.unref();
  // [R5-B-5] damp repeat respawn logs: "respawned" is only meaningful once the
  // port actually answers, so log optimistically at most once per minute
  const now = Date.now();
  if (now - chatRespawnLogAt > 60_000) {
    chatRespawnLogAt = now;
    console.log("[vybe] chat service respawn requested (port " + chatPort + ")");
  }
}
