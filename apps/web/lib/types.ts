export type Server = { id: string; instanceId: string; name: string; online: boolean; lastSeenAt: string | null }

export type Connection = {
  id: string
  kind: 'aws' | 'demo'
  name: string
  region: string
  status: 'pending' | 'connected' | 'error'
  logPath: string | null
  externalId: string
  saveLogs: boolean
  lastCheckedAt: string | null
  servers: Server[]
}

/** How saving logs is going. `problems` lists online servers whose last read failed. */
export type Saved = {
  lines: number
  secondsSinceRead: number | null
  problems: { instanceId: string; name: string; message: string }[]
}

/** The same error on the same server, however often it happened. */
export type Problem = {
  id: string
  title: string
  count: number
  fixed: boolean
  cameBack: boolean
  firstSeenAt: string
  lastSeenAt: string
  secondsSinceSeen: number
  instanceId: string
  serverId: string | null
  serverName: string | null
  connectionId: string
  connectionName: string
}

/** What the API sends for one connection. */
export type ConnectionData = { connection: Connection; principalArn: string; saved: Saved }

export type ServerDetails = {
  id: string
  instanceId: string
  name: string
  online: boolean
  logPath: string | null
  connection: { id: string; name: string; kind: Connection['kind'] }
}
