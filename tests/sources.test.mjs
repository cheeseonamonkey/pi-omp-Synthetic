import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeSynthetic, normalizeOpenRouter, normalizeModelsDev, validateRoster, buildCatalog } from '../src/core/index.ts';
import { A, B, row, roster } from './support.mjs';

test('Synthetic roster accepts OpenAI-style list and preserves IDs', () => {
  const rows = validateRoster(roster(row(A), row(B)));
  assert.deepEqual(rows.map(r => r.id), [A, B]);
});
test('Synthetic roster rejects malformed identities and envelopes', () => {
  assert.throws(() => validateRoster({ object: 'list', data: [{}] }));
  assert.throws(() => validateRoster({ object: 'list', data: [{ id: 1 }] }));
  assert.throws(() => validateRoster({ object: 'list', data: null }));
  assert.throws(() => validateRoster({ success: false, data: [] }));
  assert.throws(() => validateRoster({ error: { message: 'boom' }, data: [] }));
});
test('conflicting duplicate identity in roster is rejected', () => {
  assert.throws(() => validateRoster({ object: 'list', data: [row(A), row(A, { display_name: 'other' })] }));
});

test('normalizeSynthetic converts per-token dollar strings to USD per million', () => {
  const { pricing } = normalizeSynthetic(roster(row(A)));
  assert.equal(pricing.length, 1);
  const p = pricing[0];
  assert.equal(p.id, A);
  assert.ok(Math.abs(p.input - 1.4) < 1e-9);
  assert.ok(Math.abs(p.output - 4.4) < 1e-9);
  assert.ok(Math.abs(p.cacheRead - 0.26) < 1e-9);
  assert.equal(p.cacheWrite, 0);
  assert.equal(p.currency, 'USD');
  assert.equal(p.unit, 'million-tokens');
});
test('normalizeSynthetic treats zero strings as verified free, not unknown', () => {
  const free = row('infinite:vendor/free', { pricing: { prompt: '0', completion: '0', input_cache_reads: '0', input_cache_writes: '0' } });
  const { pricing } = normalizeSynthetic(roster(free));
  assert.deepEqual(pricing, [{ id: 'infinite:vendor/free', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, currency: 'USD', unit: 'million-tokens' }]);
});
test('normalizeSynthetic omits rows whose mandatory prices do not parse', () => {
  const bad = row(B, { pricing: { prompt: 'call us', completion: '$0.0000044' } });
  const missing = row('hf:vendor/model-v3', { pricing: undefined });
  const { pricing } = normalizeSynthetic(roster(row(A), bad, missing));
  assert.deepEqual(pricing.map(p => p.id), [A]);
});
test('normalizeSynthetic leaves unparseable cache rates null, never invented', () => {
  const r = row(A, { pricing: { prompt: '$0.0000014', completion: '$0.0000044', input_cache_reads: 'n/a', input_cache_writes: '$0.0000001' } });
  const { pricing } = normalizeSynthetic(roster(r));
  assert.equal(pricing[0].cacheRead, null);
  assert.ok(Math.abs(pricing[0].cacheWrite - 0.1) < 1e-9);
});
test('normalizeSynthetic metadata maps display name, limits and capabilities', () => {
  const { metadata } = normalizeSynthetic(roster(row(A)));
  assert.deepEqual(metadata, [{ id: A, name: 'Example Model', contextWindow: 32768, maxOutput: 4096,
    tools: true, vision: false, reasoning: true, description: 'Example model.', benchmarks: null }]);
});
test('normalizeSynthetic metadata prefers capabilities, falls back to features and modalities', () => {
  const capped = row(A, { capabilities: { tool_calling: false, vision: true, reasoning: false },
    supported_features: ['tools', 'reasoning'], input_modalities: ['text'] });
  const m1 = normalizeSynthetic(roster(capped)).metadata[0];
  assert.deepEqual([m1.tools, m1.vision, m1.reasoning], [false, true, false]);
  const plain = row(A, { supported_features: [], input_modalities: [], architecture: { input_modalities: ['text', 'image'] } });
  const m2 = normalizeSynthetic(roster(plain)).metadata[0];
  assert.deepEqual([m2.tools, m2.vision, m2.reasoning], [null, true, null]);
});
test('normalizeSynthetic metadata reads max_output_tokens before max_output_length', () => {
  const r = row(A, { max_output_tokens: 8192, max_output_length: 4096 });
  assert.equal(normalizeSynthetic(roster(r)).metadata[0].maxOutput, 8192);
});
test('normalizeSynthetic rejects a malformed document', () => {
  assert.throws(() => normalizeSynthetic({ data: null }));
  assert.throws(() => normalizeSynthetic(null));
  assert.throws(() => normalizeSynthetic({ success: false, data: [] }));
});

// The captured production payload (trimmed sample of the live
// GET /openai/v1/models response, captured 2026-12-17; same fixture the A0
// implementation verifies against).
test('production fixture: catalog verifies and selects all captured models', async () => {
  const raw = JSON.parse(await readFile(new URL('./fixtures/synthetic_models.json', import.meta.url), 'utf8'));
  const { pricing, metadata } = normalizeSynthetic(raw);
  const catalog = buildCatalog({ roster: raw, pricing, syntheticMetadata: metadata, openrouter: [], modelsDev: [], cached: [] });
  assert.equal(catalog.availability, 'verified');
  assert.deepEqual(catalog.models.filter(m => m.selectable).map(m => m.id).sort(),
    ['hf:openai/gpt-oss-120b', 'hf:zai-org/GLM-5.3', 'infinite:small:vision', 'syn:small:text']);
  const glm = catalog.models.find(m => m.id === 'hf:zai-org/GLM-5.3');
  assert.deepEqual([glm.contextWindow, glm.maxOutput], [524288, 65536]);
  assert.equal(glm.tools, true);
  assert.equal(glm.reasoning, true);
  assert.ok(Math.abs(glm.pricing.input - 1.4) < 1e-9);
  assert.equal(catalog.models.find(m => m.id === 'infinite:small:vision').vision, true);
  assert.equal(catalog.models.find(m => m.id === 'syn:small:text').vision, false);
  assert.equal(glm.vision, false);
});

test('OpenRouter normalization maps fields and drops invalid IDs', () => {
  const raw = { data: [
    { id: A, name: 'GPT-4o mini', description: 'd', context_length: 128000,
      top_provider: { max_completion_tokens: 16384 },
      architecture: { input_modalities: ['text', 'image'] },
      supported_parameters: ['tools', 'reasoning', 'temperature'],
      benchmarks: [{ name: 'x', value: 1 }] },
    { id: 'bad id', name: 'x' },
  ] };
  const rows = normalizeOpenRouter(raw);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, A);
  assert.equal(rows[0].contextWindow, 128000);
  assert.equal(rows[0].maxOutput, 16384);
  assert.equal(rows[0].vision, true);
  assert.equal(rows[0].tools, true);
  assert.equal(rows[0].reasoning, true);
});

test('Models.dev normalization namespaces provider-prefixed IDs', () => {
  const raw = { openai: { models: { 'gpt-4o-mini': {
    name: 'GPT-4o mini', limit: { context: 128000, output: 16384 },
    tool_call: true, reasoning: false, modalities: { input: ['text', 'image'] },
  } } } };
  const rows = normalizeModelsDev(raw);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'openai/gpt-4o-mini');
  assert.equal(rows[0].contextWindow, 128000);
  assert.equal(rows[0].vision, true);
});
