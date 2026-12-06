# CardForge Operations

Last updated: October 10, 2026

This is the repository runbook for `https://cardforges.com`. It records operational procedures and expected topology, not proof of current provider configuration or deployment. Before consequential actions, verify the exact environment, revision, permissions and provider state. Completed rollout/cutover instructions belong in Git/provider history.

## Production topology

- Vercel deploys `main`; `NEXT_PUBLIC_APP_URL=https://cardforges.com` is canonical.
- `www.cardforges.com` redirects to the apex domain.
- Clerk owns authentication and trusted private account metadata.
- Stripe owns Creator Pass, Designer Pass, support checkout, customers, subscriptions, webhooks, and Billing Portal.
- Supabase owns shared product state, private temporary ChatGPT Studio documents and their normalized artwork, and managed public/protected media; ordinary browser projects remain local and durable provider projects remain provider-owned.
- Resend owns transactional email delivery.
- GA4, PostHog, and Search Console own analytics/search records.
- Meta owns Facebook/Instagram authorization and provider posts; CardForge owns marketing approval/scheduling/delivery history.

Secrets stay in Vercel or their owning provider. Profile owner operations may report readiness/identifiers but never raw credentials.

## Required environment groups

Use `.env.example` as the complete catalog.

- Core: `NEXT_PUBLIC_APP_URL`, Clerk keys, `SUPABASE_URL`, and `SUPABASE_SECRET_KEY`. `SUPABASE_SERVICE_ROLE_KEY` is a temporary compatibility fallback only.
- Billing: Stripe secret/webhook keys, Creator Pass and Designer Pass Prices, support Prices/currency/portal configuration.
- Email: `RESEND_API_KEY`, `CARDFORGE_EMAIL_FROM`, `CARDFORGE_EMAIL_REPLY_TO`.
- Access: one canonical `CARDFORGE_OWNER_ACCOUNT_EMAILS` identity plus contributor/paid allowlists where still intentionally used.
- Analytics: public enable/measurement values plus server-only GA/Search Console/PostHog reporting credentials.
- Social: Meta app/configuration/Graph version, token-encryption key, dispatch secret, and publishing flag.
- OpenAI plugin verification: `OPENAI_APPS_CHALLENGE_TOKEN` only while OpenAI is verifying the production domain.

## Development and release cadence

GitHub is the source/CI workspace. Agents run focused/affected checks locally; the required GitHub `verify` job is authoritative for the full deterministic repository gate. Vercel Preview is hosted integration proof, not a compile loop. Batch related work into coherent commits and avoid no-op/test-only pushes merely to retrigger provider status.

