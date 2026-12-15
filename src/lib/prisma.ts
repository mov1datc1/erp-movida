import { PrismaClient } from '@prisma/client'
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient
  pgPool?: Pool
}

function resolveServerlessDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    // Supabase Session Pooler (port 5432) caps at 15 total clients and crashes under
    // concurrent Vercel serverless invocations (EMAXCONNSESSION). Automatically use
    // Supabase Transaction Pooler (port 6543) for runtime queries.
    if (parsed.hostname.includes('.pooler.supabase.com') && (!parsed.port || parsed.port === '5432')) {
      parsed.port = '6543'
    }
    return parsed.toString()
  } catch {
    return rawUrl
  }
}

const rawConnectionString =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/postgres'
const connectionString = resolveServerlessDatabaseUrl(rawConnectionString)

const pool =
  globalForPrisma.pgPool ??
  new Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
  })

const adapter = new PrismaPg(pool)

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter })

globalForPrisma.pgPool = pool
globalForPrisma.prisma = prisma
