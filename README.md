# CardForge

CardForge is a local-first creative environment for building reusable front/back layouts, generating and revising card Sets, arranging them on a spatial Desk, and producing output. The browser workspace is the normal working copy; creator copies can live in downloaded project files, authorized local folders, or connected Google Drive, while shared product state and reviewed Library content use Supabase. These descriptions are repository context, not proof that a specific deployed environment or provider path is currently working; see the [revision guide](docs/revision-guide.md) for source, scope and verification limits.

CardForge Studio is created and operated by Cameron Locke, an independent sole proprietor based in Oregon.

## Product map for this revision

- Public site: `/`, `/about`, `/cameron`, `/roadmap`, `/contributors`, `/contact`, and legal pages.
- Desk: `/account`; one persistent artifact layer carries the same rendered cards from three-to-five-card Set stacks into the expanded Set and focused editing. Desk, focused Set, and focused Artifact share the available center workspace while contextual tools preserve the underlying authored objects. Design promotes the focused object into the precision canvas inside the environment; Generate, Output, and Pipeline dock beside or below the visible scene. `/studio` is a compatibility translator into contextual Desk Design, including exact temporary Studio-document handoffs.
- Account, Creator Pass, Designer Pass, and Profile: `/account`.
- Contributor work is capability-gated inside Desk, Library, and Profile; site-proposal scope is retired.
- Owner operations compose inside Profile; `/owner` is protected compatibility ingress for older callbacks and deep links.
- Agent/MCP entry: `/mcp` with OAuth discovery under `/.well-known/`.

