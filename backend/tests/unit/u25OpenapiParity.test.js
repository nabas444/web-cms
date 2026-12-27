import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OPENAPI_PATH = path.resolve(__dirname, '../../../docs/04_openapi.yaml');

function mountPrefix(regexp) {
  const src = regexp.source;
  const cleaned = src
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/')
    .replace(/\(\?:\[\^\\\/\]\+\?\)/g, ':param');
  return cleaned === '/' ? '' : cleaned;
}

function collectExpressRoutes(stack, prefix = '') {
  const out = [];
  for (const layer of stack) {
    if (layer.route) {
      const full = (prefix + layer.route.path).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
      for (const method of Object.keys(layer.route.methods)) {
        out.push({ method: method.toUpperCase(), path: full });
      }
    } else if (layer.name === 'router' && layer.handle?.stack) {
      out.push(...collectExpressRoutes(layer.handle.stack, prefix + mountPrefix(layer.regexp)));
    }
  }
  return out;
}

const normalizePath = (p) => p.replace(/\{[^}]+\}/g, ':param').replace(/:[^/]+/g, ':param');

describe('U25: OpenAPI specification parity with live Express routes', () => {
  const rawYaml = fs.readFileSync(OPENAPI_PATH, 'utf8');
  const spec = yaml.load(rawYaml);

  // Use DEV_LOGIN_ENABLED=true in test mode so conditional dev routes (/auth/dev-*, /dev/jobs/run)
  // are also mounted and verified against the spec.
  const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'true' });
  const app = createApp(env);
  const liveRoutes = collectExpressRoutes(app._router.stack)
    .filter((r) => r.path.startsWith('/api/v1/'))
    .map((r) => ({ method: r.method, path: r.path, norm: `${r.method} ${normalizePath(r.path)}` }));

  const liveByNorm = new Map(liveRoutes.map((r) => [r.norm, r]));

  const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
  const specOps = new Map();
  for (const [specPath, item] of Object.entries(spec?.paths || {})) {
    for (const [method, op] of Object.entries(item || {})) {
      if (!HTTP_METHODS.has(method.toLowerCase())) continue;
      const fullPath = `/api/v1${specPath}`;
      const key = `${method.toUpperCase()} ${normalizePath(fullPath)}`;
      specOps.set(key, { method: method.toUpperCase(), path: fullPath, op });
    }
  }

  it('parses as valid OpenAPI 3.x YAML with unique operationIds and valid responses', () => {
    expect(spec).toBeTruthy();
    expect(String(spec.openapi || '')).toMatch(/^3\./);
    expect(spec.paths && Object.keys(spec.paths).length).toBeGreaterThan(0);

    const seenOpIds = new Set();
    const duplicates = [];
    const incomplete = [];

    for (const [key, { op }] of specOps.entries()) {
      if (!op?.summary || !op?.responses || Object.keys(op.responses).length === 0) {
        incomplete.push(key);
      }
      if (op?.operationId) {
        if (seenOpIds.has(op.operationId)) duplicates.push(op.operationId);
        seenOpIds.add(op.operationId);
      }
    }

    expect(duplicates).toEqual([]);
    expect(incomplete).toEqual([]);
  });

  it('documents every live Express /api/v1 route in docs/04_openapi.yaml', () => {
    const undocumented = [];
    for (const [key, r] of liveByNorm.entries()) {
      if (!specOps.has(key)) {
        undocumented.push(`${r.method} ${r.path}`);
      }
    }
    undocumented.sort();
    expect(undocumented).toEqual([]);
  });

  it('contains no stale or unmounted operations in docs/04_openapi.yaml', () => {
    const stale = [];
    for (const [key, s] of specOps.entries()) {
      if (!liveByNorm.has(key)) {
        stale.push(`${s.method} ${s.path}`);
      }
    }
    stale.sort();
    expect(stale).toEqual([]);
  });
});
