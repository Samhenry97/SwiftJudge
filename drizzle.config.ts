import { defineConfig } from 'drizzle-kit';

// Only used to generate migrations (`pnpm db:generate`). Wrangler applies them (`pnpm db:migrate`).
export default defineConfig({
	schema: './src/lib/server/db/schema.ts',
	out: './migrations',
	dialect: 'sqlite',
	casing: 'snake_case',
	strict: true
});
