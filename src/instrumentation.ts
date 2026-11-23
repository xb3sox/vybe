// VYBE background jobs — run inside the Next.js server process on boot.
// Jobs: auto-complete finished bookings, release overdue slot status, tidy up.
// Also makes sure the chat mini-service (socket.io :3003) is up in dev.
//
// [R5-E-4] all Node-only runtime code lives in ./instrumentation-node.ts —
// this file stays import-free of Node builtins so the Edge bundle that Next
// statically compiles from it (proxy exists → edge entry) no longer
// trips "Node.js API is not supported in the Edge Runtime" warnings.

let registered = false;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (registered) return; // guard against double-registration on dev reloads
  registered = true;
  const node = await import("./instrumentation-node");
  await node.registerNodeRuntime();
}
