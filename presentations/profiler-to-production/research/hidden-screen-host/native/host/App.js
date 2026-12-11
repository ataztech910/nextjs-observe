import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, FlatList, SafeAreaView, Text, View } from 'react-native';
import { NavigationContainer, useFocusEffect, useIsFocused } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

// A small in-memory feed represents incoming order updates; it is not a backend.
const model = {
  revision: 0,
  orders: Array.from({ length: 30 }, (_, index) => ({ id: index + 1, revision: 0, checked: false })),
  listeners: new Set(),
};
function notify() { model.listeners.forEach(listener => listener()); }
function updateOrders() {
  model.revision += 1;
  model.orders = model.orders.map(order => ({ ...order, revision: model.revision }));
  notify();
}
function checkOrder(id) {
  model.orders = model.orders.map(order => order.id === id ? { ...order, checked: true } : order);
  notify();
}
function useOrders(active) {
  const [orders, setOrders] = useState(model.orders);
  useEffect(() => {
    if (!active) return;
    const listener = () => setOrders(model.orders);
    model.listeners.add(listener);
    listener();
    return () => model.listeners.delete(listener);
  }, [active]);
  return orders;
}
const Stack = createNativeStackNavigator();
const evidence = { events: [], commits: 0 };
function record(event) { evidence.events.push(event); }

function Orders({ navigation }) {
  const [mode, setMode] = useState('active');
  const focused = useIsFocused();
  const orders = useOrders(mode === 'active' || focused);
  useEffect(() => { record('A mount'); return () => record('A unmount'); }, []);
  useEffect(() => { evidence.commits += 1; });
  useFocusEffect(useCallback(() => { record('A focus'); return () => record('A blur'); }, []));
  return <SafeAreaView style={{ flex: 1 }}>
    <Text>Orders: incoming simulated updates</Text>
    <Text>Hidden subscription: {mode}</Text>
    <Button title="Switch hidden subscription" onPress={() => setMode(value => value === 'active' ? 'paused' : 'active')} />
    <FlatList
      testID="orders-list"
      data={orders}
      keyExtractor={order => String(order.id)}
      renderItem={({ item }) => <View style={{ padding: 12, borderBottomWidth: 1 }}>
        <Text>Order {item.id}: {item.checked ? 'checked' : 'not checked'}; revision {item.revision}</Text>
        <Button title={'Open order ' + item.id} onPress={() => navigation.navigate('Details', { id: item.id, mode })} />
      </View>}
    />
  </SafeAreaView>;
}

function Details({ navigation, route }) {
  const { mode } = route.params;
  const [id, setId] = useState(route.params.id);
  const [snapshot, setSnapshot] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [calibration, setCalibration] = useState(0);
  const [elapsed, setElapsed] = useState(null);
  const [samples, setSamples] = useState([]);
  const actionStart = useRef(null);
  useEffect(() => { record('B mount'); return () => record('B unmount'); }, []);
  useFocusEffect(useCallback(() => {
    record('B focus');
    const initial = { revision: model.revision, commits: evidence.commits };
    const timer = setTimeout(() => setSnapshot({
      revisions: model.revision - initial.revision,
      commits: evidence.commits - initial.commits,
      events: [...evidence.events],
    }), 3500);
    return () => { clearTimeout(timer); record('B blur'); };
  }, []));
  useLayoutEffect(() => {
    if (confirmed && actionStart.current !== null) {
      const duration = performance.now() - actionStart.current;
      setElapsed(duration);
      setSamples(values => [...values, duration]);
      actionStart.current = null;
    }
  }, [confirmed]);
  const markChecked = () => {
    actionStart.current = performance.now();
    const perform = () => {
      checkOrder(id);
      setConfirmed(model.orders.find(order => order.id === id)?.checked === true);
    };
    if (calibration > 0) setTimeout(perform, calibration); else perform();
  };
  return <SafeAreaView>
    <Text>Order {id} details</Text>
    <Button title={"Calibration delay: " + calibration + " ms"} onPress={() => setCalibration(value => value === 0 ? 20 : value === 20 ? 100 : value === 100 ? 250 : 0)} />
    <Text>Hidden subscription: {mode}</Text>
    {snapshot ? <>
      <Text>Model updates while B focused: {snapshot.revisions}</Text>
      <Text>Hidden A commits: {snapshot.commits}</Text>
      <Text>Lifecycle: {snapshot.events.join(' → ')}</Text>
    </> : <Text>Observing hidden screen…</Text>}
    {confirmed ? <><View testID="confirmation-marker" style={{ width: 40, height: 40, backgroundColor: "#00ff00" }} /><Text>Order {id} checked</Text><Button title="Next order" onPress={() => { setId(value => value + 1); setConfirmed(false); }} /></> : <><Text>Order {id}: {model.orders.find(order => order.id === id)?.checked ? "checked" : "not checked"}</Text><Button title="Mark checked" onPress={markChecked} /></>}
    {elapsed !== null && <Text>Handler to confirmation layout effect: {elapsed.toFixed(2)} ms</Text>}
    <Text>Samples ms: {samples.map(value => value.toFixed(2)).join(", ")}</Text>
    <Button title="Return to orders" onPress={() => navigation.goBack()} />
  </SafeAreaView>;
}

export default function App() {
  useEffect(() => { const timer = setInterval(updateOrders, 1000); return () => clearInterval(timer); }, []);
  return <NavigationContainer><Stack.Navigator><Stack.Screen name="Orders" component={Orders} /><Stack.Screen name="Details" component={Details} /></Stack.Navigator></NavigationContainer>;
}
