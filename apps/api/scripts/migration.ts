// npm run migration:show | npm run migration:revert
import { createInterface } from 'node:readline/promises'
import pg from 'pg'
import { config } from '../src/shared/config.js'
import { listMigrations, revertLastMigration } from './migration-tools.js'

const confirm = async (name: string, statements: string[]) => {
  console.log(`This undoes ${name} by running:\n\n${statements.join('\n')}\n\nAny data in dropped tables or columns is lost.`)
  if (process.argv.includes('--yes')) return true
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal, or add -- --yes')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await prompt.question('Type "yes" to continue: ')
  prompt.close()
  return answer.trim() === 'yes'
}

const pool = new pg.Pool({ connectionString: config.DATABASE_URL })
try {
  if (process.argv[2] === 'show') {
    for (const { name, applied } of await listMigrations(pool)) console.log(`[${applied ? 'x' : ' '}] ${name}`)
  } else if (process.argv[2] === 'revert') {
    const name = await revertLastMigration(pool, confirm)
    console.log(name ? `Reverted ${name}` : 'Nothing was reverted')
  } else {
    console.error('Use "show" or "revert"')
    process.exitCode = 2
  }
} finally {
  await pool.end()
}
