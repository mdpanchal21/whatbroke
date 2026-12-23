// Every table in the database. After a change here, run: npm run migration:generate -w apps/api
import { relations, sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })
const time = (name: string) => timestamp(name, { withTimezone: true })
const id = () => uuid('id').primaryKey().defaultRandom()
const createdAt = () => time('created_at').notNull().defaultNow()

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull().unique(),
    // Only for showing. Empty for accounts made before signup asked for it.
    name: text('name').notNull().default(''),
    passwordHash: text('password_hash').notNull(),
    // Saving logs in the background pauses for users who stay away for a long time.
    lastLoginAt: time('last_login_at').notNull().defaultNow(),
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

// "Forgot password" links that were not used yet. One per user, so a new link replaces the old one.
export const passwordResets = pgTable('password_resets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: bytea('token_hash').notNull().unique(),
  expiresAt: time('expires_at').notNull(),
})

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
    // Off unless the user turns it on: log lines can hold private data.
    saveLogs: boolean('save_logs').notNull().default(false),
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
    // Saving logs in the background. The next time is moved forward when a read starts, so two workers never take the
    // same server, and a crashed worker's servers become free again.
    nextSaveAt: time('next_save_at').notNull().defaultNow(),
    lastSaveAt: time('last_save_at'), // the last read that worked, even if the log had nothing new
    saveFailures: integer('save_failures').notNull().default(0),
    saveError: text('save_error'), // shown to the user, so never a raw error
    createdAt: createdAt(),
  },
  (t) => [
    index('servers_user_idx').on(t.userId),
    index('servers_next_save_idx').on(t.nextSaveAt),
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

// Log lines the user asked us to save, with secrets hidden. They belong to the connection, so they stay when a server is
// deleted in AWS, and are gone when the connection is removed.
export const savedLogLines = pgTable(
  'saved_log_lines',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid('user_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    instanceId: text('instance_id').notNull(),
    text: text('text').notNull(),
    notice: boolean('notice').notNull().default(false), // a message from us, such as "lines skipped"
    savedAt: time('saved_at').notNull().defaultNow(),
  },
  (t) => [
    index('saved_log_lines_server_idx').on(t.connectionId, t.instanceId, t.id),
    index('saved_log_lines_saved_at_idx').on(t.savedAt),
    foreignKey({
      name: 'saved_log_lines_connection_user_fk',
      columns: [t.connectionId, t.userId],
      foreignColumns: [awsConnections.id, awsConnections.userId],
    }).onDelete('cascade'),
  ],
)

// How far each log has been saved. Text, because inode numbers can be too big for a JS number.
export const savedLogPositions = pgTable(
  'saved_log_positions',
  {
    userId: uuid('user_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    instanceId: text('instance_id').notNull(),
    inode: text('inode').notNull(),
    offset: text('offset').notNull(),
    openError: text('open_error'), // the lines of an error at the end of the log, which may still be growing
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.instanceId] }),
    foreignKey({
      name: 'saved_log_positions_connection_user_fk',
      columns: [t.connectionId, t.userId],
      foreignColumns: [awsConnections.id, awsConnections.userId],
    }).onDelete('cascade'),
  ],
)

// The same error on the same server is one row, however often it happens. Found in saved lines, with secrets hidden.
export const problems = pgTable(
  'problems',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    instanceId: text('instance_id').notNull(),
    fingerprint: text('fingerprint').notNull(), // a hash of the message and place, without numbers and IDs
    title: text('title').notNull(),
    trace: text('trace').notNull(),
    count: integer('count').notNull(),
    firstSeenAt: time('first_seen_at').notNull().defaultNow(),
    lastSeenAt: time('last_seen_at').notNull().defaultNow(),
    fixedAt: time('fixed_at'),
    cameBack: boolean('came_back').notNull().default(false), // seen again after the user marked it as fixed
  },
  (t) => [
    unique('problems_server_fingerprint').on(t.connectionId, t.instanceId, t.fingerprint),
    index('problems_user_idx').on(t.userId, t.lastSeenAt),
    foreignKey({
      name: 'problems_connection_user_fk',
      columns: [t.connectionId, t.userId],
      foreignColumns: [awsConnections.id, awsConnections.userId],
    }).onDelete('cascade'),
  ],
)

export const connectionRelations = relations(awsConnections, ({ many }) => ({ servers: many(servers) }))
export const serverRelations = relations(servers, ({ one }) => ({
  connection: one(awsConnections, { fields: [servers.connectionId], references: [awsConnections.id] }),
}))
