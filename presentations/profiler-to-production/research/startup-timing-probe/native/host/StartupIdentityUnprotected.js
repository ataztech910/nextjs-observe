import React from 'react';
import { Button, NativeModules, SafeAreaView, Text } from 'react-native';

const jsStartedAt = Date.now();
const runtimeId = Math.random().toString(36).slice(2, 10);
export default function App({ nativeLaunchEpochMs, nativePid }) {
  const suspect = jsStartedAt - nativeLaunchEpochMs;
  return <SafeAreaView>
    <Text>Startup metric identity probe</Text>
    <Text>Native PID: {nativePid}</Text>
    <Text>Native launch epoch ms: {nativeLaunchEpochMs}</Text>
    <Text>JS runtime: {runtimeId}</Text>
    <Text>JS runtime start epoch ms: {jsStartedAt}</Text>
    <Text>Misleading native-to-JS ms: {suspect.toFixed(0)}</Text>
    <Text>Wall clock and JS entry only; not process-to-ready or physical display.</Text>
    <Button title="Reload JS runtime" onPress={() => NativeModules.PerformanceCadence.reloadProbe()} />
  </SafeAreaView>;
}
