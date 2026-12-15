# Build log

## Day 1 -- 2026-12-15
**Hours worked:** 2
**Shipped today:** Read the full brief and planned the week. Set up Next.js 16 + TypeScript + Tailwind, a GitHub Actions CI workflow (lint, type-check, tests), and a shared zod schema for workload lines with 5 validation tests. Created outlines for all 13 required documents. Repo is public with green CI.
**Learned:** Next.js 16 generates route types such as `LayoutProps` at build time, so `tsc` on a clean CI runner fails unless `next typegen` runs first. Storing shares as 0..1 in the schema (and rejecting 60 when 0.6 is meant) catches a common input mistake early.
**Stuck on:** Installing Vitest 5 failed with a peer-dependency conflict on `@types/node` 20; fixed by moving to `@types/node` 24 to match the Node 24 runtime. The first CI run failed on the missing `LayoutProps` type; fixed by adding `next typegen` to the type-check script.
**Tomorrow:** Pricing research for the six providers (with dated official sources), the workload form with state saved across reloads, and sending outreach for the three customer conversations.
