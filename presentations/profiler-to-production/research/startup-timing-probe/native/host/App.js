import React, { useEffect, useState } from 'react';
import { Button, NativeModules, SafeAreaView, Text } from 'react-native';

const jsStartedAt = Date.now();
const runtimeId = Math.random().toString(36).slice(2, 10);
export default function App({ nativeLaunchEpochMs, nativePid }) {
  const candidate = jsStartedAt - nativeLaunchEpochMs;
  const [decision, setDecision] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    NativeModules.PerformanceCadence.claimStartup(runtimeId, candidate).then(setDecision).catch(value => setError(String(value)));
  }, [candidate]);
  return <SafeAreaView>
    <Text>Startup metric validation probe</Text>
    <Text>Native PID: {nativePid}</Text>
    <Text>Native launch epoch ms: {nativeLaunchEpochMs}</Text>
    <Text>JS runtime: {runtimeId}</Text>
    <Text>JS runtime start epoch ms: {jsStartedAt}</Text>
    <Text>Candidate native-to-JS ms: {candidate.toFixed(0)}</Text>
    {decision ? <>
      <Text>Candidate status: {decision.accepted ? 'accepted' : 'rejected'}</Text>
      <Text>Attempts: {decision.attempts}</Text>
      <Text>Accepted count: {decision.acceptedCount}</Text>
      <Text>Stored runtime: {decision.stored.runtimeId}</Text>
      <Text>Stored ms: {decision.stored.elapsedMs.toFixed(0)}</Text>
    </> : <Text>{error ? 'Validation failed: ' + error : 'Validating…'}</Text>}
    <Text>Local in-memory check only; no telemetry was exported.</Text>
    <Button title="Reload JS runtime" onPress={() => NativeModules.PerformanceCadence.reloadProbe()} />
  </SafeAreaView>;
}
