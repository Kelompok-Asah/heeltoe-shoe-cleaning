// Entry Cloudflare Worker untuk HeelToe.
//
//   Browser ─► Worker
//               ├─ file statis frontend/dist (dilayani otomatis oleh Workers Static Assets)
//               └─ /api/* ─► Durable Object "HeelToeApp" (satu instance bernama "main")
//                              ├─ route yang sama dengan server Node (src/app.js)
//                              ├─ SQLite bawaan Durable Object (src/db-do.js)
//                              └─ AI: Groq (chat & sentimen) + Workers AI (embedding RAG)
//
// Satu instance memastikan semua request diproses berurutan seperti satu proses Node,
// sehingga transaksi dan logika stok berperilaku sama dengan versi lokal.
import { DurableObject } from 'cloudflare:workers';
import dbModule from '../src/db.js';
import doDriverModule from '../src/db-do.js';
import seedModule from '../src/seed.js';
import appModule from '../src/app.js';
import demoLoaderModule from '../scripts/load-analytics-demo.js';
import retrieverModule from '../src/lib/ai/retriever.js';
// Workers tidak punya file system: CSV data demo analytics ikut di-bundle sebagai teks
// (lihat "rules" di wrangler.jsonc) lalu disuntikkan ke loader-nya.
import demoCsvText from '../data/analytics_demo.csv';

const { useDriver, migrate } = dbModule;
const { createDurableObjectDriver } = doDriverModule;
const { seed } = seedModule;
const { handleFetchRequest } = appModule;
demoLoaderModule.setBundledDemoCsv(demoCsvText);

// Model embedding RAG chatbot = model FastEmbed di notebook tim AI (BAAI/bge-small-en-v1.5).
// FastEmbed memakai pooling CLS, jadi Workers AI diminta memakai pooling yang sama.
const EMBEDDING_MODEL = '@cf/baai/bge-small-en-v1.5';

export class HeelToeApp extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    useDriver(createDurableObjectDriver(ctx.storage));
    // Chatbot (src/lib/ai) memakai Workers AI untuk embedding RAG; LLM-nya tetap Groq (GROQ_API_KEY).
    if (env.AI) {
      retrieverModule.setEmbedder(async (texts) => {
        const result = await env.AI.run(EMBEDDING_MODEL, { text: texts, pooling: 'cls' });
        return result.data;
      });
    }
    // Tahan request masuk sampai skema & data awal siap.
    ctx.blockConcurrencyWhile(async () => {
      migrate();
      if (seed({ demoOrders: env.SEED_DEMO !== '0' })) console.log('✓ Database baru dibuat & diisi data awal');
    });
  }

  async fetch(request) {
    return handleFetchRequest(request);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const stub = env.APP.get(env.APP.idFromName('main'));
      return stub.fetch(request);
    }
    // Normalnya tidak sampai sini (run_worker_first hanya /api/*), tapi aman sebagai cadangan.
    return env.ASSETS.fetch(request);
  },
};