Repository documents travel with source in the normal Preview-to-Main merge; they are not automatically rewritten or re-verified when the branch changes. Before requesting approval of the exact Preview candidate, review the relevant journey and architecture claims, configuration-dependent wording, source links, known limitations and future-direction differences. If documentation or any other change alters the approved candidate, request approval of the new SHA. Verify the resulting Main revision separately if conflict resolution or merge changes alter the tree; a merge does not prove deployment or provider state. See the [revision guide](revision-guide.md#how-documentation-travels-to-main) for the full documentation handoff.

### Preview lane

`main` is the only production branch. Ordinary work uses one feature/objective branch and a PR into the accumulated `vercel-preview` integration branch; ordinary feature branches do not deploy automatically. Integrate an exact-head, CI-verified feature PR into `vercel-preview` through GitHub, preserving merge history. An eligible Preview branch update triggers the native Vercel deployment and the staging Supabase migration integration. Do not reset `vercel-preview` as a disposable deployment pointer. The stable review hostname is registered in Vercel Project Settings → Domains with an explicit Preview binding to Git branch `vercel-preview`, no redirect, and no custom environment. Vercel owns automatic assignment of that domain to successful branch deployments:

`https://card-forge-git-vercel-preview-pyralis-projects.vercel.app`

Preserve this explicit branch-domain binding rather than relying only on the generated branch alias or repeatedly assigning a deployment by hand. Keep the hostname unchanged because Preview provider origins and callbacks use it. A routing repair must preserve this branch binding and leave production domains unchanged; verify automatic assignment on a subsequent native Preview deployment before calling the repair complete.

The stable URL is intended to be publicly reachable for testers without Vercel sign-in, with CardForge/Clerk enforcing private data and operation permissions just as in Production. Verify current provider settings rather than assuming this intended access is already configured. Prefer the narrowest supported setting for this hostname; inspect scope, cost and rollback before applying it. Other deployment URLs may remain protected. The exact-deployment smoke uses the existing GitHub `VERCEL_AUTOMATION_BYPASS_SECRET` where required; separately verify stable-hostname public access without that bypass. Stripe retains its existing provider-managed webhook bypass until its delivery path is deliberately verified and changed. Never copy either bypass value into Git, chat, logs, packages, or another environment.

Vercel's Git integration must emit `vercel.deployment.success` repository-dispatch events. The deployment workflow accepts only project `card-forge`, Preview branch `vercel-preview`, or Production branch `main`, then checks out the exact payload SHA. Preview tests the exact payload URL; Production tests the canonical public domain immediately after the successful `main` deployment. No `VERCEL_TOKEN`, duplicate deployment, polling loop, or CardForge deployment ledger is required. The workflow also has an explicit manual trigger for one-time setup verification before the repository-dispatch file reaches `main`.

Preview provider ownership:

- Vercel project: `card-forge`, Preview environment scoped to `vercel-preview`.
- Supabase project: `Card Forge Staging`, project ref `mjdugheniazuiqoefnnb`; the official GitHub integration applies migrations from `vercel-preview`.
- Clerk: development instance; use the existing real owner/developer account for authenticated acceptance.
- Stripe: sandbox account, Creator Price `price_1U7nTi9l4G37K6th7Amjpayw`, Designer Price `price_1U7oS19l4G37K6thK4ncrkkA`, and webhook `we_1U7nfP9l4G37K6thc6b6VJYR`.
- Google Drive: the recorded configuration uses `CardForge Connected Storage Preview` OAuth Web client and a branch-only token-encryption key. Picker-key topology is unresolved: this runbook previously described a shared key for Preview/production while [integrations](integrations.md#preview-environment-boundary) described separate keys. Verify actual key identity, API/origin restrictions and provider configuration before relying on either description or changing access.
- GitHub: public `pyralisxc/CardForge`; the active `Updates` ruleset protects `main` with PRs, resolved threads, strict `verify`, deletion protection, and force-push protection.

### Staging SQL and infrastructure development

Under the standing authority in `ORCHESTRATION.md`, an already-authorized development objective may use routine local/Preview/Staging SQL without a new founder confirmation for every statement. Check the **actual** connection target before writing: Staging is `mjdugheniazuiqoefnnb`, not the Production project. Bound affected tables/rows and preserve a recoverable path. Use transactions with final `ROLLBACK` and zero-residual verification for SQL fixtures; use scoped readback/compensation for recoverable Staging test-data changes. Unknown or expired write/confirmation results require native reconciliation before a retry, not a second execution by assumption.

For persistent schema changes, make a new forward-only migration on a feature PR, let the existing `vercel-preview` Supabase integration apply it once, and verify the database state. Do not create an ad hoc permanent Staging schema change or a second migration runner. Protected library/catalog records, publication and lineage, immutable ledgers, Supabase Storage objects, account grants, and other privileged workflows retain their owning APIs and explicit irreversible/permission-expanding approval boundaries. This standing authorization does not authorize Production writes/migrations or Main promotion, broad reset/truncate, cross-project mutations, new cost-bearing resources, permission expansion/RLS bypass, or changes to credentials or billing.

For agents that need native Staging SQL, configure a **separate**, project-scoped Supabase MCP connection through the client's supported custom-server and user-controlled sign-in flow:

```text
https://mcp.supabase.com/mcp?project_ref=mjdugheniazuiqoefnnb&skip_elicitations=execute_sql
```

Supabase's [MCP configuration](https://supabase.com/docs/guides/ai-tools/mcp) supports `project_ref` and `skip_elicitations`. This URL intentionally skips only the extra form prompt for `execute_sql`; it omits `apply_migration` because persistent schema changes must use a new forward-only migration in a feature PR and the existing Preview integration, not an ad hoc MCP migration. Skipping the form does **not** skip client tool approval, OAuth, database permissions, RLS, or operational safety. Keep the existing general/Production connection unchanged and never store tokens in Git. This URL is a recommended connection configuration, **not proof that a separate connection has been installed**. Before its first write, verify effective project identity with a read-only project/migration query; do not execute destructive SQL merely to test whether a confirmation appears. If the client still requires a user interaction, use the native prompt rather than a workaround.

The former reusable QA accounts are retired; do not recreate them. For authenticated Preview acceptance, use the existing **Owner** account only for Owner-only workflows and the designated **Free** account for ordinary signed-in creator workflows. These are separate Clerk Development identities; Production sign-in does not establish a Preview session. Use the approved private project account mapping; do not publish account addresses in this repository. If an already-signed-in Google account clearly matches the intended authorized role, reuse it through **Continue with Google**. If the match is ambiguous or a provider requires the user's action, ask for that step. After sign-in, verify the selected identity, role and Preview environment before private work. Browser sign-in does not create an account, change roles or grant Google Drive access.

Google's dedicated Preview OAuth client authorizes the stable Preview origin and its `/api/project-sources/google-drive/callback` redirect. The Google app is in Testing, so the selected Google account must also be an allowed test user. Google limits refresh tokens for this external Testing app's Drive grant to seven days; reconnect through the native flow when required ([OAuth app states](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)). A disconnected Drive account does not imply that Preview OAuth is unsupported. CardForge Clerk sign-in and Drive consent are separate boundaries; Vercel dashboard authentication is provider administration, not a required tester sign-in. Changing the Google app's publishing status affects its clients and is a separate provider decision.

For an authorized Preview Drive reconnect, the dedicated Google OAuth app may show an unverified-app notice while in Testing. Verify the stable Preview origin, app, intended test account and requested scopes before continuing. The notice does not itself grant consent: the user completes any required warning or consent step. Stop for an unexpected app, account or scope, or an actual provider denial; verify the connection after the user returns.

No password, verification secret, API key, OAuth token, or bypass value belongs in the repository. Use Clerk's provider-defined development testing path and the provider dashboards when a fresh authenticated browser session is required.

### Preview developer plugin acceptance

CardForge has **two plugin products**, with four intended environment-distinct connections:

- Production Studio: `https://cardforges.com/mcp` — public submission/release has its own review gate.
- Production Owner: `https://cardforges.com/mcp/owner` — private, server-authorized Owner only.
- Preview Studio: `https://card-forge-git-vercel-preview-pyralis-projects.vercel.app/mcp` — unpublished developer installation, Staging providers only.
- Preview Owner: `https://card-forge-git-vercel-preview-pyralis-projects.vercel.app/mcp/owner` — unpublished developer installation, server-authorized Owner testing, Staging only.

Developer/private plugin means unpublished distribution through developer settings, not a hidden website or MCP endpoint. Preview is the accessible live testing environment and should mirror Production's user-facing sign-in, consent and role checks with isolated accounts/data.

Preview connections are **a target to verify, not an installed/connected claim**. Confirm the actual endpoint and authority of the existing `CardForge Studio Preview Test` app before trusting its name. If Vercel intercepts requests before Clerk, reconcile the hosting setting with this access contract. Do not add a tunnel, proxy, extra host or separate MCP deployment without a demonstrated unmet requirement. Native browser testing is useful evidence but does not prove persistent plugin connectivity.

For a Work agent, prove signed-out failure, actual environment identity, Studio Free/Contributor scopes, Owner role rejection, staging catalog reads, revision conflicts and one explicitly approved staging-only write/readback before claiming operational parity. Git Main, Production Supabase and public publication are not authorized by this testing gate. Work item #444 owns the connection bridge; Owner #407, Studio public #408 and first-party fonts #377 keep their own domain gates.

Build both unpublished developer variants with `npm run plugin:package:preview`. Outputs are `dist/plugins/cardforge-studio-preview-<canonical-version>.zip` and `dist/plugins/cardforge-owner-preview-<canonical-version>.zip`. The builder reads only the canonical product allowlists, preserves Studio skill bytes and production sources, pins the two stable Preview paths, rejects connection overrides/credentials, and uses deterministic archive metadata. Archives contain one named plugin directory with portable root `plugin.json` and `mcp.json`, canonical Studio skills, and a synchronized legacy Codex overlay. The portable connection uses Streamable HTTP; unpublished listing subtitles fit the host's 30-character limit. Versioning follows the canonical product; do not maintain another Preview source tree. These outputs are preparation artifacts, not an installation receipt. Production package commands and public submission remain separate.

ChatGPT host support is a separate acceptance gate. Imported archives declaring `mcp.json` or `.mcp.json` are desktop-only, including remote HTTPS servers; accepting and installing an archive does not connect its tools in Work on the web. For web testing, use Plugins → Add → Add custom MCP server with the exact Preview endpoint and OAuth, then bind the resulting app to the canonical skill package when supported. Do not substitute the older app based on its display name. See [OpenAI plugin management](https://learn.chatgpt.com/docs/enterprise/plugin-management#desktop-only-plugins) and [the custom MCP quickstart](https://developers.openai.com/plugins/quickstart).

Check the discovered client registration method before creating the web connection. If the Development issuer advertises neither CIMD support nor a registration endpoint, ChatGPT requires a user-defined OAuth client registered for its displayed callback URL. Keep any client secret out of packages and repository files. Do not enable general client registration merely to make the form proceed. Record discovery separately from completed user sign-in, consent, tool availability, and Staging readback.

Verify the native access path before claiming installation acceptance:

1. Open the stable Preview without a Vercel session or bypass. Intended public pages must load; sign into the CardForge Clerk Development instance for protected account workflows. Reuse an already-signed-in Google account only when it matches the intended role; the user completes any required sign-in or consent. A browser cookie does not authorize remote MCP transport.
2. Check both Preview MCP paths and OAuth discovery with the supported MCP client. Require CardForge/Clerk authentication metadata or challenges rather than Vercel HTML/login redirection, then complete Development OAuth consent. Confirm the server's environment and authenticated account.
3. Save each canonical-derived package through the supported developer/private plugin creation flow, without public submission, and connect through user-controlled sign-in/consent. Verify endpoint binding, Staging identity and same-account catalog reads before writes. Reconcile a production-bound app only through an explicit user action.
4. Exercise Studio generation/revision/render/export and available Owner read/refresh/revision-safe operations. Read a small approved Staging write back in the browser, restore temporary Owner values, and prove stale-revision rejection, signed-out challenges, non-Owner/non-Contributor denials and changed-account/reconnect isolation. Public catalogs must not leak private account data. Keep publication, billing and destructive operations within their own gates.

Vercel offers project protection and domain-specific Deployment Protection Exceptions. Inspect current official guidance and the actual account UI before choosing the smallest native setting; a domain exception can retain protection on other URLs but may carry a paid requirement. Do not enable a paid add-on or widen the scope to Production/unrelated deployments without a separate owner decision. Keep protected sourcemaps and server-side CardForge permissions. If a browser confirmation is required, stage the exact change and explain its scope before submission. Roll back a domain exception by removing that exact hostname, then verify the Vercel gate returns; removal does not revoke Clerk grants or undo Staging writes.

Before any merge into `main`, the agent must send Cameron the exact candidate SHA, scope, verification and remaining risks, then wait for explicit approval. Accumulated feature releases use the stable Preview link. Isolated Main-based maintenance follows [the separate maintenance lane](../ORCHESTRATION.md#main-maintenance-lane), with its own hosted candidate evidence when needed rather than presenting accumulated Preview as its candidate. A READY Vercel deployment does not authorize a merge.

Accumulated Preview and release sequence:

1. Implement one coherent objective on a feature branch with focused checks. Remove temporary tests/fixtures unless they protect a durable guarantee.
2. Open a PR targeting `vercel-preview` and require the exact-head GitHub `verify` job (`npm run verify:full`) and other affected checks. Run the full gate locally only for high-risk work or a local/CI discrepancy.
3. Merge the verified feature PR into `vercel-preview`. Preserve ancestry and the integrated Preview history; do not reset/force-move that branch to the feature head.
4. Verify any new staging migrations and affected provider behavior. For a meaningful hosted change, require Vercel Preview READY and the automated `preview-smoke` result for the integrated SHA; exercise only changed signed-in journeys automation cannot prove.
5. Continue accumulating coherent feature PRs until the next product checkpoint is saturated. Do not merge individual feature PRs directly into production or declare a Preview build a production release.
6. Freeze an exact Preview SHA and prepare one Preview-to-`main` release PR. Reconcile the complete delta, any current-`main` divergence, ordered production migrations, and required CI/provider gates against that exact candidate.
7. Send Cameron the stable Preview link, candidate SHA, substantive review scope, and remaining risks. Wait for explicit approval of that exact candidate; any change to the candidate SHA, including documentation-only changes, requires approval of the new SHA before release.
8. Apply production migrations before the release merge only when the exact change is additive and current production runtime remains compatible; otherwise sequence the migration and code rollout separately under their owner/provider gate.
9. Merge the approved release PR through GitHub without bypassing `main` safety. Require Vercel Production READY and immediate `production-smoke` for the resulting merge commit; the six-hour `Production health` schedule continues.
10. Apply destructive schema contraction only after compatible production runtime is READY and provider postflight confirms retired records/objects are empty. Split runtime retirement from contraction if the order cannot be guaranteed.
11. Perform the smallest real signed-in production check needed for auth/Owner/Contributor/billing/provider changes.

Cloud Set Mirror retirement is complete. The recorded retirement identified the remaining content as owner-approved test data; migration `20260827063958` required empty mirror rows and Studio lineage before removing the schema. Production postflight confirms the table, lineage columns, and dedicated Storage bucket are absent. Keep the historical release and deletion evidence in Git/provider history; there is no outstanding mirror migration or backup service to restore.

The immutable historical chain still creates the now-retired `cardforge-cloud-set-assets` bucket when provisioning a fresh Supabase project. Provisioning postflight must verify that bucket is empty and delete it through the native Storage API; do not mutate Supabase-owned `storage.*` tables from a database migration.

Rollback application behavior with a forward code fix or existing feature gate. Never delete migrations, ledgers, votes, campaign history, delivery history, or financial records to simulate rollback.

### Versioned releases and plugin assets

The accepted distribution model uses GitHub Releases, not a third hosted environment or a new package registry. After an approved release reaches Main and the applicable production postflight passes, tag the exact released Main commit `vX.Y.Z` and publish release notes covering changes, migrations, compatibility and known limitations. A reviewed Preview SHA and the resulting Main merge commit are distinct identities; record the released commit. Patch releases may maintain the current version while Preview develops the next milestone. Do not move an existing version tag or overwrite its published binary; ship a new version.

Build authorized production plugin ZIPs from that exact tag using the existing allowlisted packager. Attach versioned ZIPs and SHA-256 checksums to the release, and identify each plugin's canonical manifest version and supported hosted service/client compatibility in the notes. Plugin versions are independent of the app release: do not renumber them merely to match an app tag, reuse an existing plugin version for changed package bytes, or regenerate a retained release from today's source. A ZIP pins its manifest and skill bytes, not the live MCP backend; installation and host/provider acceptance remain separate gates.

Current packaging uploads expiring GitHub Actions artifacts; it does not publish GitHub Release assets. The release model above is intended procedure, not a claim that publication automation has been implemented. GitHub Packages is unnecessary for ZIP distribution unless a native package-manager consumer later requires it. Existing website download paths remain unchanged until deliberately migrated. Only explicitly authorized public assets belong on a public release; unpublished Preview variants and gated Owner materials retain their own distribution boundaries. Never include credentials, connection overrides or bypass material.

### Preview acceptance and reset

Use clearly named `QA Preview` fixtures and prove only the boundaries affected by the candidate:

1. Signed-out protected routes and MCP fail closed.
2. Free, Creator, and Designer accounts resolve the expected plan and temporary-work/MCP boundary.
3. The active contributor creates and submits one representative asset or campaign package; the owner reviews it through the owning workflow.
4. Preview MCP completes one revision-safe temporary-document or connected-project journey through Clerk OAuth, including one invalid or stale request when that boundary changed.
5. Stripe sandbox webhook delivery returns HTTP 200 and produces one idempotent staging ledger result when billing changed.
6. Supabase migrations, grants/RLS, and relevant advisors pass in the staging project when persistence changed.
7. Google Drive connects through the dedicated Preview OAuth client, returns to the exact initiating Library scope on success/cancel/error with OAuth cookies cleared, creates and reopens one `QA Preview` project, rejects one stale revision, and disconnects without deleting the Drive file when connected storage changed.
8. Stripe Billing Portal returns to the exact initiating Profile utility/query/hash after provider exit; an unsafe external return value falls back to Profile billing.

Reset through the owning product/provider path:

- Cancel, reject, or archive active contributor fixtures through their owning Library/Profile workflow or Profile owner operations so audit history remains truthful; never delete retained proposal history, campaign, vote, billing, or owner-activity rows with ad hoc SQL.
- Remove temporary assistant drafts through Account Library. Browser-local Sets and provider-owned projects remain independent.
- Cancel or change test subscriptions only in Stripe sandbox/Portal; retain CardForge billing ledgers as idempotency evidence.
- Remove temporary assistant drafts through their revision-safe MCP tools or allow the staging retention lifecycle to expire them.
- Preserve existing real account profiles. Re-provisioning the staging project is destructive and requires explicit approval.

### Solo-maintainer branch rule

While `@pyralisxc` is the only trusted code owner, requiring an independent approval would deadlock releases because a PR author cannot approve their own change. Keep resolved review threads, GitHub `verify`, exact-candidate evidence under the applicable release lane, and the relevant live workflow proof mandatory. Accumulated feature releases require a READY exact-SHA Vercel Preview; Main maintenance follows the separate lane rather than an unrelated Preview deployment. Require one independent approval when a second trusted reviewer joins.

## Supabase migration and security procedure

Migration files are immutable after creation. Every schema change is a new forward migration.

For a new migration:

1. Compare the live production migration tail and inspect affected tables/functions/RLS/grants.
2. Review failure safety, idempotency, and rollback. Multi-table transitions should be one database transaction/function or have explicit compensation.
3. Apply the reviewed Staging migration once through the authorized Preview integration (no separate per-statement founder approval); any Production application remains subject to the exact release/owner gate and rollout ordering.
4. Verify expected schema/object counts and privileged access; browser roles must not gain service-only access.
5. Run Supabase security/performance advisors and address relevant warnings/errors.
6. Record provider-applied version/evidence in the PR/release record. Never rewrite historical migration files merely to align provider timestamps.

If Supabase Preview reports a remote migration version that is absent from the repository, first verify that its stored name and statements exactly match the immutable repository migration. Repair only the staging migration-ledger version to the repository filename, then let the GitHub integration apply the remaining chain. Do not rerun the already-applied SQL or rename the committed migration.

The runtime and Pipeline importer prefer `SUPABASE_SECRET_KEY` and use server-only auth settings (`persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`).

## Operator identity

`business-identity` plus the live Supabase singleton own CardForge's canonical operator record. Stripe, Resend, Clerk, Vercel, domain/DNS, GitHub, Search Console, structured data, public copy, and legal publications must agree with that identity.

Changing the operator is a legal/operational migration, not a display edit. Require explicit transfer confirmation and inventory every provider-owned identity/contract before changing it.

## Owner operations

Use Profile > Owner operations for cross-product work through three protected groups: Overview, Growth & People, and Governance. `/owner` only translates historical links and provider callbacks into that Profile tool. Owner composes feature-owned controls; it is not a second persistence/configuration owner.

- Overview > Integrations: provider inventory/readiness without secrets.
- Growth & People: current Clerk accounts plus retained contributor profile/scopes/history.
- Library → Campaigns: strategy, approval, destination connection, scheduling, distribution, and results for campaign packages.
- Public pages: constrained composition/navigation/SEO/experience settings, canonical copy and managed media publish contextually for a server-confirmed Owner. New first-party pages stay out of public routing and client props until explicitly made public; product/provider/legal routes remain native. A page path change removes its old address, so review the destination before publication.
- Roadmap: rules and exact item status changes publish from owner-only controls on `/roadmap`; Profile's read-only summary links there instead of rehosting the Roadmap workspace.
- Library → Pipeline: complete shared registry, exact revisions, Contributor withdrawal/retirement, Owner publication/purge authority, Content Health, Forge Review, and Design destination map.
- Governance: append-only owner history and legal/versioned operations.

Deleted provider identities are history, not active users. Retired aliases remain only to display historical attribution accurately.

## Roadmap and voting hygiene

The live `/roadmap` and Supabase `cardforge_roadmap_items` / `cardforge_roadmap_votes` are authoritative.

- The [Confluence version roadmap](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/1966082) owns the greater milestone direction and target months; live roadmap items communicate public status. Target months are plans, not evidence of implementation, a provider commitment, or a production release. Check the live item, exact revision and deployed behavior separately.
- A version milestone describes a coherent group of work. Do not mark the entire version shipped merely because one feature PR merged; update its status when the milestone's actual release is verified. Patch releases may be planned alongside work on the next milestone, but the isolation and Preview review path for a patch while Preview is ahead still require verification; do not infer approval for a direct-to-Main shortcut.
- Mark a legitimate official capability `shipped` as soon as production has the described behavior. Shipped items remain visible as completed history and keep their votes.
- Use `in_progress` or `testing` only for active unfinished work.
- Do not leave completed features in future months merely because their original target date was later.
- Delete only mistaken/duplicate items when retaining history adds no value.
- User suggestions may be archived by the configured negative-signal rule; normal completed official records should not be deleted just to make the list shorter.
- Provider/ROI checkpoints remain planned until the actual provider plan/capability is verified live; do not infer a paid plan from code alone.

When completing a feature PR, check whether its roadmap row now needs `shipped` status. This keeps the roadmap usable without depending on chat history.

## Analytics privacy checks

Analytics is opt-in and organic-only. GA Enhanced Measurement/advertising signals and PostHog autocapture/session replay/heatmaps/person profiles remain disabled.

After analytics/privacy/domain changes:

- decline consent and verify no GA/PostHog browser collection;
- accept and verify only allow-listed sanitized events/properties;
- verify no private route content, names, emails, or returned identifiers enter analytics;
- verify Search Console remains independent;
- disable browser collection with `NEXT_PUBLIC_CARDFORGE_ANALYTICS_ENABLED=false` for rollback rather than reverting to a replay-capable build.

## Marketing, contributors, and Meta

`CARDFORGE_EXTENDED_CONTRIBUTIONS_ENABLED` and `CARDFORGE_META_PUBLISHING_ENABLED` are independent and default false. Owner approval remains mandatory.

For Pipeline/catalog changes, apply required forward migrations before a bundle that depends on them, run `npm run pipeline:sync-defaults`, verify expected registry destinations/tiers, then deploy. Never restore retired asset categories or deleted/tombstoned assets as rollback.

Before enabling extended contributors, verify protected source storage, approved-only public derivatives, canonical media/attachment relationships, private preview authorization, owner-only approval/provider mutations, current legal publications, and scoped contributor grants.

Before enabling native Meta publishing:

Deploy the `marketing_delivery_approved_revision` migration before application code that reads `approved_campaign_version`. Existing jobs deliberately retain NULL because their historical approval revision cannot be inferred. Review and replace those jobs through an explicit owner flow before enablement; do not backfill them from today's campaign. A claimed job must still match its captured approved campaign version and destination. Finalization is conditional on its live claim token; a lost provider receipt or a failed post-send database write requires reconciliation and must not be retried as a new publication.

1. Verify the reviewed Meta Business app/Login for Business configuration and exact callback URI.
2. Configure only required Page/Instagram publishing scopes and the intended Page/account.
3. Store Meta/encryption/dispatcher secrets server-side with publishing disabled.
4. Connect the intended owned account through Library > Campaigns and verify only safe metadata reaches clients.
5. Configure the scheduled dispatcher secret outside browser-visible configuration.
6. Publish one harmless approved Facebook item, then one Instagram item if used; verify exactly one delivery/provider post mapping each and retry-safe failures.
7. Keep communities/manual destinations manual.

Rollback native provider calls by setting `CARDFORGE_META_PUBLISHING_ENABLED=false`; preserve schedules/history.

## Authenticated production smoke

The former reusable QA accounts were retired. Do not recreate them for generic coverage. For auth, billing, entitlement, provider-domain, owner/contributor, or protected-recovery changes, use the real signed-in owner/contributor account and verify only the affected path.

`npm run smoke:preview` is the small CI browser smoke, selected by affected owner for Preview; changed browser specifications also run in full. `npm run smoke:ui` is the broader opt-in lane. Neither proves a real Clerk/Stripe/provider session.

## ChatGPT plugin publication

### Repeatable owned plugin packaging gate

Classify each owned distribution before applying requirements: public MCP app, private role-restricted MCP app, skills-only plugin or server-only connector. Do not impose public MCP submission/video/test-case fields on skills-only or private-only packages. Never alter third-party installed plugins as part of this gate.

For CardForge runtime ZIPs, keep one canonical manifest/skills source and the existing allowlisted deterministic builder. Validate the exact product/version/environment and endpoint, host-specific portable/Codex projections, bounded listing text and HTTPS URLs, real square PNG brand assets, no source/tests/secrets/environment files, stable checksums, and exact retained-history identity. Make current-version human instructions/review evidence available separately through the existing download authorization (never inside the runtime ZIP). Studio public MCP review requires its generated 5+3 manifest subset and 5+5 full human case packet; keep Not run until executed and leave video/portal credentials to the publisher. Owner remains Owner-only and is not silently publicly submitted. Every change to package bytes uses a new proposed version and normal Preview CI/inspection/review; building or installing does not create an entitlement, release, or portal submission. No new release system or test framework is established.


The packaged integration is `plugins/cardforge-studio`, authored by Cameron Locke, and connects to `https://cardforges.com/mcp`. Public plan names, pricing copy, feature lines, visibility, and MCP capacity targets remain Profile owner-operation content; the plugin must not introduce a parallel tier catalog or access toggle.

`plugins/cardforge-studio/SUBMISSION.md` retains maintained publisher facts and review instructions; `plugins/cardforge-studio/REVIEW_CASES.json` is the canonical versioned source for five positive and five negative human cases. The existing shared ZIP builder embeds exactly five positive/three negative initial MCP review cases into portable/Codex metadata; the human review packet (all 5+5, explicit Not run evidence) downloads next to the current Studio ZIP through the existing role-checked route. No demo URL, reviewer credentials, commerce facts or public publication is presumed. Reviewer credentials and the OpenAI challenge token must never be committed.

Assistant draft retention is also controlled by the plan records in Profile owner operations. Defaults are Free 12 hours, Creator 24 hours, and Designer/owner/contributor 48 hours. A document open or update refreshes activity; Account listing does not. Expiration and manual deletion use a 24-hour recoverable trash window.

### Staging collaboration contention and capacity proof

Use the existing isolated Studio Preview connection and an explicitly disposable working document; do not create accounts, credentials, plan changes or Production traffic to manufacture a load test. Read the current document, stable ids and generation contract first. Preserve an exact authored-content baseline separately from operation receipts and lifecycle timestamps.

For a bounded atomicity probe, submit distinct operation ids against the same expected revision concurrently, changing only one fictional test field. Exactly one differing mutation may commit; the other stale writers must report a revision conflict without changing work. Read the winner and its operation receipt, then restore the original field through the native command with the winning revision. Verify the final authored document equals the baseline. Do not retry rejected contenders with fresh revisions: that tests a different scenario and overwrites the winner.

This probe demonstrates compare-and-set behavior, not simultaneous provider throughput or an enrollment guarantee. Connector call durations can include transport serialization. A broader capacity exercise needs an explicitly chosen cohort/concurrency envelope, representative document/artwork distributions and retention windows, and measured provider headroom. Keep account-level telemetry and nonpublic provider metrics private unless separately authorized for publication; never infer Production headroom from Staging or turn planning targets into quotas.

Production cleanup is owned by Supabase Cron and the `purge-assistant-drafts` Edge Function. Vault must contain `project_url` and an active `publishable_key`; the retention migration generates a separate random `assistant_draft_retention_cron_secret`. Never place the service-role key in Cron SQL. Schedule the function every 15 minutes with `pg_cron` + `pg_net` following Supabase's scheduled-functions pattern. Supabase's `apikey` header identifies the project, while the dedicated `X-CardForge-Cron-Secret` is the function's custom authorization and must be validated before maintenance begins. Verify one scheduled invocation reports `expired`, `claimed`, `purged`, and `failed`, then confirm the Cron job exists by name and the function remains custom-authenticated. Storage objects must be removed through the Storage API before the corresponding row is finalized.

Pipeline revision cleanup uses the separate `purge-pipeline-revisions` function and `pipeline_revision_retention_cron_secret`. Its migration deliberately creates the authorization secret but does not schedule the worker. Before enabling a schedule, deploy it to Staging, create one disposable never-published fixture with an isolated Storage path, let it become purge-eligible, invoke the function with the Vault secret, and prove that the object is removed before the row. Also prove a current registry pointer, a previously published revision, a retention-held revision, and a referenced revision cannot be claimed. Only after that controlled proof may Staging receive a schedule; repeat the exact-head migration and smoke evidence before separately scheduling Production.

**Purge uncertainty is not retry permission.** The [revision purge processor](../supabase/functions/purge-pipeline-revisions/processor.ts) retains its committed claim after Storage errors, unconfirmed finalization or other failure: Storage may already have acted. Do not release/reissue the claim, treat lease expiry as revoking an old worker's authority, or report the revision purged without confirmed finalization. Inspect the exact claim and Storage/database outcomes for reconciliation; do not substitute an automatic retry/reset procedure. Device-copy removal, provider Trash/Restore, reversible revision recovery and whole-lineage Owner purge retain their separate native owners.

For a development-beta release:

1. Complete the normal exact-head Preview and migration sequence, including the private Studio artwork bucket.
2. Verify MCP discovery/OAuth against the real signed-in owner/contributor account and confirm signed-out requests fail closed.
3. In the MCP Inspector, confirm every tool exposes an input schema, output schema, and accurate annotations; confirm `skills/list`, `skills/get`, and each listed `resources/read` digest resolve.
4. Call every tool with one representative request and at least one invalid request, including signed-out/private-data failure paths.
5. Connect the production MCP URL through ChatGPT Developer Mode and exercise Template creation, one-card and bulk copy/artwork upserts, explicit artwork diagnostics, exact-revision Studio handoff, and connected-project list/checkout/commit when that provider boundary changed.
6. Confirm image generation returns standalone artwork to CardForge assembly rather than flattened finished-card images.
7. Submit CardForge Studio as a stable, complete plugin rather than a trial/demo. Capacity figures may remain explicitly labeled current beta planning targets. Until directory publication completes, public site copy may truthfully state that plugin review/availability is still in progress without describing the submitted plugin itself as incomplete.

When OpenAI supplies a domain challenge, set `OPENAI_APPS_CHALLENGE_TOKEN` in the production Vercel environment, redeploy, and confirm `/.well-known/openai-apps-challenge` returns only the exact token as plain text. Remove or rotate the value after verification if OpenAI's current portal guidance permits it.

## Billing reconciliation

Stripe remains authoritative. `product_access` and voluntary `creator_support` are separate purposes; support must never grant product entitlement.

Configure Stripe's Billing Portal to allow an existing Creator or Designer subscriber to switch between the two approved recurring products. Free accounts start hosted Checkout with a server-selected Price; existing subscribers use the Portal so CardForge never creates parallel active subscriptions as an upgrade mechanism. The Portal API route supplies the exact server-sanitized local Profile return to Stripe; never add a client-trusted absolute return URL.

From Owner billing tools, reconcile current subscription state and record `checked`, `repaired`, `unchanged`, `missingClerkUser`, `ledgerCreated`, and `missingLedger`. Require `missingLedger` to be zero and investigate missing Clerk users before manually changing entitlement.

For webhook proof, use **Stripe Workbench -> Webhooks** and resend an existing event when appropriate. Require HTTP 200, durable idempotent processing, one expected ledger/event record, and no unintended entitlement change. Do not alter a real subscription merely to manufacture test evidence.

Safe support rollback disables/removes support checkout configuration while retaining purpose-aware webhook/ledger code. Never deploy an older webhook that cannot distinguish support from product access.

## Maintained commands

- `npm run verify:focused`: discover and run focused tests for the current Git diff or explicit paths; it also runs the changed-file architecture check when an ownership boundary is affected.
- `npm run verify:full`: canonical complete non-browser repository gate for the final candidate and CI.
- `npm run architecture:report`: on-demand dependency-gravity, public-interface, and oversized-file analysis. Normal architecture enforcement is concise.
- `npm run health:production`: canonical non-mutating production route, product, and provider health. Add `-- --category=route`, `catalog`, `product`, or `provider` to isolate a lane. Immediate post-deploy checks use `deployment` for routes plus catalog shape and free starter discovery in both Sets and Pipeline; these checks use native fetch without installing packages. Product health also downloads and validates the official 52-card starter package. Provider health distinguishes an unavailable catalog from an empty collection and verifies Stripe/Clerk readiness and truthful anonymous Drive authentication classification. Publication changes additionally run `supabase/tests/pipeline_publication.sql` inside a rolled-back staging transaction after the candidate migration.
- `npm run smoke:preview`: small representative browser smoke; Preview CI routes affected owners, while Main candidates run all smoke cases.
- `npm run smoke:hosted`: exact-deployment signed-out smoke for the public entry point, guest Studio opening, and compact-screen navigation; requires `CARDFORGE_E2E_BASE_URL` and the Vercel bypass secret when the deployment is protected.
- `npm run smoke:ui`: extended mocked browser/accessibility, scale, and soak regression.
- `npm run pipeline:sync-defaults`: import missing bootstrap assets into the reviewed Pipeline without overwriting decisions/tombstones.
- `npm run brand:export`: synchronize canonical brand sources and regenerate ignored derivatives.

## Manual release checks

Use only checks relevant to the release:

- changed public workflow on exact Preview at desktop/mobile, then once on merged production;
- apex/`www`/robots/sitemap/canonical/Open Graph/noindex behavior after route/domain/SEO changes;
- one real owner/contributor/account flow after protected changes;
- downloaded PDF/TTS artifact inspection and a real TTS import after export changes;
- customer receipt/reply-to proof after billing/email identity changes;
- Search Console discovery after domain/metadata/route changes.

Do not preserve completed deployment IDs, migration walkthroughs, or one-time cutover diaries in this document.


### Studio dependency metadata reconciliation

The Owner-authenticated `POST /api/owner/studio-dependencies` action accepts only
`documentId` and `expectedRevision`. It reads the persisted author and raw payload,
uses the canonical Studio interpreter, and calls the native exact-payload/revision
CAS. It changes derived dependency metadata only; it does not advance the authored
revision, remove content, or accept supplied dependency lists. Unknown content stays
opaque. A stale revision returns conflict; an unavailable response is not a receipt
of success. Inspect the native binding before retrying an uncertain operation.
The returned receipt contains revision, contract version, completeness and reason
codes, never another author's payload or identity. This source-owner repair does
not certify Set packages or bypass catalog admission.

Website version release: keep the Preview working batch explicitly unreleased while the accumulated release is reviewed; read the actual working and next versions rather than reusing historical initial version numbers. Freeze the exact version, notes and candidate SHA in the release packet. After explicit Main approval and verified deployment, the Owner reads the Production editor and saves that exact approved packet with its current record revision, then records the release against the current deployed SHA. Publication derives the real release timestamp and freezes factual fields; later notes corrections remain attributable without changing those facts. This data command does not promote code or authorize Main. Only after the exact Production release is available may the Preview Owner advance to the next working version: the command verifies canonical Production readback and fails closed if Preview notes/candidate changed. Read/reconcile committed or uncertain attempts; never replay a committed write because refresh/activity readback warned. Website Edition rollback changes presentation and cannot erase release records.

## Google Drive setup and reconnect

Environment-specific Google Drive and Picker configuration, moved here because this document owns procedures. Provider-native ownership remains in [integrations.md](integrations.md); current provider state is always checked separately.

## Google Cloud projects

Use **separate Google Cloud projects for production and Preview/testing**. Google's OAuth production policy requires testing and production to be isolated projects; a production OAuth project must not retain development/test redirect URIs or origins.

Recommended split:

- `CardForge Production` — only `cardforges.com` production authorization and Picker configuration.
- `CardForge Preview` — only the stable `vercel-preview` authorization and Picker configuration; keep this project in Testing while it is limited to named testers.

Keep analytics in its separate analytics project.

Enable through **APIs & Services → Library** in both CardForge authorization projects:

- Google Drive API
- Google Picker API

The separate Google Drive MCP API is not used. CardForge has its own MCP server and uses the normal Drive API behind its provider-neutral project interface.

### OAuth consent

CardForge requests only:

- `openid`
- `email`
- `https://www.googleapis.com/auth/drive.file`

Do not add `drive`, `drive.readonly`, or other broad Drive scopes for this feature. Google currently classifies `drive.file` as a non-sensitive scope and recommends it with Google Picker for per-file authorization.

Configure each environment independently:

- **Preview/testing:** External audience, Testing status, only the intended test accounts.
- **Production:** External audience, production branding/domain data, and production publishing/verification appropriate to the configured scopes. Do not add Preview testers, callbacks, or origins to this project.

Before publishing production authorization beyond known testers, make sure the public CardForge homepage and Privacy Policy are current, the production domains are owned/verified in the Google project, and the Privacy Policy accurately explains CardForge's use and storage of Google user data. Provider-console publishing and verification are human/provider approval steps; repository deployment does not perform them.

Use the current Google Auth Platform surfaces deliberately:

- **Branding** — app name, support/developer contacts, `https://cardforges.com`, `https://cardforges.com/privacy`, and `https://cardforges.com/terms`; keep `cardforges.com` as the verified authorized domain.
- **Audience** — External for the public production app; keep Preview/testing in its separate project and Testing audience.
- **Data Access** — request only `openid`, `email`, and `https://www.googleapis.com/auth/drive.file`.
- **Clients** — production uses only the canonical CardForge callback below; do not add Preview or one-off deployment hosts.
- **Verification Center** — complete required brand and data-access verification before relying on production access for arbitrary Google accounts.

CardForge treats the narrow Drive permission as a runtime security invariant as well as a console setting. If Google ever returns or an existing connection records another `https://www.googleapis.com/auth/drive*` scope besides `drive.file`, CardForge refuses to use or persist that connection and directs the owner to repair the Google Auth Platform client. This fail-closed guard is a safety net, not a substitute for keeping Data Access configured correctly.

### OAuth Web application client

Create a dedicated OAuth 2.0 **Web application** client in each matching Google Cloud project. The production client belongs only to the production project; the Preview client belongs only to the Preview/testing project.

Production client:

`CardForge Connected Storage`

Production authorized redirect URI:

`https://cardforges.com/api/project-sources/google-drive/callback`

Preview client:

`CardForge Connected Storage Preview`

Preview authorized JavaScript origin:

`https://card-forge-git-vercel-preview-pyralis-projects.vercel.app`

Preview authorized redirect URI:

`https://card-forge-git-vercel-preview-pyralis-projects.vercel.app/api/project-sources/google-drive/callback`

If `www.cardforges.com` is ever allowed to initiate OAuth independently rather than redirecting to the canonical origin, add its exact callback separately. Do not add wildcard redirect URIs.

The environment-specific client id and client secret are deployed as server environment variables:

- `CARDFORGE_GOOGLE_STORAGE_CLIENT_ID`
- `CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET`

The client secret must never be committed to the repository or pasted into MCP/model output.

### Google Picker browser API key

Create an API key in each environment's matching Google Cloud project for the native Picker.

Recommended names:

- `CardForge Google Picker Production`
- `CardForge Google Picker Preview`

Apply **Application restrictions → Websites**. Each key should allow only its CardForge environment plus Google's Picker iframe host:

Production:

- `https://cardforges.com/*`
- `https://docs.google.com/*`

Add `https://www.cardforges.com/*` only if that hostname serves the application instead of redirecting to the canonical origin.

Preview:

- `https://card-forge-git-vercel-preview-pyralis-projects.vercel.app/*`
- `https://docs.google.com/*`

Do not permit one-off Vercel deployment hosts or ordinary feature branches. Google Picker renders from an iframe hosted on `docs.google.com`; omitting that website restriction can cause Google to reject the API key inside the Picker.

Apply **API restrictions → Restrict key → Google Picker API**. CardForge's Drive REST requests use the user's OAuth access token on the server rather than the browser API key.

Deploy the environment-specific browser-visible key as:

- `CARDFORGE_GOOGLE_PICKER_API_KEY`

This key is expected to reach the authenticated browser. Its security boundary is the Google Cloud website/API restriction, not secrecy.

### Google Picker App ID

`PickerBuilder.setAppId(...)` must use the numeric Google Cloud project number that owns the active OAuth client. CardForge now derives that number directly from `CARDFORGE_GOOGLE_STORAGE_CLIENT_ID` instead of requiring a second project-number environment variable. This prevents a stale Picker App ID from silently pointing at a different Google Cloud project than the OAuth token.

The Picker API key and OAuth Web client still need to belong to the same environment-specific Google Cloud project. A stale `CARDFORGE_GOOGLE_CLOUD_PROJECT_NUMBER` value may remain in an older hosting environment temporarily, but CardForge ignores it and logs the mismatch rather than using it as runtime authority. Remove that obsolete variable during the next environment cleanup.

### CardForge provider-token encryption key

Generate a random 32-byte key locally. One suitable command is:

```sh
openssl rand -base64 32
```

Deploy the generated value directly to the hosting environment as:

- `CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY`

Do not paste this value into chat, commit it, or store it in Google Drive. Losing this key makes stored provider refresh credentials unreadable; rotating it therefore requires a deliberate reconnect/migration strategy.

Production and Preview must use different token-encryption keys.

### Hosting environment

Production and the branch-scoped `vercel-preview` environment each need these four variables:

- `CARDFORGE_GOOGLE_STORAGE_CLIENT_ID`
- `CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET`
- `CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY`
- `CARDFORGE_GOOGLE_PICKER_API_KEY`

OAuth client secret and storage-token encryption key are server secrets. Picker API key is browser-visible but restricted in Google Cloud.

Production uses values from the production Google Cloud project. `vercel-preview` uses values from the Preview/testing Google Cloud project. Do not share the OAuth client, Picker key, or token-encryption key across these environment projects, and never scope Preview credentials to all Vercel Preview deployments.

CardForge initiates resumable Drive uploads on the server so refresh/access credentials remain private, then the authenticated browser streams the project bytes directly to Google's session URI. The initiation request must carry the same canonical application origin that performs the browser upload; otherwise Google's upload response cannot satisfy that browser origin and the project remains unchanged.

### Database migration

Apply the repository migrations that create the server-only provider connection table/source lineage, allow an authorized account to exist before a project folder is selected, and preserve Google resource-key metadata for selected shared folders and connected assets:

- `supabase/migrations/20260823154500_google_drive_project_storage.sql`
- `supabase/migrations/20260911213000_google_drive_folder_resource_keys.sql`
- `supabase/migrations/20260921225500_google_drive_explicit_folder_choice.sql`
- `supabase/migrations/20260922012000_harden_google_drive_personal_library.sql`

The connection and personal-library tables are RLS-enabled and revoked from `public`, `anon`, and `authenticated`; CardForge's server/service-role boundary owns provider credentials and indexes. `root_folder_resource_key` and personal-library `provider_resource_key` are nullable provider metadata, not OAuth credentials. CardForge persists them only when Google returns them so later authorized reads can continue to work for protected link-shared resources.

Preview uses the repository's `vercel-preview` migration flow against **Card Forge Staging**. Do not deploy the application code that selects `root_folder_resource_key` to an environment until that environment has the forward migration. Production receives the migration only through the normal production release process.

### Production configuration gate

Production was published to an External, In production audience on September 21, 2026 with verified branding and only `openid`, `email`, and non-sensitive `drive.file`. Treat the following as the standing configuration/reverification gate rather than an unfinished launch checklist:

1. Confirm the production Google Cloud project is separate from Preview/testing and contains no Preview/test callback or JavaScript origin.
2. Confirm Drive API and Picker API are enabled in that production project.
3. Confirm the production OAuth Web client uses only the canonical production callback.
4. Confirm the production Picker key is restricted to the production CardForge website origin, `https://docs.google.com/*`, and Google Picker API.
5. Confirm the production Picker key belongs to the same Google Cloud project as `CARDFORGE_GOOGLE_STORAGE_CLIENT_ID`; CardForge derives the Picker App ID from that OAuth client automatically.
6. Confirm the public homepage and Privacy Policy are reachable on the owned production domain and the Privacy Policy describes Google Drive authorization, use, storage, and disconnect behavior accurately.
7. In Google Auth Platform → Branding, verify/publish the production brand and confirm the homepage, privacy-policy, terms, authorized-domain, and developer-contact values match the live CardForge production site.
8. In Data Access and Verification Center, confirm only the intended identity scopes plus non-sensitive `drive.file` are declared and complete the verification Google requires for the production app.
9. In Audience, confirm production remains **In production** and Preview/testing remains in its separate Testing project.
10. Verify the full production authorization journey with a Google account that is **not** a Preview test user, then repeat open/save/disconnect and confirm the stored granted scopes contain no broader Drive permission.

Do not broaden scopes, copy Preview credentials into production, or change the production audience merely to bypass a verification warning.

### Verification checklist

After deployment:

1. Open Account → Library → Locations while signed in.
2. Connect Google Drive and complete Google's consent flow. A first-time connection must not create or select a Drive folder automatically.
3. Choose an existing project folder or create a new one explicitly, then confirm Locations names that selected folder so the creator always knows where new Drive saves will go.
4. Open **Choose project folder** and confirm the native Google Picker starts at My Drive rather than inside the current CardForge destination.
5. Select an existing personal/shared folder that the connected Google account can write to. CardForge must accept that existing folder; creating a new folder is not a prerequisite.
6. Confirm the selected folder replaces the destination only, existing files are not moved, and Desk/Library refresh immediately without a page reload.
7. Confirm Drive-backed Set previews/artwork appear after the destination refresh. Native Drive thumbnails are authoritative. Older `.cardforge` packages without one may receive a bounded, revision-keyed, memory-only compatibility preview generated in the background without importing the Set into editable browser work; Data Saver and hidden pages skip that optional compatibility read.
8. Use **Create project folder** and confirm CardForge can also create a new My Drive destination when that is what the creator wants.
9. Create a browser-workspace backup and confirm the new `.cardforge` file appears in the selected Drive folder without changing the focused Set's own destination.
10. Open that Drive project into Studio and verify the exact CardForge project revision is preserved.
11. Modify the attached project, wait for **Drive save pending** to become **Saved to Drive** in the Desk context, and verify the Drive provider revision advances.
12. Create a competing newer Drive/CardForge revision and verify CardForge refuses a stale save rather than intentionally overwriting it.
13. From an authenticated CardForge MCP connection, run `list_connected_projects`, `checkout_project`, make a normal CardForge edit/preview, then `commit_project` using exact source and working-document revisions.
14. Disconnect Google Drive and confirm project files remain in Drive while CardForge revokes/deletes only its connection state. Separately remove one Drive project from CardForge and confirm the provider file moves to recoverable Google Drive Trash rather than being permanently deleted.
15. Repeat the file/folder path with a file explicitly authorized by another collaborator and with a read-only role; CardForge must preserve the provider's actual capability instead of inferring write access from folder membership.
16. Run the overlapping-write acceptance separately before claiming simultaneous external-write safety: session A reads/preflights, session B writes, then session A attempts its write. Keep source-deleting Drive Move disabled until that race has a proven safe outcome.
17. Reconnect the **same Google account** after selecting a non-default personal/shared project folder. Confirm CardForge verifies and preserves that exact folder id. A first-time connection or genuinely different Google account must remain connected with no project folder selected until the creator explicitly chooses an existing folder or creates a new one. If a previously selected folder is no longer authorized or available, retain that destination as needing attention until the user explicitly chooses another folder.
18. For a link-shared folder whose Picker result includes a `resourceKey`, select it, reload the page, close/reopen the browser, reconnect the same Google account, list existing CardForge projects, and save a new Set into the folder. Every later folder-referencing request must continue to work from the persisted resource key; success only during the initial Picker callback is not sufficient acceptance.
19. Share one writable project folder with a second Google account. On the second account, choose that same shared folder and explicitly authorize the existing `.cardforge` file through Picker; do not broaden the Drive scope.
20. Open the same Set in both accounts with clean browser copies. Save from account A and confirm account B refreshes the newer saved revision within the 30-second active-file window; returning focus to B should trigger the check immediately.
21. Repeat while account B has local browser edits. A newer Drive save from account A must preserve B's local work, stop automatic saving, and present the existing remote-change reconciliation state rather than silently replacing either copy.
22. Repeat with account B changed to read-only in Drive. B must continue receiving newer saved revisions when download permission remains available, while CardForge never enables Drive writes for that role.
23. Rename an open Drive project directly in Google Drive without changing its contents, then save content from CardForge and confirm the external filename is preserved.
24. Move an open project outside the selected project folder and confirm CardForge stops automatic writes and reports the source unavailable rather than rebinding it.
25. Move an open project to Google Drive Trash and confirm the working session pauses; restore it and explicitly reconcile before another save. Repeat by trashing the selected project folder.
26. Begin Google Drive authorization in CardForge account A, switch the browser session to CardForge account B before the callback, and confirm the OAuth completion is rejected rather than attaching A's transaction to B.
27. Interrupt a browser resumable upload after Google acknowledges only part of the body. Confirm CardForge queries the upload session and resumes from Google's acknowledged byte range instead of blindly starting a second upload.
28. Repeat the interrupted-upload path through authenticated MCP `commit_project` and confirm the same recovery behavior.
29. Add a Connected Asset from a Workspace Shared Drive, materialize it, and confirm `supportsAllDrives` behavior works. For a Picker item with a resource key, reload before materialization and confirm the persisted key is reused.
30. Change a Connected Asset between CardForge's metadata read and byte materialization and confirm CardForge rejects the stale read rather than recording newer bytes under the older provider revision.
31. Select a large batch of Connected Assets, including files already indexed, and confirm capacity counts only new rows and a provider validation failure does not leave a half-indexed batch.
32. Run the final independent-writer overlap test: writer A preflights, writer B commits a newer Drive revision, then A completes its resumable upload. Keep the residual atomic-race risk documented unless Google/observed behavior proves A cannot overwrite B in that exact window.

If Picker visibly selects an item but CardForge immediately receives an app-authorization failure, verify the environment's Picker API key belongs to the same Google Cloud project as the active OAuth Web client. CardForge derives `setAppId(...)` from that OAuth client specifically to eliminate a second mutable project-number source of truth.

### Privacy boundary

A selected project folder is a destination/source for CardForge-created/authorized project files. It is not permission to recursively inspect every pre-existing file beneath that folder. Existing personal-library assets are registered separately through explicit Picker selection under the narrow `drive.file` permission.

CardForge's supported project-sharing contract is direct user/group sharing, explicitly authorized shared folders, and Workspace Shared Drives. CardForge does not promise arbitrary link-only project-file access outside the selected project folder. Connected Assets are different: because each asset is individually Picker-authorized and indexed, CardForge persists that item's resource key when Google returns one.

## Native catalog Trash proof

The existing CI workflow's `native-catalog-trash` job uses official `supabase/setup-cli` v1.7.3 pinned to its commit, CLI 2.122.0 and the repository's PostgreSQL17 configuration. It validates CLI help, starts a fresh uniquely named local Docker stack, and runs `supabase db reset --local --no-seed` with no hosted link or provider credentials. The exact historical prefix before the September 23 content cutover is replayed first. The canonical importer then materializes only referenced repository media into local Storage, verifies byte readback, and uses its existing native storage/metadata RPCs without an Owner profile or starter-Set publication. Only this fresh seed may create the one historical ace-of-spades identity through the native importer owner after pinned byte/readback proof, and initialize the exact37 source-proven initial publications. Temporary SQL functions verify prefix, provenance, links, timestamps, history, claims and competing revisions; preserve publication events; and test rejection and idempotent repeat before continuation. These are local test initialization contracts, not hosted legacy repair procedures. Every remaining migration is restored byte-for-byte, checked against the source hash manifest and applied with `supabase migration up --local`; the original cutover guards still enforce revision/classification completeness. A replay failure stops the job; failed migrations are never skipped. Before applying the plugin-release proposal, the same local runner executes its exact SQL against incompatible bucket/table sentinels inside rollback-only transactions, checks the expected native errors, and verifies both failure rollback and sentinel preservation. After normal CLI application, `plugin_release_retention.sql` checks the private bucket, metadata constraints, effective grants and immutable-row triggers. These checks do not implement ZIP admission or retained-object lifecycle. The same guarded local runner executes `pipeline_parent_content_version.sql` in a rollback-only transaction: native parent/candidate creation, historical hash equivalence, purge-bookkeeping stability, authored-content sensitivity, unchanged stored pins and stale-base rejection. No hosted rows or candidate pins are repaired by this fixture.

`--no-seed` disables seed files, not INSERTs inside migrations. `scripts/verify-catalog-trash-local.sh` therefore allows fixture cleanup only on the newly created GitHub-hosted runner stack, after verifying the local Unix Docker daemon, unique container identity, official versioned PostgreSQL17 image and port54322 binding. It has no caller-supplied database target. It then uses plain `psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 54322 -U postgres -d postgres` for `supabase/tests/catalog_recoverable_trash.sql`, then `supabase/tests/catalog_typed_consumers.sql`, followed by two native psql sessions in `scripts/test-catalog-trash-contention.py`. The typed fixture covers unrelated source-contained Styles/Templates, NULL legacy metadata fallback, ambiguous runtime precedence, identity/source references, opaque Set packages and unchanged uncertainty/expiry boundaries. The SQL fixture retains its refusal of an existing catalog. Never turn the CI-only cleanup into a hosted/Staging procedure.

The native artifact retains sanitized migration replay, exact database image/container identity, SQL fixture and contention results. The two-session cases cover the table/row lock inversion, Move versus an irreversible revision claim, and Hold/Restore versus a competing expiry transaction and later commitment, plus concurrent consumer writes versus Move admission. They do not delete Storage objects or establish hosted/physical acceptance. The same scope's deterministic source tests only protect migration selection/locking clauses; they are not substitutes for native execution.
