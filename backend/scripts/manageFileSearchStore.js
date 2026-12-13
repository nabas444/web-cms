/**
 * Controlled admin CLI for Gemini File Search Store management.
 * - Never exposes GEMINI_API_KEY.
 * - Never enables billing and never uploads/indexes documents.
 *
 * Commands:
 *   node scripts/manageFileSearchStore.js list
 *   node scripts/manageFileSearchStore.js status
 *   node scripts/manageFileSearchStore.js ensure ["Display Name"]
 *   node scripts/manageFileSearchStore.js docs [fileSearchStores/...]
 */
import { loadEnv } from '../src/config/env.js';
import {
  ensureFileSearchStore,
  getFileSearchStore,
  listFileSearchStores,
  listStoreDocuments,
} from '../src/services/geminiService.js';

const env = loadEnv();
const [cmd = 'status', arg = ''] = process.argv.slice(2);

if (cmd === 'list') {
  const stores = await listFileSearchStores({ env });
  console.log(JSON.stringify({ count: stores.length, stores }, null, 2));
} else if (cmd === 'status') {
  const store = await getFileSearchStore(env.GEMINI_FILE_SEARCH_STORE, { env });
  console.log(
    JSON.stringify(
      {
        configuredStore: env.GEMINI_FILE_SEARCH_STORE || null,
        model: env.GEMINI_MODEL,
        store,
      },
      null,
      2
    )
  );
} else if (cmd === 'ensure') {
  const displayName = arg || 'AAU Clearance Knowledge Base';
  const result = await ensureFileSearchStore({ displayName, createIfMissing: true }, { env });
  console.log(JSON.stringify(result, null, 2));
  if (result?.name) {
    console.log(`\nSet in backend/.env and Railway env:\nGEMINI_FILE_SEARCH_STORE=${result.name}`);
  }
} else if (cmd === 'docs') {
  const docs = await listStoreDocuments(arg || env.GEMINI_FILE_SEARCH_STORE, { env });
  console.log(JSON.stringify({ count: docs.length, documents: docs }, null, 2));
} else {
  console.error('Usage: node scripts/manageFileSearchStore.js [list|status|ensure|docs]');
  process.exit(1);
}
