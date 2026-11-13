import { defineConfig } from 'vitest/config';

// 時刻の試験は本番と同じ UTC で流す。手元の時間帯 (日本時間) に頼った試験が通ってしまわないように。
// 日本時間でも確かめるときは TZ=Asia/Tokyo を付けて流す (pnpm test:tz・ci:local)
process.env.TZ ??= 'UTC';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'istanbul',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
