const path = require('node:path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const root = path.resolve(__dirname, '../..');
module.exports = mergeConfig(getDefaultConfig(__dirname), { watchFolders: [root, '/Users/andrei/Desktop/branches/PORTO_HUB_2026/observer/performance-observability'], maxWorkers: 2, resolver: { nodeModulesPaths: [path.join(root, 'node_modules')], useWatchman: false } });
