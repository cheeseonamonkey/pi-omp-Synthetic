# Synthetic provider

Status: implementation preview; shared contracts pass, native process and authenticated live verification pending. One TypeScript package; core owns all policy, two small host adapters translate lifecycle and model structures. Target hosts: Pi 0.84.x; OMP 18.20.x; Node >=22.18 (type stripping enabled).

## Provider facts (research-verified)

- Synthetic is OpenAI-compatible. Base URL `https://api.synthetic.new/openai/v1`; auth `Authorization: Bearer $SYNTHETIC_API_KEY` (env `$SYNTHETIC_API_KEY`). Chat completions `POST /openai/v1/chat/completions`, streamed as SSE. The package speaks the OpenAI chat-completions wire protocol directly (`api: 'openai-completions'`); no custom wire format.
- Catalog `GET /openai/v1/models` is the single catalog document (verified live 2026-12-17): roster, pricing, and provider metadata all come from it. Model IDs are exact wire IDs — `hf:` IDs name the hosted model, `syn:` aliases resolve to recommended models and may change, `infinite:` aliases are the free background tier. Preserve exact IDs; aliases are not proof of identical billing or capabilities.
- Prices ride on each row: `pricing.prompt` / `pricing.completion` / `input_cache_reads` / `input_cache_writes` are USD per token as `$`-prefixed strings, with `"0"` for the free `infinite:` aliases. Canonical prices are USD per million tokens (x1e6). Rows also carry `context_length` and `max_output_length`, so limits are verified from the same document.
- No balance command: Synthetic documents a `/v2/quotas` subscription-usage endpoint, but no verified read-only balance contract is wired; plan inclusion is never treated as proof a call is free beyond the published `"0"` prices.

## Architecture and invariants

```
HTTP source adapters -> shared validation/field merge -> snapshot -> shared reconciliation
                                        |                         |
                              persistent enrichment cache    Pi / OMP adapters
```

Only the provider roster establishes availability; verified absence removes a model; fetch failure leaves unverified identities, not a successful empty roster. Selection gate (Synthetic's published contract): a model is selectable only with verified pricing AND verified limits (positive context/output, output <= context); a model that cannot be priced or verified is refused before inference. Metadata aliases must have positive vendor/revision evidence. Unknown prices/limits stay null in the canonical record — never inferred, never treated as free; host projection only ever sees selectable models. Distinguish zero/false from null; a free-to-paid transition requires explicit confirmation.

Start the roster (and its derived pricing/metadata) concurrently on startup/resume — asynchronously in the background, never blocking registration — and again before inference; there is no refresh command. Only gate Synthetic usage, not unrelated providers. Fresh supplementary cache (24h TTL) bypasses fetch; stale-while-revalidate with field timestamps. Publish coherent snapshots atomically; late enrichment must not reintroduce a removed ID or change billing. Use bounded timeouts (60 s default) and cancellation. On full refresh failure, cached identities are retained for explanation; no unverified inference by default.

## Draft test seams (not final public APIs)

Tests import shared `src/core/index.ts` and `src/adapters/{pi,omp}.ts` via environment-overridable paths (`SYNTHETIC_CORE` / `SYNTHETIC_PI` / `SYNTHETIC_OMP`); no additional packages required.

- `buildCatalog(input)` receives the raw Synthetic roster plus optional normalized pricing, metadata, aliases and cache. Returns `{models, availability}`. Selectable requires verified pricing and limits; malformed authoritative roster rejects.
- `normalizeSynthetic(raw)` derives canonical pricing and metadata rows from the one /models document (port of the A0 implementation's detailed-payload normalization).
- `createDiscovery({sources, timeoutMs?, clock?, cache?})` exposes `refresh`, `snapshot`, `close`. The `roster`, `pricing` and `syntheticMetadata` sources are mandatory and derive from the single document fetch; optional enrichment may be injected.
- `reconcile({reference, previous?, current})` follows the reference policy: block on unverified/removed/incomplete; confirm free-to-paid; report `price-increased` and `context-shrunk`.
- `createHttpSources({urls, credential, fetch})` creates direct HTTP source functions with credential isolation: never send Synthetic credentials to optional enrichment services, reject redirects for authenticated requests, redact secrets, bound response size.
- Host `projectModel(record)` maps a selectable model to native shape — returns `{id, provider:'synthetic', api:'openai-completions', contextWindow, maxTokens, input, reasoning, cost}`, or null for a non-selectable record. `registerSynthetic(hostApi, discovery)` wires native registration and returns a closeable lifecycle owner.

## Reference reading

- Pi docs: https://docs.pi.dev/latest/custom-provider
- OMP model discovery: https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/config/model-provider-discovery.ts
- OMP docs: https://github.com/can1357/oh-my-pi/blob/main/docs/models.md
- https://github.com/balcsida/pi-provider-litellm (identity and price/capability limits)
- https://github.com/BlueOcean223/pi-provider (unsafe-to-reuse default cost/context policy)
- https://github.com/gtrabanco/pi-nan-provider (native compatibility regressions)

## TDD expansion: ordered build gates

`npm test` executes fixtures → catalog/validation → HTTP → cache → lifecycle/reconciliation → adapters → stream. No test depends on a prior test's state.
