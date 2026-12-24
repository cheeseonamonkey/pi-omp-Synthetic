import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Fictional examples in Synthetic's wire shapes: no credential, live model
// identifier, or live service dependency. A and B are hf:-style wire IDs;
// FREE is an infinite:-style alias ID (Synthetic's free background tier).
export const A = 'hf:vendor/model-v1';
export const B = 'hf:vendor/model-v2';
export const FREE = 'infinite:vendor/model-v1';
// One Synthetic /models row: prices are '$'-prefixed USD-per-token strings
// ('0' for free), limits ride on the same row. The defaults below normalize
// to 1.4/4.4 USD per million with a 0.26 cache read and free cache write;
// price() and metadata() are the matching normalized rows.
export const row = (id = A, extra = {}) => ({ id, provider: 'synthetic', display_name: 'Example Model', name: id,
  input_modalities: ['text'], output_modalities: ['text'], context_length: 32768, max_output_length: 4096,
  pricing: { prompt: '$0.0000014', completion: '$0.0000044', input_cache_reads: '$0.00000026', input_cache_writes: '0' },
  supported_features: ['tools', 'reasoning'], description: 'Example model.', ...extra });
export const roster = (...rows) => ({ object: 'list', data: rows });
export const rate = (input = 1.4, output = 4.4, extra = {}) => ({ input, output, cacheRead: 0.26, cacheWrite: 0, currency: 'USD', unit: 'million-tokens', ...extra });
export const metadata = (id = A, extra = {}) => ({ id, name: 'Example Model', contextWindow: 32768, maxOutput: 4096, tools: true, vision: false, reasoning: true, description: 'Example model.', benchmarks: null, ...extra });
export const price = (id = A, extra = {}) => ({ id, ...rate(), ...extra });
export const input = (extra = {}) => ({ roster: roster(row()), pricing: [price()], syntheticMetadata: [metadata()], openrouter: [], modelsDev: [], cached: [], ...extra });
export const model = (catalog, id = A) => { const m = catalog.models.find(m => m.id === id); assert.ok(m, `missing ${id}`); return m; };
export const selected = catalog => catalog.models.filter(m => m.selectable).map(m => m.id).sort();
export const ref = (id = A) => ({ provider: 'synthetic', id });
export const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise, resolve, reject}; };
export const tick = () => new Promise(resolve => setImmediate(resolve));
export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'content-type':'application/json', ...headers}});
export const target = (env, fallback) => import(pathToFileURL(resolve(process.env[env] || fallback)).href).catch(error => { throw new Error(`TDD target ${env} not ready: ${error.message}`, {cause:error}); });
let corePromise;
export const core = () => corePromise ??= target('SYNTHETIC_CORE', 'src/core/index.ts');
export const build = async extra => (await core()).buildCatalog(input(extra));
