// Every table in the database. After a change here, run: npm run migration:generate -w apps/api
import { relations, sql } from 'drizzle-orm'
import { boolean, check, customType, foreignKey, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })
const time = (name: string) => timestamp(name, { withTimezone: true })
const id = () => uuid('id').primaryKey().defaultRandom()
const createdAt = () => time('created_at').notNull().defaultNow()

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('users_email_lowercase', sql`${t.email} = lower(${t.email})`)],
)

// Only a hash of the session token is stored, so a leaked database can't be used to log in.
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: bytea('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
)

// One AWS account + region the user has connected through a limited IAM role.
// No AWS secret is ever stored: only the role's ARN and our external ID.
// One connection = one CloudFormation stack = one log path. The path is for display only: the real one is fixed
// inside the user's own AWS account, so changing this row cannot read another file.
export const awsConnections = pgTable(
  'aws_connections',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['aws', 'demo'] })
      .notNull()
      .default('aws'),
    name: text('name').notNull(),
    region: text('region').notNull(),
    externalId: uuid('external_id').notNull().unique().defaultRandom(),
    roleArn: text('role_arn'),
    documentName: text('document_name'),
    logPath: text('log_path'),
    status: text('status', { enum: ['pending', 'connected', 'error'] })
      .notNull()
      .default('pending'),
    lastCheckedAt: time('last_checked_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('aws_connections_user_idx').on(t.userId),
    unique('aws_connections_id_user').on(t.id, t.userId),
    check('aws_connections_kind', sql`${t.kind} IN ('aws', 'demo')`),
    check('aws_connections_status', sql`${t.status} IN ('pending', 'connected', 'error')`),
    check('aws_connections_name_length', sql`length(${t.name}) BETWEEN 1 AND 100`),
    check('aws_connections_role_arn', sql`${t.roleArn} ~ '^arn:aws[a-z-]*:iam::[0-9]{12}:role/.+$'`),
    check('aws_connections_log_path', sql`${t.logPath} LIKE '/%'`),
    check(
      'aws_connections_connected_is_complete',
      sql`${t.status} <> 'connected' OR ${t.kind} = 'demo'
        OR (${t.roleArn} IS NOT NULL AND ${t.documentName} IS NOT NULL AND ${t.logPath} IS NOT NULL)`,
    ),
  ],
)

export const servers = pgTable(
  'servers',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    instanceId: text('instance_id').notNull(),
    name: text('name').notNull().default(''),
    online: boolean('is_online').notNull().default(false),
    lastSeenAt: time('last_seen_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('servers_user_idx').on(t.userId),
    unique('servers_id_user').on(t.id, t.userId),
    unique('servers_connection_instance').on(t.connectionId, t.instanceId),
    check('servers_instance_id', sql`${t.instanceId} ~ '^i-[0-9a-f]{8,17}$'`),
    // Both columns together, so a server can never point at another user's connection, even if app code has a bug.
    foreignKey({
      name: 'servers_connection_user_fk',
      columns: [t.connectionId, t.userId],
      foreignColumns: [awsConnections.id, awsConnections.userId],
    }).onDelete('cascade'),
  ],
)

export const connectionRelations = relations(awsConnections, ({ many }) => ({ servers: many(servers) }))
export const serverRelations = relations(servers, ({ one }) => ({
  connection: one(awsConnections, { fields: [servers.connectionId], references: [awsConnections.id] }),
}))
