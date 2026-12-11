import React from 'react'
import { AppRegistry, Text, View } from 'react-native'
import ProgressPilot from './ProgressPilot'

function App(props) {
  let config
  try { config = props.simulator && props.gateConfig ? JSON.parse(props.gateConfig) : null } catch {}
  if (config?.scenario === 'event_pressure') return <ProgressPilot config={config} />
  return <View style={{ padding: 48 }}><Text>RN research pilot: waiting for experiment configuration.</Text></View>
}
AppRegistry.registerComponent('PerformanceLab', () => App)
