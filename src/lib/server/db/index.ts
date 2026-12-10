import { drizzle } from 'drizzle-orm/d1';
import { env } from 'cloudflare:workers';
import * as schema from './schema.ts';

export const getDb = (d1: D1Database = env.DB) => drizzle(d1, { schema, casing: 'snake_case' });
export type Db = ReturnType<typeof getDb>;
