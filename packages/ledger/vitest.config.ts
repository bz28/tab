import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The random-case tests check thousands of ledgers each and take seconds, not milliseconds
    // (fast-check's fc.assert is awaited, so a test waits for every case it runs).
    testTimeout: 60_000,
  },
});
