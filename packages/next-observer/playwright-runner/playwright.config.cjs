module.exports = {
  testDir: '/tmp/observer-test',
  outputDir: '/tmp/observer-results',
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    extraHTTPHeaders: JSON.parse(process.env.OBSERVE_CHECK_HEADERS || '{}'),
  },
}
