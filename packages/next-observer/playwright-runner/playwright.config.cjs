const { join } = require('node:path')
const workspace = process.env.OBSERVE_PLAYWRIGHT_WORKSPACE

module.exports = {
  testDir: workspace ? join(workspace, 'tests') : '/tmp/observer-test',
  outputDir: workspace ? join(workspace, 'results') : '/tmp/observer-results',
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    extraHTTPHeaders: JSON.parse(process.env.OBSERVE_CHECK_HEADERS || '{}'),
  },
}
