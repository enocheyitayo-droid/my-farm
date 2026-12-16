import postgres from 'postgres';
import { decodeData } from './data.mjs';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const globalForDb = globalThis;
export const sql = globalForDb.__kdfSql || postgres(process.env.DATABASE_URL, {
  max: 1,
  idle_timeout: 20,
  connect_timeout: 10,
  prepare: false,
  transform: { value: { from: decodeData } },
  ssl: process.env.NODE_ENV === 'production' ? 'require' : undefined,
});

if (process.env.NODE_ENV !== 'production') globalForDb.__kdfSql = sql;
