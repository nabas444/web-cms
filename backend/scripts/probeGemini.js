/**
 * Safe read-only diagnostic script for Gemini API & File Search configuration.
 * - Never prints GEMINI_API_KEY or any secret.
 * - Never enables billing and never uploads/indexes documents.
 *
 * Usage: node scripts/probeGemini.js
 */
import { GoogleGenAI } from '@google/genai';
import { loadEnv } from '../src/config/env.js';

const env = loadEnv();

if (!env.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is not set in backend/.env');
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
const targetModel = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

console.log(`Target model from env: ${targetModel}`);
console.log(`Configured File Search store: ${env.GEMINI_FILE_SEARCH_STORE || '(not set)'}`);

// 1. List available Gemini models
try {
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  const models = [];
  for await (const m of pager) {
    if (m.name) models.push(m.name.replace(/^models\//, ''));
  }
  const flashModels = models.filter((n) => /flash/i.test(n));
  const exactMatch = models.includes(targetModel);
  console.log(`Total models listed: ${models.length}`);
  console.log(`Target "${targetModel}" listed: ${exactMatch}`);
  console.log(`Flash models available (${flashModels.length}):`, flashModels.slice(0, 20).join(', '));
} catch (err) {
  console.error('models.list failed:', err?.status || err?.code || '', err?.message || String(err));
}

// 2. Test generateContent on target model (tiny non-indexing prompt)
try {
  const res = await ai.models.generateContent({
    model: targetModel,
    contents: 'Reply with exactly the two letters: OK',
    config: { maxOutputTokens: 16, temperature: 0 },
  });
  console.log(`generateContent(${targetModel}): SUCCESS -> "${String(res.text || '').trim()}"`);
  if (res.usageMetadata) {
    console.log('Usage metadata:', JSON.stringify(res.usageMetadata));
  }
} catch (err) {
  console.error(
    `generateContent(${targetModel}) failed:`,
    err?.status || err?.code || '',
    err?.message || String(err)
  );
}

// 3. List existing File Search stores (read-only, zero indexing)
try {
  const storesPager = await ai.fileSearchStores.list({ config: { pageSize: 20 } });
  const stores = [];
  for await (const s of storesPager) {
    stores.push({
      name: s.name,
      displayName: s.displayName,
      activeDocumentsCount: s.activeDocumentsCount ?? null,
      sizeBytes: s.sizeBytes ?? null,
    });
  }
  console.log(`Existing File Search stores (${stores.length}):`, JSON.stringify(stores));
} catch (err) {
  console.error(
    'fileSearchStores.list failed:',
    err?.status || err?.code || '',
    err?.message || String(err)
  );
}
