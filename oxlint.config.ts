import { defineConfig } from "oxlint";

import baseConfig from "@workspace/oxlint/base";

export default defineConfig({
  extends: [baseConfig],
  /* apps/mobile is parked: kept in the tree, excluded from the default gates */
  ignorePatterns: ["apps/mobile/**"],
  options: {
    typeAware: true,
    typeCheck: true,
  },
});
