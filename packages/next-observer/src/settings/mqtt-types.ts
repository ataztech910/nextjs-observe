/** Expected intervals between live messages, in seconds. */
export const heartbeatIntervals = [60, 300, 900, 3600, 86400] as const
export type HeartbeatSeconds = typeof heartbeatIntervals[number]
/** Expected interval per topic filter; filters without one are not watched. */
export type MqttHeartbeats = Record<string, HeartbeatSeconds>

export type MqttTarget = { id?: string; url: string; username?: string; password?: string; topics: string[]; heartbeats?: MqttHeartbeats }
export type MqttConfiguration = MqttTarget & { project: string }
export type MqttProbe = { checkedAt: number }
/** "connected" means subscribed: the broker answered the SUBACK. */
export type MqttState = { state: 'connected' | 'reconnecting'; error?: string }
/** missed: silent longer than expected, counted from the later of the last live message and the first subscription. */
export type MqttHeartbeat = { status: 'ok' | 'missed' | 'unknown'; expectedSeconds: HeartbeatSeconds }
export type MqttTopic = { topic: string; at: number; size: number; retained: boolean; eventId?: string; traceId?: string; heartbeat?: MqttHeartbeat }
export type MqttConnection = {
  id: string; project: string; url: string; username: string; topics: string[]; heartbeats: MqttHeartbeats; checkedAt: number
  /** Only while Observer is subscribed in the background. */
  state?: MqttState
  messages: MqttTopic[]
  /** Filters without wildcards and with a heartbeat that have not sent a live message yet. */
  waiting: { topic: string; heartbeat: MqttHeartbeat }[]
}
