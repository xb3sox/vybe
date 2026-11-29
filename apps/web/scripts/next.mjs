/**
 * Runs `next dev|start` on $PORT (default 3200).
 * Port 3000 is reserved for the legacy app, so we never fall back to Next's default.
 */
import { spawn } from "node:child_process";

const [command = "dev", ...rest] = process.argv.slice(2);
const port = process.env.PORT ?? "3200";

const child = spawn("next", [command, "--port", port, ...rest], {
  stdio: "inherit",
  shell: true,
});

child.on("exit", (code) => process.exit(code ?? 0));
