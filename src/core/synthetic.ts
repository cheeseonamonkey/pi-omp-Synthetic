import { isRecord, validId, type JsonRecord } from './catalog.ts';

// Parse a Synthetic price: a number or a '$'-prefixed string. Returns the
// float value, or null when the value is not a usable non-negative finite
// price. (Port of the A0 implementation's _money.)
function money(value: unknown): number | null {
  let v = value;
  if (typeof v === 'string') {
    v = v.trim();
    if (v.startsWith('$')) v = v.slice(1);
    if (v === '') return null;
  }
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Synthetic publishes ONE models document: roster, pricing and provider
// metadata all come from GET {base}/models (verified live 2026-12-17).
// Prices are USD per token as '$'-prefixed strings ('0' for the free
// infinite: aliases); canonical rows are USD per million tokens (x1e6).
// Rows whose mandatory prices do not parse are omitted from pricing,
// leaving those models' prices unknown — never inferred.
export function normalizeSynthetic(raw: unknown): { pricing: JsonRecord[]; metadata: JsonRecord[] } {
  if (!isRecord(raw) || raw.success === false || raw.error != null || !Array.isArray(raw.data)) {
    throw Error('Unverified Synthetic billing data');
  }
  const pricing: JsonRecord[] = [], metadata: JsonRecord[] = [];
  for (const row of raw.data) {
    if (!isRecord(row) || !validId(row.id)) continue;
    const id = row.id;
    const p = isRecord(row.pricing) ? row.pricing : undefined;
    // Synthetic's wire prices are strings; a purely numeric pricing object
    // is a different provider's shape and stays unknown here.
    if (p && (typeof p.prompt === 'string' || typeof p.completion === 'string')) {
      const input = money(p.prompt), output = money(p.completion);
      if (input !== null && output !== null) {
        const cacheRead = money(p.input_cache_reads), cacheWrite = money(p.input_cache_writes);
        pricing.push({ id, input: input * 1_000_000, output: output * 1_000_000,
          cacheRead: cacheRead === null ? null : cacheRead * 1_000_000,
          cacheWrite: cacheWrite === null ? null : cacheWrite * 1_000_000,
          currency: 'USD', unit: 'million-tokens' });
      }
    }
    const capabilities = isRecord(row.capabilities) ? row.capabilities : {};
    const features = Array.isArray(row.supported_features) ? row.supported_features : [];
    const modalities = Array.isArray(row.input_modalities) && row.input_modalities.length ? row.input_modalities
      : isRecord(row.architecture) && Array.isArray(row.architecture.input_modalities) ? row.architecture.input_modalities : [];
    const tools = 'tool_calling' in capabilities ? capabilities.tool_calling
      : features.length ? features.includes('tools') : null;
    const vision = 'vision' in capabilities ? capabilities.vision
      : modalities.length ? modalities.includes('image') : null;
    const reasoning = 'reasoning' in capabilities ? capabilities.reasoning
      : features.length ? features.includes('reasoning') : null;
    metadata.push({
      id, name: row.display_name ?? row.name ?? null,
      contextWindow: row.context_length ?? null,
      maxOutput: row.max_output_tokens ?? row.max_output_length ?? null,
      tools, vision, reasoning,
      description: row.description ?? null, benchmarks: null,
    });
  }
  return { pricing, metadata };
}
