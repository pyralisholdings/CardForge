---
name: lean-repository-execution
description: Use when implementing, refactoring, testing, reviewing, or polishing a CardForge repository objective, especially when Git inspection, agent polling, provider checks, planning, or repeated verification could consume disproportionate time or credits.
---

# Lean Repository Execution

## Authority and startup

Use this as CardForge's complete repo-local execution workflow. Cameron may also have a global/account-level Lean Repository Execution skill available, but CardForge must not depend on it. When global and repo-local guidance differ, follow `AGENTS.md`, this repo skill, current CardForge code/provider state, and the canonical CardForge docs.

Load this after `AGENTS.md` and after any required Founder-to-Feature Resolve step, before applying generic task-process guidance.

State the selected risk lane, concrete objective, and verification budget in one compact progress update. Do not write a plan, ledger, status, workflow, or progress file unless Cameron explicitly requests it. Never create `docs/superpowers/**`.

Use an inline plan only when Cameron asks, material ambiguity blocks implementation, or the work is high risk. Otherwise, proceed directly from the approved objective.

## Principle

Deliver the approved outcome with the least process that protects correctness and the actual risk boundary. Strict safety does not mean repeated Git ceremony.

## Risk lanes

- **Routine:** copy, styling, branding, SEO, docs, and contained UI.
- **Product:** application behavior, accessibility, data models, exports, and compatibility.
- **High risk:** billing, entitlements, authentication, permissions, security, legal identity or binding terms, production migrations, irreversible persistence, and provider/domain mutations.

## Native-first provider preflight

For any provider/framework integration change, spend one orientation pass on the current official guidance before designing code. Record the answer to three questions in the working reasoning and PR summary, not in a new process document:

1. What is the provider-native supported path?
2. What CardForge requirement, if any, is not covered by that path?
3. What is the minimum CardForge-owned behavior required to bridge that gap?

If question 2 has no concrete answer, do not add a wrapper, cache, reconciliation layer, redirect protocol, retry loop, session store, delivery queue, or alternate provider abstraction. Use or restore the native path. `docs/integrations.md` is the durable human map of intentional provider seams.

## Execution

1. **Orient once.** Read `AGENTS.md`, affected owners, current status, and only necessary history. Reuse this orientation until files, ancestry, requirements, or provider state change.
2. **Use one coherent branch and PR.** Split only at independent ownership or high-risk rollout boundaries. Do not create workflow-only branches or chains of closely related PRs.
3. **Implement cohesive batches.** Work inline by default. Do not use subagents for ordinary implementation. Use one only for independent investigation or high-risk/cross-owner final review.
4. **Commit milestones.** Commit coherent outcomes, not every adjustment, test fix, or review note. When working through remote GitHub APIs instead of a local worktree, prepare related blobs/tree entries first, create one commit for the milestone, then move the branch once. Never use one-file-at-a-time commit creation as the normal edit loop.
5. **Keep context lean.** Summarize routine tool output and retain only evidence that changes a decision, proves a check, or explains a failure.
6. **Accumulate on Preview intentionally.** Normal feature/docs/test branches do not auto-deploy to Vercel. Open coherent feature PRs against `vercel-preview`; let GitHub CI verify the exact head, then merge approved implementation into that accumulated integration branch without resetting its ancestry. Vercel deploys eligible Preview updates. `main` remains the production deployment branch. Build toward a substantial Preview checkpoint instead of prematurely promoting each feature. Before the eventual Preview-to-`main` release, present the stable Preview review link, exact accumulated candidate SHA, and scope to Cameron, and wait for explicit approval. Isolated Main-based maintenance uses `ORCHESTRATION.md`'s separate lane and forward-merges Main into Preview afterward; it does not require shipping unfinished Preview features. READY is not approval.
7. **Clean up completed own local work after integration.** Verify the exact work is integrated into its intended branch (including the resulting commit for a squash or rebase), then check the worktree for staged, unstaged, and untracked changes, meaningful ignored files, and active process or collaborator use. Remove only confirmed disposable own worktrees and local branches; preserve unresolved work, needed evidence, shared checkouts, and anything uncertain. Do not delete remote branches without explicit separate approval. Report removals and retained blockers.

## Hard budgets

- **Git:** default to orientation, pre-commit, and pre-PR. Repeat only after state changed or to diagnose a specific failure.
- **Remote Git writes:** one branch update per coherent milestone. Batch multi-file changes into one tree/commit whenever the available GitHub tooling supports it.
- **Focused verification:** follow the verification and regression-test lifecycle in `docs/revision-guide.md#verification-lanes-and-testing-rules`.
- **Full verification:** the required GitHub `verify` job runs `npm run verify:full` once on the coherent candidate and is authoritative. Run the full gate locally only for high-risk work, a local/CI discrepancy, or diagnosis that cannot be isolated; otherwise keep local verification focused.
- **Review:** self-review every PR diff. Add one independent review only for high-risk changes or material cross-owner changes; re-review only blocking fixes.
- **CI:** inspect the final run summary once. Open full logs only to diagnose a failure, and reinspect only after a new push or changed check state.
- **Vercel Preview:** ordinary branches are deployment-disabled; the accumulated `vercel-preview` branch owns hosted integration. Its merge SHA is the deployed candidate for that checkpoint, not necessarily a feature-branch SHA. The repository's `ignoreCommand` may avoid build work for safe-only diffs, but it does not replace branch-level gating. If Vercel reports a deployment quota block, stop creating provider-triggering refs; never create extra commits to chase the check.
- **Production review gate:** do not merge into `main` without Cameron's explicit approval of the exact candidate SHA, scope, verification and risks. Accumulated releases use `https://card-forge-git-vercel-preview-pyralis-projects.vercel.app`; Main-based maintenance uses its own appropriate candidate evidence under `ORCHESTRATION.md`, not the unrelated accumulated Preview.
- **Providers:** for high-risk changes, use one preflight, one approved mutation, and one postflight verification. Do not poll providers during ordinary edits.
- **Agents:** no agent fan-out by default. Do not poll. After a meaningful wait, request status once; if there is still no evidence of progress, interrupt and take over.

## Loop breaker

Stop immediately when either condition occurs:

- the same command, query, or verification is about to run twice without an intervening relevant change;
- two consecutive checks produce no new evidence.

State what is known, identify the unanswered question, and take the smallest action that answers it or report the blocker. Never keep checking unchanged state.

## Verification by lane

- **Routine:** focused check while building; full repository gate at PR completion.
- **Product:** focused tests plus typecheck/browser evidence as relevant; full gate and self-review once.
- **High risk:** Product checks plus explicit failure safety, rollback/recovery, least privilege, idempotency where applicable, one independent review, and final provider-backed proof.

High risk justifies stronger controls, not rediscovery of unchanged context.

## Reporting

Update Cameron only at a milestone, blocker, approval boundary, or completion. Final reports contain outcome, ownership, verification, provider proof when relevant, removed legacy, and unresolved risk.
