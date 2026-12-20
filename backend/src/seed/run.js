import { loadEnv } from '../config/env.js';
import { getPool, closePool } from '../db/pool.js';
import { buildScenarioDates } from './scenario.js';
import { seedOrganisation } from './organisation.js';
import { seedReferenceData } from './referenceData.js';
import { seedPeople } from './people.js';
import { seedRequests } from './requests.js';

export async function runSeed() {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('Refusing to run demo seed script when NODE_ENV=production.');
  }
  const env = loadEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo seed script when NODE_ENV=production.');
  }
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const dates = buildScenarioDates();
    const org = await seedOrganisation(conn, dates);
    const ref = await seedReferenceData(conn, dates, org);
    const people = await seedPeople(conn, dates, org, ref);
    const reqs = await seedRequests(conn, dates, org, ref, people);
    await conn.commit();
    console.log(
      `[seed] Complete (colleges=${org.collegeIds.size}, users=${people.userIds.size}, requests=${reqs.seededRequests}, withdrawalDeadline=${dates.withdrawalDeadline})`
    );
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  runSeed()
    .then(() => closePool())
    .catch(async (err) => {
      console.error('[seed] Failed:', err.message);
      await closePool();
      process.exit(1);
    });
}