The production domain is [cardforges.com](https://cardforges.com); its current deployed revision and provider health require separate verification.

## Repository authority

A fresh maintainer or agent should be able to understand this revision without prior chat history or Cameron's account-level skills. Read source and docs at the exact revision being examined; `main` is the production branch, while `vercel-preview` is the accumulating development branch. Live provider state and deployment behavior require separate evidence. Start with:

1. `AGENTS.md` for working rules and repo-local workflow authority.
2. [Revision guide](docs/revision-guide.md) for journeys, surface navigation, evidence limits, and how documentation travels to Main.
3. `docs/architecture.md#where-work-lives` to identify the affected owner, tests, and exact documentation sections.
4. Only the routed source and documentation needed for the objective.

For branch roles, CI cadence, accumulated Preview integration, exact-SHA production promotion, provider-migration boundaries, and the final human merge gate, read `ORCHESTRATION.md`.

The [CardForge Google Drive product wiki](https://drive.google.com/file/d/1SagFp1f95MLEp7paLl3RP18apMbXDfzK/view) owns greater cross-branch future direction and founder decisions; its [version roadmap](https://drive.google.com/file/d/149L5wVHbkQDKDF5Ysb8X3AfrKXHiWCFe/view) describes milestone goals and target months, not evidence that they are implemented or released. `docs/product-direction.md` retains the branch-local product and interaction context; `docs/architecture.md` describes this revision's implementation ownership and invariants, subject to source and execution verification. Where future direction differs from this branch, identify the difference rather than rewriting a planned capability as shipped. If the blueprint is unavailable, use this repository's self-contained context and explicitly flag that newer decisions were not checked.

The next intended foundation release is 0.1.0 (in progress), superseding the unreleased 0.0.1 draft. No publication or Main promotion is implied.

PRs, commits, old migrations, audit reports, and provider history are historical evidence, not current product instructions. Development Intelligence owns rebuildable repository topology/semantic analysis plus durable accepted semantic authority in its canonical persistence; CardForge does not store a parallel machine semantic checkpoint. The live `/roadmap` and its Supabase records own publicly presented future/completed status and votes. Shipped work must be marked `shipped` rather than left looking planned.

Cameron may use global Founder-to-Feature or Lean Repository Execution skills in ChatGPT/Codex, but CardForge does not depend on them. The repo-local copies specialize those methods for CardForge and win on CardForge-specific ownership, provider, verification, and documentation rules.

## Quick start

Requirements: Node.js 22.17+ and npm. Use Node.js 24 for parity with CI and Vercel.

```bash
npm install
npm run dev
```

Local development runs at `http://localhost:9002`.

Use affected verification while implementing and the single complete gate on a final candidate:

```bash
npm run verify:focused
npm run verify:full
```

Pass one or more paths after `npm run verify:focused --` to route an explicit slice. `npm run architecture:report` is the opt-in repository-wide architecture analysis; the normal architecture check stays concise.

Current repository-topology and blast-radius audits use Development Intelligence rather than a CardForge-owned parallel graph engine. When the Development Intelligence integration is available, use it for broad structural discovery; use current CardForge source together with DI's revision-bound evidence and accepted semantic state rather than a repository-local graph checkpoint. CardForge-local architecture enforcement remains `npm run architecture:check` / `npm run architecture:report`.

Maintained operational commands:

```bash
npm run health:production
npm run smoke:preview
npm run smoke:hosted
npm run smoke:ui
npm run smoke:scale
npm run pipeline:sync-defaults
npm run brand:export
```

`smoke:preview` is the small representative browser lane, routed by affected owner in Preview and run in full for a Main candidate. `smoke:hosted` is the deployed-site lane for the public entry point, guest Studio opening, and compact-screen navigation. `smoke:ui` adds generated 100/500/1,000-Artifact fixtures, culling and interaction-latency evidence, a repeated Desk/Design cleanup soak, and lazy contextual-bundle observation. `smoke:scale` runs only that generated scale lane. Chromium heap/long-task readings are practical guardrails rather than cross-browser memory certification; browser-loaded chunk markers plus the source-owned `next/dynamic` boundaries prove that Design, Output, Pipeline, and Owner implementations are absent from the initial Desk script set.

Hosted smoke and scheduled production health install only the private `scripts/hosted-verification` npm workspace (Playwright, HTML parsing, and ZIP validation), using the root lockfile. They check an already-deployed app and do not need application/build dependencies or a repeated npm advisory request. Local development, CI's full gate, and browser tests retain the full install and npm's advisory reporting. Keep the workspace's dependency ranges aligned with the root package; infrastructure tests enforce this.

## Source map

- `src/app/`: Next.js routes and HTTP composition.
- `src/domain/`: pure Artifact, Card, Template, Rendering, and Entitlements policy.
- `src/features/app-shell/`: reusable contextual-tool composition, interaction/action runtime, compatibility Studio ingress, and workspace bootstrap.
- `src/features/creator-workbench/`: focused Design/Generate/Output composition over the native Template, generation, Pipeline, billing, and project owners.
- `src/features/desk/`: the spatial Desk owner over Sets and their generalized Artifact projection; cards remain the first shipped specialized Artifact type.
- `src/features/template-editor/`: Template Studio editing, layers, inspector, and template-library commands.
- `src/features/card-generator/`: single/bulk card creation, generated-card editing, validation, and output tools consumed by Studio and Desk.
- `src/features/card-rendering/`: shared card rendering, authored-object previews, and rich-text/vector presentation.
- `src/features/project/`: local workspace state, IndexedDB persistence, recovery, assets, canonical one-Set packages, published-package installation, and provider/local-folder adapters. Client consumers use focused workspace, persistence, package, asset, provider, location, and UI interfaces rather than one aggregate barrel.
- `src/features/storage-management/`: the Library collection surface over personal work, the published catalog, protected Forge Review projections, and source-owned location/default/transfer tools; it does not own those underlying stores.
- `src/features/account/` and `src/features/billing/`: Clerk-backed account access and Stripe-backed product/support billing.
- `src/features/contributor-access/` and `src/features/pipeline/`: Contributor identity/scopes plus Forge Review, voting, publication, attribution, and the shared Library.
- `src/features/studio-documents/`: private account Studio documents and MCP authoring bridge.
- `src/features/marketing/`, `marketing-content`, `marketing-distribution`, `social-publishing`: strategy, content, distribution state, and stateless provider publishing.
- `src/features/public-site/`, `business-identity/`, `legal/`, `contact/`, `roadmap/`, `analytics/`, `experience-settings/`: public/control-plane product owners.
- `src/features/owner/`: owner authorization and lazy composition of feature-owned operational controls.
- `src/infrastructure/`: Clerk, Supabase, HTTP, public URL, and abuse-protection infrastructure.
- `src/shared/`: framework-independent utilities.
- `src/components/ui/`: generic UI primitives.
- `supabase/migrations/`: immutable, forward-only shared-state migrations.
- `data/pipeline-bootstrap/`: importer input only; never a runtime Studio catalog.
- `public/site-fallbacks/`: safe public-page fallback art only.
- `tests/product/unit/`: durable product behavior and data-contract tests.
- `tests/product/workflows/`: focused browser workflow coverage; not a substitute for real signed-in provider checks.
- `tests/infrastructure/`: small, generic repository, architecture, migration, and security guardrails.

Retired root ownership lanes `src/lib/`, `src/store/`, and `src/types/` must not return.

## Storage and publication model

CardForge has three deliberate storage lanes:

- **Browser workspace:** user templates, cards, uploaded project assets, preferences, and portable project files; persisted JSON points to content-addressed IndexedDB Blobs rather than repeating Base64 bytes.
- **Supabase shared state:** owner settings, roadmap/votes, legal/public content, billing ledgers, contributor profiles/submissions/votes, campaign content/media/delivery history, and the shared asset registry.
- **Repository bootstrap/fallback material:** import seeds and public fallback art only.

`cardforge_asset_registry` is the single runtime shared catalog index. Template Studio publishes one immutable structured revision owned by the linked Forge Review submission, with content-addressed WebP media stored once. Published Sets reuse the same Pipeline and registry, pointing at the validated immutable `.cardforge` submission package that also serves import/export and provider transfer; installation creates independent browser identities through the normal project importer. Package v2 has one bounded archive writer: authorized device-file saves stream directly, while browser downloads and complete-body provider boundaries use a size-bounded Blob; the compatibility reader still accepts v1. The registry stores only active revision pointers and routing/discovery metadata rather than cloning authored documents. Generic binary uploads cover media, fonts, and canonical Set packages rather than introducing parallel authoring schemas. Owner deletion removes active registry/submission/vote/storage lineage and keeps a private tombstone so bootstrap cannot recreate it.

The official Standard 52-card deck is the published free starter and the end-to-end hardening fixture. Contributors can withdraw an owned active candidate or retire an owned published exact revision; both preserve immutable history, retirement leaves already installed copies usable, and permanent lineage purge remains Owner-only.

## Agent authoring

ChatGPT/Codex use authenticated `/mcp` tools to create and revise private Studio documents, preview exact CardForge renders, and hand the same document into normal Studio installation or Forge Review. MCP does not own a second template format, renderer, asset store, or publication authority. Clerk owns linked identity; CardForge owns Studio-document authorization and product semantics.

For broad questions such as “where is this capability implemented?”, “what changed structurally?”, or “what is the likely blast radius?”, use Development Intelligence when available, then verify consequential conclusions in current CardForge source.

## Environment

Copy `.env.example` to `.env.local` for local provider testing. Core examples:

```bash
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_APP_URL=http://localhost:9002
```

Use `.env.example` as the complete variable catalog. `SUPABASE_SERVICE_ROLE_KEY` remains a temporary compatibility fallback for deployments not yet rotated to the modern server secret; new setup should use `SUPABASE_SECRET_KEY`.

## Verification posture

Agents normally run focused/affected checks locally. The required GitHub `verify` job is authoritative for the complete deterministic non-browser gate, while the browser job runs affected Preview smoke, changed browser specs, or the full small smoke for Main. Vercel's native successful-deployment event starts a smaller exact-deployment Preview smoke and an immediate production route and starter-catalog smoke; the six-hour production health schedule remains the deeper operational check. Provider-backed auth, owner, billing, email, and protected workflows still require a real signed-in production check on `cardforges.com` when affected.

CI runs Development Intelligence in checkpointless analysis mode pinned to an immutable reviewed commit. The exact CardForge revision must remain fully analyzable, derived semantic candidates must remain factual and non-authoritative, and semantic acceptance/verification is owned by DI's Preview-to-Main review lifecycle rather than by generated files committed to CardForge.

Persistent tests protect durable security/access/billing/destructive-data/migration/rendering/export contracts and known regressions. Do not accumulate tests or abstractions merely to preserve development history.

Extended contributor lanes and native Meta publishing remain separate release gates and default off until their live operating checks in `docs/operations.md` pass.

## Documentation

Follow one chain: **Drive wiki intent → this revision's product/source context → tests and exact-deployment/provider evidence**. Update the existing owner when its facts change; link across that chain rather than maintaining matching plans or status lists in each place. A milestone target, indexed wiki page, or branch name is not a release receipt.

**How a lifecycle is settled.** One at a time, in a fixed order, against four questions: what the user expects, what the software currently does, what the browser or provider physically allows, and what the other surfaces already assume. When one lifecycle is settled, its change is implemented before the next one is opened, so this documentation and the source do not drift apart between passes. Anything not yet settled stays named as unsettled rather than described as working.

### Canonical living truth

- [Google Drive product wiki](https://drive.google.com/file/d/1SagFp1f95MLEp7paLl3RP18apMbXDfzK/view) and [version roadmap](https://drive.google.com/file/d/149L5wVHbkQDKDF5Ysb8X3AfrKXHiWCFe/view): cross-branch product direction, founder decisions, unresolved questions, and milestone targets; not implementation or deployment status.
- `docs/architecture.md`: current shipped ownership, invariants, source-of-truth behavior, the [data flow](docs/architecture.md#data-flow-at-this-revision) between storage lanes, the [constraints](docs/architecture.md#constraints-we-design-against) a proposal is checked against before it is built, and [where work lives](docs/architecture.md#where-work-lives) to route an objective to its owner and tests.
- **Development Intelligence (external):** rebuildable repository topology plus durable accepted semantic/review authority. Its graph evidence is derived from current source and remains distinct from CardForge product intent.
- `docs/product-direction.md`: branch-local product context only, meaning the direction in brief, what this revision offers, the visual system, product constraints, and any decision Drive has superseded. Cross-version direction, surface geography and authority belong to the Drive pages it points at; it is not a second roadmap or a second UX protocol.
- `docs/integrations.md`: provider-native ownership and human journey traces.
- `docs/operations.md`: current release, provider, roadmap, and recovery procedures, including Google Drive and Picker setup and reconnect.
- `docs/risk-register.md`: unresolved or explicitly accepted risks only.

### Routing and supporting references

- [Revision guide](docs/revision-guide.md): human journey/source entry points and explicit limits of the inspected evidence. Read it at the Git revision under review, not automatically on Main.
- `docs/revision-guide.md#verification-lanes-and-testing-rules`: durable testing philosophy and verification-lane ownership.
- **Generated CardForge wiki (DeepWiki):** optional derived navigation. Establish its indexed revision before using it for a current claim; when that revision is unknown or differs from Preview, verify against exact source. Index freshness is not deployment evidence.

Keep these documents current and focused. Completed audits, rollout instructions, migration cutovers, and feature-specific reasoning belong in Git/provider history, not in live docs.
