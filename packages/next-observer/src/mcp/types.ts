export type McpKeyView = {
  id: string; label: string; project: string; createdAt: number; expiresAt: number
}
export type McpSettingsView = { endpoint: string; keys: McpKeyView[] }
export type McpKeyCommand = { action: 'create'; label: string; project: string } | { action: 'revoke'; id: string }
export type McpKeyResult = McpSettingsView & { token?: string }
