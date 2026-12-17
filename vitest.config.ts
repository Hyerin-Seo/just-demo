import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/src/**/*.test.ts"],
    // The outliner keeps its own node:test suite (pnpm --filter @vibe/outliner test).
    exclude: ["packages/outliner/**", "**/node_modules/**"],
    environment: "node",
  },
});
