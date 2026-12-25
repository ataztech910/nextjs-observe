export type MqttTarget = { id?: string; url: string; username?: string; password?: string; topics: string[] }
export type MqttConfiguration = MqttTarget & { project: string }
export type MqttProbe = { checkedAt: number }
/** "connected" means subscribed: the broker answered the SUBACK. */
export type MqttState = { state: 'connected' | 'reconnecting'; error?: string }
export type MqttTopic = { topic: string; at: number; size: number; retained: boolean; eventId?: string; traceId?: string }
export type MqttConnection = {
  id: string; project: string; url: string; username: string; topics: string[]; checkedAt: number
  /** Only while Observer is subscribed in the background. */
  state?: MqttState
  messages: MqttTopic[]
}
