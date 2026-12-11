import React, { useEffect, useRef, useState } from 'react';
import { Button, FlatList, Pressable, SafeAreaView, Text, View } from 'react-native';

const sections = Array.from({ length: 60 }, (_, index) => ({
  id: index + 1,
  cards: Array.from({ length: 4 }, (_, item) => ({ id: `${index + 1}-${item + 1}`, title: `Story ${index + 1}.${item + 1}`, summary: 'Read the latest updates and local stories.' })),
}));
function Carousel({ section }) {
  return <View style={{ paddingVertical: 10 }}>
    <Text style={{ fontSize: 18, fontWeight: 'bold' }}>Section {section.id}</Text>
    <FlatList horizontal data={section.cards} keyExtractor={item => item.id}
      renderItem={({ item }) => <View style={{ width: 210, height: 92, marginRight: 8, padding: 8, backgroundColor: '#e6edf7' }}>
        <Text style={{ fontSize: 16 }}>{item.title}</Text><Text>{item.summary}</Text>
      </View>} />
  </View>;
}
export default function FeedPilot() {
  const [saved, setSaved] = useState(0);
  const [report, setReport] = useState(null);
  const timer = useRef(null);
  const samples = useRef([]);
  useEffect(() => () => clearInterval(timer.current), []);
  function start() {
    clearInterval(timer.current);
    samples.current = [];
    let last = performance.now();
    timer.current = setInterval(() => {
      const now = performance.now();
      samples.current.push(now - last);
      last = now;
    }, 50);
    setReport(null);
  }
  function stop() {
    clearInterval(timer.current);
    timer.current = null;
    const data = samples.current;
    setReport({ count: data.length, max: data.length ? Math.max(...data) : null, over100: data.filter(value => value > 100).length });
  }
  return <SafeAreaView style={{ flex: 1 }}>
    <Text>Nested news feed pilot</Text>
    <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
      <Button title="Start observation" onPress={start} />
      <Button title="Stop observation" onPress={stop} />
      <Pressable onPress={() => setSaved(value => value + 1)}><Text>Save: {saved}</Text></Pressable>
    </View>
    {report && <Text>JS timer: {report.count} samples; max {report.max === null ? 'unavailable' : report.max.toFixed(1)} ms; over 100 ms: {report.over100}</Text>}
    <FlatList testID="news-feed" data={sections} keyExtractor={item => String(item.id)} renderItem={({ item }) => <Carousel section={item} />} />
  </SafeAreaView>;
}
