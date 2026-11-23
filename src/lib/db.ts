import "server-only"; // [B22] the singleton Prisma client must never reach a client bundle
import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    // [A6-23] isolated E2E test server (VYBE_TEST_PORT) silences query noise;
    // production only logs errors. [B24] dev query logging is opt-in via
    // VYBE_LOG_QUERY=1 (it was unconditional and drowned the console);
    // dev default is now ['warn','error'].
    log:
      process.env.NODE_ENV === 'production' || process.env.VYBE_TEST_PORT
        ? ['error']
        : process.env.VYBE_LOG_QUERY === '1'
          ? ['query']
          : ['warn', 'error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

// [R5-E-3][R5-GATE-1] SQLite concurrency hygiene: three writer processes share
// this database (Next API, chat mini-service, jobs tick). DELETE-journal mode
// stalls readers during every EXCLUSIVE commit and relies solely on Prisma's
// ~5s busy timeout; WAL mode allows concurrent readers with one writer.
// journal_mode is a persistent file property, but issuing it on first connect
// is idempotent and guarantees WAL survives database recreation (fresh
// db/test.db in the E2E run, sandbox resets, new deployments).
void db
  .$queryRawUnsafe<unknown[]>('PRAGMA journal_mode=WAL')
  .then((r) => {
    if (process.env.VYBE_LOG_QUERY === '1')
      console.log('[db] journal_mode:', JSON.stringify(r));
  })
  .catch((e) => {
    // non-fatal: an already-open write lock can briefly reject the pragma;
    // the persistent WAL setting from previous boots still applies
    console.warn('[db] WAL pragma skipped:', e instanceof Error ? e.message : e);
  });
