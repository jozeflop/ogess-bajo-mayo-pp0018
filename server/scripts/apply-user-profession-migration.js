import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sql = fs.readFileSync(path.join(root, 'db', '07_user_profession_postgres.sql'), 'utf8');
const client = new pg.Client({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'datahis',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || ''
});

try {
  await client.connect();
  await client.query(sql);
  console.log('Migración de profesión de usuarios aplicada.');
} finally {
  await client.end().catch(() => {});
}
