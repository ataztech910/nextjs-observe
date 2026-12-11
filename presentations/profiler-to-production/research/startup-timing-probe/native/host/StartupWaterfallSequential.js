import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, SafeAreaView, Text } from 'react-native';

const origin = performance.now();
const marks = [];
function mark(name) { marks.push({ name, ms: performance.now() - origin }); }
async function load(path, signal) {
  mark(path + ' start');
  const response = await fetch('http://127.0.0.1:18763/' + path, { signal });
  if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
  const result = await response.json();
  mark(path + ' parsed');
  return result;
}
function Ready({ config, orders, onCommit }) {
  useLayoutEffect(() => { onCommit(); }, [onCommit]);
  const [total, setTotal] = useState(null);
  return <>
    <Text>{config.title}</Text>
    {orders.map(order => <Text key={order.id}>Order {order.id}: {order.amount} {config.currency}</Text>)}
    <Button title="Calculate total" onPress={() => setTotal(orders.reduce((sum, order) => sum + order.amount, 0))} />
    {total !== null && <Text>Total: {total} {config.currency}</Text>}
  </>;
}
export default function App() {
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [commit, setCommit] = useState(null);
  const committed = useRef(false);
  const onCommit = React.useCallback(() => {
    if (!committed.current) { committed.current = true; mark('ready layout effect'); setCommit([...marks]); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const config = await load('configuration', controller.signal);
        const data = await load('orders', controller.signal);
        mark('both results available');
        setResult({ config, orders: data.orders });
      } catch (error) {
        if (!controller.signal.aborted) setFailure(String(error));
      }
    })();
    return () => controller.abort();
  }, []);
  return <SafeAreaView>
    <Text>Sequential startup — local fixtures</Text>
    {failure ? <Text>Loading failed: {failure}</Text> : !result ? <Text>Loading…</Text> : <Ready config={result.config} orders={result.orders} onCommit={onCommit} />}
    {commit?.map(entry => <Text key={entry.name}>{entry.name}: {entry.ms.toFixed(1)} ms</Text>)}
    <Text>Origin: JS module evaluation; layout effect is not physical presentation.</Text>
  </SafeAreaView>;
}
