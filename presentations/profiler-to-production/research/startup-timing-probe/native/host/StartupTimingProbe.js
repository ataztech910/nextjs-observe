import React, { useLayoutEffect, useState } from 'react';
import { Button, SafeAreaView, Text } from 'react-native';

const entryMs = performance.now();
function readTiming() {
  const timing = performance.rnStartupTiming;
  return {
    startTime: timing?.startTime ?? null,
    initializeRuntimeStart: timing?.initializeRuntimeStart ?? null,
    executeJavaScriptBundleEntryPointStart: timing?.executeJavaScriptBundleEntryPointStart ?? null,
    endTime: timing?.endTime ?? null,
    sampledAt: performance.now(),
  };
}
export default function App({ nativeLaunchUptimeMs }) {
  const [layoutEffect, setLayoutEffect] = useState(null);
  const [timing, setTiming] = useState(readTiming);
  useLayoutEffect(() => { setLayoutEffect(performance.now()); }, []);
  return <SafeAreaView>
    <Text>Startup timing probe</Text>
    <Text>Native didFinishLaunching uptime ms: {nativeLaunchUptimeMs}</Text>
    <Text>JS performance timeOrigin: {performance.timeOrigin}</Text>
    <Text>App module evaluated now ms: {entryMs}</Text>
    <Text>React layout effect now ms: {layoutEffect === null ? 'pending' : layoutEffect}</Text>
    <Text>RN startTime: {String(timing.startTime)}</Text>
    <Text>RN initializeRuntimeStart: {String(timing.initializeRuntimeStart)}</Text>
    <Text>RN executeJavaScriptBundleEntryPointStart: {String(timing.executeJavaScriptBundleEntryPointStart)}</Text>
    <Text>RN endTime: {String(timing.endTime)}</Text>
    <Text>RN sampledAt: {timing.sampledAt}</Text>
    <Button title="Refresh RN timing" onPress={() => setTiming(readTiming())} />
  </SafeAreaView>;
}
