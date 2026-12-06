# CardForge Working Rules

CardForge is a live service app with local development. A fresh agent must be able to work from the repository and current providers without relying on prior chat history or account-specific skills.

## Repository authority

Use the exact checked-out revision for repository behavior; `main` is the production branch, while `vercel-preview` accumulates development. Live provider and deployed behavior require separate verification. Orient in this order:

1. `README.md` for the live product/source map.
2. `docs/architecture.md#where-work-lives` for the affected owner, focused tests, and relevant document sections.
3. Only the source and linked sections routed for the objective.

`ORCHESTRATION.md` owns the stable branch, CI, exact-SHA Preview, provider-migration, and human acceptance boundaries. It does not replace the authorities above or record current work state.

The durable truth sources are:

- `docs/architecture.md` for this revision's documented implementation ownership and invariants, subject to source and execution verification;
- `docs/product-direction.md` for the branch-local product and interaction contract and its context, not proof of implemented behavior;
- `docs/integrations.md` for provider seams;
- `docs/operations.md` for current release/recovery/provider procedure;
- `docs/risk-register.md` for unresolved or explicitly accepted risk.

Supporting documents such as `docs/revision-guide.md#verification-lanes-and-testing-rules` and provider setup runbooks may explain verification or configuration, but they do not override the canonical owners above. Do not preload every document when the routed slice answers the question.

