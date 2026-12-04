import { defineConfig } from 'vitest/config';

// The test database is shared by parallel files and grows with every run; a generous limit keeps slow
// transactions (fan-out to every CEO user, for example) from failing on a busy machine.
export default defineConfig({ test: { testTimeout: 20_000, hookTimeout: 30_000 } });
