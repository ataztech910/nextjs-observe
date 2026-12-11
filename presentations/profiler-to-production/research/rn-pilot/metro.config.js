const path = require('node:path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const experimentRoot = path.resolve(__dirname, '../../../../../performance-observability')
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [experimentRoot],
  maxWorkers: 2,
  resolver: { nodeModulesPaths: [path.join(experimentRoot, 'node_modules')], useWatchman: false },
})