The [CardForge Google Drive product wiki](https://drive.google.com/file/d/1SagFp1f95MLEp7paLl3RP18apMbXDfzK/view) owns the greater cross-branch future direction, founder decisions, and unresolved product questions; the [version roadmap](https://drive.google.com/file/d/149L5wVHbkQDKDF5Ysb8X3AfrKXHiWCFe/view) records milestone goals and target months. Direct access is also available through the [Drive product wiki index](https://drive.google.com/file/d/1NSS0PQHyjsM18-kHEyTbWdaM6_QH1OXG/view), [Product direction](https://drive.google.com/file/d/13cEScZjOKqvdjmasvwe3y8z_BWP-RnrF/view), and [UX protocol](https://drive.google.com/file/d/1dfufpYGOjjkv0ioCXgv0mztwmi3aenCh/view). Before substantial product changes, consult relevant decisions when access is available and compare them with this revision's source and documents. Drive wiki intent does not establish current implementation, provider state, or approval to implement. If unavailable, use the self-contained branch-local context, flag that newer cross-branch direction was not checked, and do not invent a decision. Record an actual conflict or missing decision for resolution; never silently replace branch implementation facts with a future goal. Earlier Confluence references are historical provenance, not active authority; see `docs/product-direction.md` for those sources.

As of November 19, 2026, Google Drive is the active CardForge product-knowledge home. Legacy Confluence references in older revision documents are provenance, not competing current direction. The next intended release target is 0.1.0, superseding the unreleased 0.0.1 draft; Main/Production still require explicit exact-revision approval.

Do not reconstruct current requirements from old chats, closed PR prose, completed migration instructions, audit reports, or historical branches when current code/docs/provider state answer the question. Git history remains evidence; it is not a second specification.

The generated CardForge wiki (DeepWiki) is optional derived navigation, not another product authority. Establish its indexed revision before relying on a current claim; an unknown or different revision requires checking the exact source under review. See the [README documentation map](README.md#documentation); do not add a parallel plan or evidence ledger to keep these surfaces synchronized.

## Workflow authority

For a substantial new feature, changed product behavior, cross-owner user journey, persistence/identity rule, provider-backed workflow, or founder request whose desired experience is clearer than its complete behavioral contract, load and follow `.agents/skills/founder-to-feature/SKILL.md` **before implementation**. It is CardForge's pre-execution product-resolution gate: Explore the intent when needed, Resolve ownership/invariants/transitions/acceptance, and enter Build only after the feature is Ready.

An audit, critique, product discussion, UX reaction, or “what if” is not implementation approval by itself. Do not jump from promising product reasoning into code. When Cameron explicitly asks to implement or proceed, finish any required Founder-to-Feature Resolve step first rather than using implementation to discover basic product semantics.

Once the behavioral contract is Ready — or immediately for routine copy, styling, docs, narrow visual polish, and contained fixes whose contract already exists — load and follow `.agents/skills/lean-repository-execution/SKILL.md` before generic process guidance.

For broad audits and **code-structure discovery** — topology, ownership, callers/references, cross-file paths, architecture, dependency and impact paths, APIs, providers, MCP exposure, semantic source search, and structural evidence — use Development Intelligence as the repository-intelligence owner. Prefer its revision-bound search, tracing, architecture, coverage, evidence, change, and impact capabilities, then inspect the exact current source for consequential behavior conclusions. DI canonical persistence owns accepted machine semantic authority; CardForge keeps no repository-local machine semantic checkpoint, and current source remains authoritative for implementation. Use `npm run architecture:report` for CardForge-local dependency/public-interface enforcement. Branch-local product direction describes the revision's product context; the CardForge Google Drive product wiki owns greater future direction.

The lean skill remains CardForge's sole execution workflow. Founder-to-Feature resolves **what must be true**; Lean Repository Execution governs **how the approved objective is changed and verified**. Do not create planning ledgers, status diaries, progress folders, permanent feature-spec layers, or `docs/superpowers/**` unless Cameron explicitly requests that artifact. Use compact inline working context instead.

### Global skill compatibility

Cameron may also have account-level/global Founder-to-Feature or Lean Repository Execution skills available in ChatGPT/Codex. Treat those as optional reusable methodology, never as a CardForge dependency or authority.

- A fresh agent without Cameron's account-level skills must be able to work correctly from this repository alone.
- When global guidance and CardForge-local guidance overlap, use the repository copy for CardForge-specific ownership, verification, provider, and documentation rules.
- When they conflict, `AGENTS.md`, repo-local skills, current code/provider state, and the canonical CardForge docs win.
- Do not copy generic global-skill prose into CardForge docs unless CardForge needs a project-specific specialization of that rule.

## Native-first integration rule

CardForge owns CardForge product policy. Providers/frameworks own their supported identity, payment, database, email, analytics, delivery, protocol, cache, redirect, retry, and deployment lifecycles whenever those native paths satisfy the requirement.

Prefer meaningful, safely configurable choices over hard-coded product preferences. Put defaults and supported policies on the proper authorized Owner surface; personal preferences belong to the user and work-specific settings to the selected work. Distinguish an overridable default from a mandatory policy, permission, service allowance, or provider constraint. Preserve explicit user choices when defaults change. Derive mechanisms and initial configurable values from the accepted experience instead of repeatedly asking Cameron to decide engineering consequences; escalate only a genuine unresolved product/authority decision. Reuse familiar native lifecycles and existing feature owners, not a new settings engine or parallel workflow.

Before changing an external integration:

- read current official provider/framework guidance once;
- identify the provider-native solution before designing CardForge glue;
- use that native lifecycle unless a concrete CardForge requirement cannot be met;
- if extra orchestration is necessary, keep only the minimum bridge and state why in the PR;
- prefer deleting a workaround when the provider-native path now covers it;
- never add a second auth/session store, provider retry system, delivery ledger, cache, redirect protocol, or SDK abstraction merely for flexibility.

`docs/integrations.md` is the human trace map. If a provider journey cannot be explained there in a few hops, simplify before adding another layer.

## Human readability rule

A maintainer should be able to answer “where does this behavior live?” without reconstructing a graph from dozens of files. Keep route composition thin, feature owners explicit, public `client.ts`/`server.ts` interfaces narrow, and large modules separated by real responsibility rather than arbitrary line count. Use Development Intelligence for broad structural orientation when needed, then inspect the native owner and current source for behavior details.

When fixing a bug, first find the native owner and make the smallest change there. Do not create a unique workaround simply because it is locally convenient.

## Boundary failure contract

Every boundary owner must distinguish **unavailable**, **authentication required**, **not permitted**, **invalid input**, **conflict**, **not found**, and **limit reached**. Do not turn a provider timeout into signed-out, Free, inactive, empty, or missing state, and do not claim success after replacing unreadable persisted data with an empty value.

HTTP failures use the shared API error contract: stable code and kind, human message, retryability, correlation id, and a next action or structured limit when relevant. Agent tools must preserve equivalent boundary meaning in their result instead of flattening it into an ambiguous failure sentence. UI copy may be friendlier, but it must not erase the distinction.

Local browser work is not a CardForge metered allowance. Do not add proactive local quota warnings or cloud-style gates; surface actual browser rejection, invalid/corrupt data, and unsafe file constraints when they occur. Enforce and explain CardForge cloud, provider, permission, and submission limits at the action that crosses that boundary. Keep the authoritative server/provider check even when the client can explain a known limit earlier.

Do not add speculative guards for impossible states. A new failure branch must correspond to a real I/O, trust, persistence, concurrency, provider, validation, permission, or enforced-cap boundary and must leave authored work unchanged or recoverable.

## Roadmap and completed work

The CardForge Google Drive product wiki owns greater future product direction; `docs/product-direction.md` records the branch-local product model, interaction context, and relevant delivery boundaries. The live `/roadmap` and Supabase roadmap tables own publicly presented future/completed capability status and votes. Development Intelligence may describe current repository structure, but it owns no future product intent. Reconcile material differences among the blueprint, branch context, and public roadmap without presenting planned capability as shipped. When an official roadmap capability ships, mark it `shipped` so it appears as completed history while preserving votes. Do not leave completed work `planned` or `in_progress`. Delete only mistaken/duplicate rows when history has no value; normal completed roadmap records should remain shipped.

Closed implementation plans, audits, migration cutovers, and rollout checklists belong in Git/provider history, not in current docs.

## Cameron shorthand

- Treat short replies like “yes”, “do that”, “verify it”, “push it”, or “full clean cut” as continuing the most recent concrete objective.
- If the active objective is still in Founder-to-Feature Explore or Resolve, a short approval advances that objective through resolution; it does not erase the Ready gate.
- Map the request to CardForge's actual ownership boundary before choosing tools.
- If the request touches production services, account state, payments, email, owner tools, domain setup, or provider dashboards, assume live-provider verification is required unless explicitly scoped local-only.
- Do not expand vague approval into broad tool-chasing. Use the smallest valid proof path.

## Verification rules

- Code health: run focused/affected checks while implementing. The required GitHub `verify` job is authoritative for `npm run verify:full`; run that full gate locally only for a high-risk change, a local/CI discrepancy, or targeted CI diagnosis.
- Public UI: localhost can prove provider-independent page/component behavior.
- Hosted integration: Vercel Preview proves a coherent branch deploys and supports browser inspection.
- Before any merge into `main`, identify the exact candidate SHA, summarize scope, verification and risks, and wait for Cameron's explicit approval. For an accumulated feature release, send the stable Preview review link `https://card-forge-git-vercel-preview-pyralis-projects.vercel.app`. For isolated Main-based maintenance, follow `ORCHESTRATION.md`'s maintenance lane and provide the candidate's own hosted evidence when needed; accumulated Preview is not that candidate. A READY deployment is evidence, not merge permission.
- Auth/provider flows: verify affected behavior on `https://cardforges.com` with the real signed-in owner/developer account when required.
- Do not use raw HTTP to judge signed-in browser behavior; it lacks the real Clerk session.
- Do not recreate retired QA identities merely to satisfy broad tests.
- If a verification method is invalid for the target, stop and use the correct owner/provider path rather than trying unrelated tools.
- Keep reports concise: what was checked, what passed, what failed, and whether it matters.

Direct instructions from Cameron override this protocol.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
