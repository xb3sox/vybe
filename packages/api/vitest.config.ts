import { defineConfig, mergeConfig } from "vitest/config";

import baseConfig from "@workspace/vitest-config/base";

export default mergeConfig(
  baseConfig,
  defineConfig({
    /* Workspace packages ship TSX with `jsx: preserve`; tests need it compiled. */
    oxc: { jsx: { runtime: "automatic" } },
  }),
);
