export type Server = { id: string; instanceId: string; name: string; online: boolean; lastSeenAt: string | null }

export type Connection = {
  id: string
  kind: 'aws' | 'demo'
  name: string
  region: string
  status: 'pending' | 'connected' | 'error'
  logPath: string | null
  externalId: string
  lastCheckedAt: string | null
  servers: Server[]
}
