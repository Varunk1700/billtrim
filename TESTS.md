# Tests

Run all tests: `npm test`

| File | What it covers |
|---|---|
| `src/lib/workload/schema.test.ts` | Workload schema accepts valid lines; rejects percentages given as shares, unknown providers, negative/fractional request counts, empty workloads; supports exactly the six providers (Together as the open-weight host), rejects the old `groq` value, and accepts Together's org-prefixed model ids |
