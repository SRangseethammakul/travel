import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // First run downloads the mongod binary for mongodb-memory-server.
    hookTimeout: 120_000,
    // Long multi-request tests (group-fund QA walks) take ~1s alone but exceed the 5s default on a busy machine.
    testTimeout: 30_000,
  },
});
