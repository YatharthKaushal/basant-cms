// MongoDB access. The server starts even when the database is down: every call that needs it answers 503 and /health
// says why. A failed connection is retried on the next request (at most every few seconds), never crash-looped.
import { MongoClient } from 'mongodb';
import { AppError } from '../http.mjs';
import { env } from './env.mjs';

let pending = null;
let failedAt = 0;
const RETRY_MS = 3000;

async function connect() {
  const uri = env('MONGODB_URI');
  if (!uri) throw new AppError('SERVICE_UNAVAILABLE', 'The database is not configured on the server (MONGODB_URI).');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000, connectTimeoutMS: 4000, maxPoolSize: 10 });
  await client.connect();
  const database = client.db(env('MONGODB_DB', 'basant_cms'));
  await Promise.all([
    database.collection('users').createIndex({ username: 1 }, { unique: true }),
    database.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    database.collection('assets').createIndex({ publicId: 1 }, { unique: true }),
    database.collection('releases').createIndex({ number: 1 }, { unique: true }),
    database.collection('revisions').createIndex({ key: 1, version: -1 }, { unique: true }),
  ]);
  client.on('close', () => { pending = null; });
  return { client, database };
}

/** The database handle, connecting on first use. Throws AppError SERVICE_UNAVAILABLE when it cannot. */
export async function db() {
  if (!pending) {
    if (Date.now() - failedAt < RETRY_MS) throw new AppError('SERVICE_UNAVAILABLE', 'The database is not reachable right now. Try again in a few seconds.');
    pending = connect().catch((error) => {
      pending = null;
      failedAt = Date.now();
      // say why once per attempt, never the connection string or its password
      const reason = String(error?.message ?? error).replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://***').slice(0, 300);
      console.error(JSON.stringify({ level: 'warn', message: 'database connection failed', reason, code: error?.code ?? error?.name }));
      if (error instanceof AppError) throw error;
      throw new AppError('SERVICE_UNAVAILABLE', 'The database is not reachable right now. Try again in a few seconds.');
    });
  }
  return (await pending).database;
}

/** 'up', 'down' or 'not-configured', for /health. Never throws. */
export async function dbStatus() {
  if (!env('MONGODB_URI')) return 'not-configured';
  try {
    await (await db()).command({ ping: 1 });
    return 'up';
  } catch {
    return 'down';
  }
}

export async function closeDb() {
  if (pending) (await pending.catch(() => null))?.client.close();
  pending = null;
}
