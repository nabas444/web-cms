import { loadEnv } from '../src/config/env.js';
import { closePool, getPool } from '../src/db/pool.js';
import { seedAauReferenceData } from '../src/seed/aauReferenceData.js';

async function main() {
  const env = loadEnv();
  const db = getPool();
  try {
    console.log(`Seeding verified AAU reference data into database "${env.DB_NAME}" on ${env.DB_HOST}:${env.DB_PORT}...`);
    const result = await seedAauReferenceData(db);
    console.log('Verified AAU reference data seeded successfully (idempotent):');
    console.log(JSON.stringify(result.counts, null, 2));
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error('Failed to seed AAU reference data:', err.message);
  process.exit(1);
});
