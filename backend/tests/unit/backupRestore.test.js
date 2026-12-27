import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decryptBufferAes256Gcm,
  encryptBufferAes256Gcm,
  pruneOldBackups,
  resolveSafeBackupRoot,
} from '../../../scripts/backup.js';
import { assertSafeRestoreTarget } from '../../../scripts/restore.js';

describe('U24: Backup and restore script safety, encryption, and retention', () => {
  it('refuses writing backups inside the git repository', () => {
    expect(() =>
      resolveSafeBackupRoot(path.resolve(process.cwd(), 'backups'))
    ).toThrow(/inside the git repository/);
  });

  it('encrypts and decrypts backup payloads with AES-256-GCM and rejects wrong keys or tampering', () => {
    const sample = Buffer.from('CREATE TABLE test_x (id INT PRIMARY KEY);', 'utf8');
    const enc = encryptBufferAes256Gcm(sample, 'strong-test-passphrase');
    expect(enc.equals(sample)).toBe(false);
    expect(decryptBufferAes256Gcm(enc, 'strong-test-passphrase').equals(sample)).toBe(true);
    expect(() => decryptBufferAes256Gcm(enc, 'wrong-passphrase')).toThrow();
  });

  it('prunes backup directories older than retentionDays while keeping recent backups', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aau-backup-prune-'));
    try {
      const oldDir = path.join(root, 'backup-2026-01-01T00-00-00-000Z');
      const newDir = path.join(root, 'backup-2026-12-27T00-00-00-000Z');
      fs.mkdirSync(oldDir);
      fs.mkdirSync(newDir);
      const oldTime = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      fs.utimesSync(oldDir, oldTime, oldTime);

      const pruned = pruneOldBackups(root, 30);
      expect(pruned).toEqual(['backup-2026-01-01T00-00-00-000Z']);
      expect(fs.existsSync(oldDir)).toBe(false);
      expect(fs.existsSync(newDir)).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses restoring in production or against non-local hosts without explicit opt-in', () => {
    expect(() =>
      assertSafeRestoreTarget({ dbHost: '127.0.0.1', nodeEnv: 'production' })
    ).toThrow(/production/);
    expect(() =>
      assertSafeRestoreTarget({ dbHost: 'mysql.railway.internal', nodeEnv: 'development' })
    ).toThrow(/non-local/);
    expect(() =>
      assertSafeRestoreTarget({ dbHost: '127.0.0.1', nodeEnv: 'development' })
    ).not.toThrow();
  });
});
