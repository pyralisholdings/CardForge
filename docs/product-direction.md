# CardForge Product Direction

Branch-local product context for the revision containing this file. Cross-version direction lives in the [Google Drive product wiki](https://drive.google.com/file/d/1NSS0PQHyjsM18-kHEyTbWdaM6_QH1OXG/view); this document keeps only what the repository uniquely owns, and points at Drive for everything else. It is not a second roadmap, a second UX protocol, or a status ledger.

The Drive wiki records an explicit instruction: the prior branch document remains a source of prior direction and must not be erased by omission. Anything this revision previously decided that Drive has since changed is named under [Reconciliation](#reconciliation) rather than quietly dropped.

## Where direction lives

| Question | Owner |
| --- | --- |
| Product outcome, product shape, delivery slices, Marketplace, credits, Pipeline policy | [Product and Direction](https://drive.google.com/file/d/13cEScZjOKqvdjmasvwe3y8z_BWP-RnrF/view) |
| Surface geography, authority projection, placement rules, shared state language, Desk and Library parity | [Experience, Surfaces and Authority](https://drive.google.com/file/d/1dfufpYGOjjkv0ioCXgv0mztwmi3aenCh/view) |
| Proposed fact and operation authority, transitions, cross-boundary recovery | [Technical Contracts](https://drive.google.com/file/d/1Ks0cCvd8Bg4P1MpUKPMPckkJY2g2O2Kn/view) |
| Save, reopen, recovery and optional Update behaviour | [Studio and Sets](https://drive.google.com/file/d/1JhvMCB-bTRrDQBZyRfEIFy-94CmNX_bm/view) |
| Milestones and version targets | [Version Roadmap](https://drive.google.com/file/d/149L5wVHbkQDKDF5Ysb8X3AfrKXHiWCFe/view) |
| What this revision actually implements | [architecture.md](architecture.md) |
| Procedures, provider setup and recovery steps | [operations.md](operations.md) |
| Accepted risks and the walls we design against | [risk-register.md](risk-register.md), [constraints](architecture.md#constraints-we-design-against) |

## The greater direction, in brief

CardForge is one structured visual-production environment for repeatable, coordinated visual sets, not a collection of separate editors. The promise is to design once, add structured information, and generate the whole coordinated set.

The accepted product model is coordinated game products: cards today, and boards, packaging and rules only as their authoring, validation, output and continuity capabilities become real. Shipping is card-first in practice; the broader model is direction, never a claim about availability.

Work is reached through three private surfaces and one focused workbench. Desk is the spatial route through owned work, Library the structured route through the same authorized objects, Profile the account-scoped utility, and Studio the shared precision workbench either route opens without creating a second editor. Authority is projected into the native surface that owns the object; no role earns a second dashboard, and hiding a control is never the authorization check.

Creators keep control. A Set is independently owned, nothing changes it silently, saving is not publishing, and a default supplies an initial value rather than permission to replace an explicit choice. Pipeline co-creation is distinct from Marketplace commerce, and neither implies a mandatory review by the other.

## What this revision offers

Orientation only. [architecture.md](architecture.md) owns behaviour and [revision-guide.md](revision-guide.md) owns journey evidence.

Shipped: Desk, Library and Profile; the Studio workbench; Sets with cards and Set-owned working Templates; generation from structured input; Output as PDF, PNG, JPEG and ZIP, a print PNG set, and Tabletop Simulator spritesheets; free exports carry the CardForge watermark and paid plans remove it; storage across the browser workspace, device-bound local folders and Google Drive; Pipeline contribution with voting; Owner operations; and agent authoring of Google Drive projects.

Deferred: press-grade production, meaning bleed, ICC/FOGRA and print preflight, which belongs to 0.4.0 or a downloadable release; Marketplace commerce; site credits; physical commerce; and extraction of a generic website core.

## Visual direction

The visual system reinforces object meaning instead of decorating every container. Use real work stacks and Artifact thumbnails, actual Template previews, artwork thumbnails, font specimens, recognizable provider marks, semantic status glyphs, subtle depth for selection and focus, and inspectors or sheets for detail.

Avoid a folder or file-manager metaphor on Desk, walls of equal dashboard cards, long nested tab bars, architecture-oriented copy in the user interface, borders as the primary hierarchy signal, and exposing every revision by default.

Hierarchy of surface: Desk is the most spatial, Library the denser structured collection, Studio the most precise and tool-dense because it is entered for a specific change, and Profile the quietest utility. Owner operations compose inside Profile. The earlier Developer zone is superseded by Contributor enhancement across the three surfaces and focused Studio tools.

Exact tokens, fonts and component implementations belong to the repository, not to this document.

## Product constraints

Do not create another permanent Contributor zone; a second Studio or editor for Contributors; a second renderer, asset registry, vote model, persistence owner or Pipeline; expose unpublished Pipeline content to ordinary creators; make Contributors implicit live publishers; conflate Save with Pipeline submission or Publish; silently update pinned revisions; silently treat generated Artifact content as generation authority when the Template source is known or must be chosen; rebuild provider-native storage, auth or billing lifecycles; turn Desk into a generic content-agnostic infinite canvas or Studio into another collection browser; retire a shipped capability before its new home proves parity; or make radial or gesture-only interaction a prerequisite for basic work.

Individual card changes belong in direct Template or card editing. The dedicated single-card generation form is retired while bulk input remains the creation path. Individual image downloads, sharing, editable-card packages, print preparation and provider-specific output profiles are distinct output concerns and never interchangeable evidence of acceptance.

## Reconciliation

Two prior decisions in this document were superseded by Drive, and are named here rather than dropped.

1. **Card-first restriction.** This document previously treated a broader Artifact family as architecture-only runway and required new families to earn product status. Drive replaces that restriction with a coordinated game-product model. Adopted. Current shipping remains card-first, and no broader family is claimed available.
2. **Template ownership. Settled: a Set owns its Templates.** This document previously described Templates as independently shared and reusable, separate from the Set. That described the stage the product grew from, when the Studio came first, then Templates, then Sets that encapsulate them. Ownership follows the current growth, not the earlier shape, so the shared-Template wording is superseded history rather than a competing decision.

   The code already matches the settled model, so no migration is required beyond this wording. A Set owns the working Templates it prepares or uses (`templateIds` on the Set). Reusable designs remain separate stable identities that a Set's working Templates derive from; they are source material, not shared ownership of a Set's work. Any future change to that relationship needs an explicit migration, not a reinterpretation.

## Open product questions

Owned by [Evidence and Open Work](https://drive.google.com/file/d/1InWmC39Eu5scK1VAXkxmV1SRORGcAEdO/view) and the topic pages it links. Do not maintain another open-question list here.

## Historical provenance

The Drive migration replaced the authority of the earlier Confluence sources. These links are retained only as provenance and are not authoritative: [blueprint](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/590018), [roadmap](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/1966082), [Product and Direction](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/917505), [Experience, Surfaces and Authority](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/2785295), [Studio and Sets](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/622613), [Technical Contracts](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/917545), [Delivery and Verification](https://pyralisholdings.atlassian.net/wiki/spaces/PYPH/pages/983041).
