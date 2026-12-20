import { DEFAULT_DATABASE_URL } from '../client';
import { runMigrations } from '../migrate';

const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
const target = new URL(url);

console.log(`Applying migrations to ${target.host}${target.pathname} ...`);
await runMigrations(url);
console.log('Migrations complete.');
