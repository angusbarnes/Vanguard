import { createDatabase } from '@vanguard/db';
import { verifyLedger } from '../assets/verify';
import { loadConfig } from '../config';

/** `pnpm ledger:verify`: checks every balance and owner against the journal. */
const { db, close } = createDatabase(loadConfig().DATABASE_URL, { maxConnections: 1 });
try {
  const problems = await verifyLedger(db);
  if (problems.length === 0) {
    console.log('Ledger OK: every balance and owner matches the journal.');
  } else {
    console.error(`Ledger has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    process.exitCode = 1;
  }
} finally {
  await close();
}
