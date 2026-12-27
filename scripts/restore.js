import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { decryptBufferAes256Gcm, sha256Hex } from './backup.js';

const SAFE_LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export function assertSafeRestoreTarget({ dbHost, nodeEnv, allowRemote = false }) {
  if (String(nodeEnv || '').toLowerCase() === 'production') {
    throw new Error('Refusing to run restore script when NODE_ENV=production.');
  }
  if (!allowRemote && !SAFE_LOCAL_HOSTS.has(String(dbHost || '').toLowerCase())) {
    throw new Error(
      `Refusing to restore into non-local database host "${dbHost}". Pass --allow-remote-target only when intentionally restoring a dedicated non-production host.`
    );
  }
}

function runMysqlCommand({ host, port, user, password, sqlInput, database = null, dockerContainer }) {
  const args = ['-u', user];
  if (database) args.push(database);

  const probe = spawnSync('mysql', ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    return execFileSync('mysql', ['-h', host, '-P', String(port), ...args], {
      env: { ...process.env, MYSQL_PWD: password },
      input: sqlInput,
      maxBuffer: 256 * 1024 * 1024,
    });
  }

  const container = dockerContainer || process.env.DOCKER_MYSQL_CONTAINER || 'web-cms-mysql-1';
  return execFileSync(
    'docker',
    ['exec', '-i', '-e', `MYSQL_PWD=${password}`, container, 'mysql', ...args],
    {
      input: sqlInput,
      maxBuffer: 256 * 1024 * 1024,
    }
  );
}

export async function restoreBackup({
  bundleDir,
  targetDbName,
  targetStorageDir = null,
  dbHost = process.env.DB_HOST || '127.0.0.1',
  dbPort = Number(process.env.DB_PORT || 3306),
  dbUser = process.env.DB_USER || 'root',
  dbPassword = process.env.DB_PASSWORD || '',
  nodeEnv = process.env.NODE_ENV || 'development',
  encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || '',
  allowRemote = false,
  dockerContainer = process.env.DOCKER_MYSQL_CONTAINER || '',
}) {
  assertSafeRestoreTarget({ dbHost, nodeEnv, allowRemote });
  if (!bundleDir || !fs.existsSync(path.join(bundleDir, 'manifest.json'))) {
    throw new Error(`Backup bundle manifest.json not found in ${bundleDir}`);
  }
  if (!/^[A-Za-z0-9_]+$/.test(String(targetDbName || ''))) {
    throw new Error(`Invalid target database name "${targetDbName}".`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
  const dumpRaw = fs.readFileSync(path.join(bundleDir, manifest.dumpFile));
  if (sha256Hex(dumpRaw) !== manifest.dumpSha256) {
    throw new Error('Backup dump SHA-256 checksum mismatch; aborting restore.');
  }

  const sqlBytes = manifest.encrypted
    ? decryptBufferAes256Gcm(dumpRaw, encryptionKey)
    : dumpRaw;
  if (sha256Hex(sqlBytes) !== manifest.plaintextSqlSha256) {
    throw new Error('Decrypted SQL SHA-256 checksum mismatch; aborting restore.');
  }

  // Recreate target database cleanly and import dump
  runMysqlCommand({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    sqlInput: `DROP DATABASE IF EXISTS \`${targetDbName}\`; CREATE DATABASE \`${targetDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n`,
    dockerContainer,
  });

  runMysqlCommand({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: targetDbName,
    sqlInput: sqlBytes,
    dockerContainer,
  });

  // Restore storage files if requested
  let restoredFiles = 0;
  if (targetStorageDir) {
    for (const f of manifest.storageFiles || []) {
      const src = path.join(bundleDir, f.relativePath);
      const bytes = fs.readFileSync(src);
      if (sha256Hex(bytes) !== f.sha256) {
        throw new Error(`Storage file checksum mismatch for ${f.relativePath}`);
      }
      const subRel = f.relativePath.replace(/^storage\//, '');
      const dest = path.join(targetStorageDir, subRel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, bytes);
      restoredFiles += 1;
    }
  }

  // Post-restore smoke verification
  const verifyOut = runMysqlCommand({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: targetDbName,
    sqlInput: `SELECT COUNT(*) AS tables_cnt FROM information_schema.tables WHERE table_schema = '${targetDbName}';\nSELECT COUNT(*) AS triggers_cnt FROM information_schema.triggers WHERE trigger_schema = '${targetDbName}';\n`,
    dockerContainer,
  }).toString('utf8');

  return {
    targetDbName,
    restoredFiles,
    verifyOut: verifyOut.trim(),
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const args = process.argv.slice(2);
  const bundleDir = args.find((a) => !a.startsWith('--'));
  const targetIdx = args.indexOf('--target-db');
  const storageIdx = args.indexOf('--target-storage');
  const allowRemote = args.includes('--allow-remote-target');
  const targetDbName = targetIdx !== -1 ? args[targetIdx + 1] : null;
  const targetStorageDir = storageIdx !== -1 ? args[storageIdx + 1] : null;

  if (!bundleDir || !targetDbName) {
    console.error(
      'Usage: node scripts/restore.js <backup-dir> --target-db <db_name> [--target-storage <dir>]'
    );
    process.exit(1);
  }

  const { loadEnv } = await import('../backend/src/config/env.js');
  const env = loadEnv();
  const res = await restoreBackup({
    bundleDir,
    targetDbName,
    targetStorageDir,
    dbHost: env.DB_HOST,
    dbPort: env.DB_PORT,
    dbUser: env.DB_USER,
    dbPassword: env.DB_PASSWORD,
    nodeEnv: env.NODE_ENV,
    allowRemote,
  });
  console.log(`[restore] Restored into "${res.targetDbName}" (files=${res.restoredFiles})`);
  console.log(res.verifyOut);
}
