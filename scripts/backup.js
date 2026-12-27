import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

export function resolveSafeBackupRoot(customDir = process.env.BACKUP_DIR) {
  const target = path.resolve(customDir || path.join(os.homedir(), 'aau-clearance-backups'));
  const rel = path.relative(repoRoot, target);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(
      `Refusing to write backups inside the git repository (${target}). Set BACKUP_DIR outside the repo.`
    );
  }
  return target;
}

export function encryptBufferAes256Gcm(plaintext, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(String(passphrase), salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Format: Magic "AAU1" (4B) + salt (16B) + iv (12B) + tag (16B) + ciphertext
  return Buffer.concat([Buffer.from('AAU1', 'ascii'), salt, iv, tag, ciphertext]);
}

export function decryptBufferAes256Gcm(payload, passphrase) {
  if (!Buffer.isBuffer(payload) || payload.length < 48 || payload.subarray(0, 4).toString('ascii') !== 'AAU1') {
    throw new Error('Invalid encrypted backup format.');
  }
  const salt = payload.subarray(4, 20);
  const iv = payload.subarray(20, 32);
  const tag = payload.subarray(32, 48);
  const ciphertext = payload.subarray(48);
  const key = crypto.scryptSync(String(passphrase), salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function pruneOldBackups(backupRoot, retentionDays = 30, nowMs = Date.now()) {
  if (!fs.existsSync(backupRoot)) return [];
  const maxAgeMs = Math.max(1, Number(retentionDays)) * 24 * 60 * 60 * 1000;
  const pruned = [];
  for (const entry of fs.readdirSync(backupRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('backup-')) continue;
    const fullPath = path.join(backupRoot, entry.name);
    const stat = fs.statSync(fullPath);
    if (nowMs - stat.mtimeMs > maxAgeMs) {
      fs.rmSync(fullPath, { recursive: true, force: true });
      pruned.push(entry.name);
    }
  }
  return pruned;
}

function copyDirRecursive(src, dest, manifestFiles, baseDest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const sPath = path.join(src, entry.name);
    const dPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(sPath, dPath, manifestFiles, baseDest);
    } else if (entry.isFile()) {
      const bytes = fs.readFileSync(sPath);
      fs.writeFileSync(dPath, bytes);
      manifestFiles.push({
        relativePath: path.relative(baseDest, dPath).replace(/\\/g, '/'),
        sizeBytes: bytes.length,
        sha256: sha256Hex(bytes),
      });
    }
  }
}

function runMysqldump({ host, port, user, password, database, dockerContainer }) {
  const dumpArgs = [
    '--single-transaction',
    '--triggers',
    '--routines',
    '--set-gtid-purged=OFF',
    '--column-statistics=0',
    '-u',
    user,
    database,
  ];

  const probe = spawnSync('mysqldump', ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    return execFileSync('mysqldump', ['-h', host, '-P', String(port), ...dumpArgs], {
      env: { ...process.env, MYSQL_PWD: password },
      maxBuffer: 256 * 1024 * 1024,
    });
  }

  const container = dockerContainer || process.env.DOCKER_MYSQL_CONTAINER || 'web-cms-mysql-1';
  return execFileSync(
    'docker',
    ['exec', '-e', `MYSQL_PWD=${password}`, container, 'mysqldump', ...dumpArgs],
    { maxBuffer: 256 * 1024 * 1024 }
  );
}

export async function createBackup({
  backupRoot = resolveSafeBackupRoot(),
  dbHost = process.env.DB_HOST || '127.0.0.1',
  dbPort = Number(process.env.DB_PORT || 3306),
  dbUser = process.env.DB_USER || 'root',
  dbPassword = process.env.DB_PASSWORD || '',
  dbName = process.env.DB_NAME || 'aau_clearance',
  storageDir = path.resolve(repoRoot, 'backend', process.env.STORAGE_DIR || './storage'),
  encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || '',
  retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || 30),
  dockerContainer = process.env.DOCKER_MYSQL_CONTAINER || '',
} = {}) {
  fs.mkdirSync(backupRoot, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const bundleDir = path.join(backupRoot, `backup-${stamp}`);
  fs.mkdirSync(bundleDir, { recursive: true });

  const sqlBytes = runMysqldump({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbName,
    dockerContainer,
  });

  const encrypted = Boolean(String(encryptionKey || '').trim());
  const dumpFileName = encrypted ? 'database.sql.enc' : 'database.sql';
  const dumpOut = encrypted ? encryptBufferAes256Gcm(sqlBytes, encryptionKey) : sqlBytes;
  fs.writeFileSync(path.join(bundleDir, dumpFileName), dumpOut);

  const storageFiles = [];
  const storageOutDir = path.join(bundleDir, 'storage');
  copyDirRecursive(storageDir, storageOutDir, storageFiles, bundleDir);

  const manifest = {
    version: 1,
    createdAt: new Date().toISOString(),
    database: dbName,
    encrypted,
    dumpFile: dumpFileName,
    dumpSizeBytes: dumpOut.length,
    dumpSha256: sha256Hex(dumpOut),
    plaintextSqlSha256: sha256Hex(sqlBytes),
    storageFileCount: storageFiles.length,
    storageFiles,
  };
  fs.writeFileSync(path.join(bundleDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const pruned = pruneOldBackups(backupRoot, retentionDays);
  return { bundleDir, manifest, pruned };
}

const isDirectRun =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const { loadEnv } = await import('../backend/src/config/env.js');
  const env = loadEnv();
  const res = await createBackup({
    dbHost: env.DB_HOST,
    dbPort: env.DB_PORT,
    dbUser: env.DB_USER,
    dbPassword: env.DB_PASSWORD,
    dbName: env.DB_NAME,
    storageDir: path.resolve(repoRoot, 'backend', env.STORAGE_DIR || './storage'),
  });
  console.log(
    `[backup] Created ${res.bundleDir} (sql=${res.manifest.dumpSizeBytes}B, files=${res.manifest.storageFileCount}, encrypted=${res.manifest.encrypted}, pruned=${res.pruned.length})`
  );
}
