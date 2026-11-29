import { describe, expect, it } from 'vitest';

import {
  canTransitionCampaign,
  normalizeCampaignInput,
} from '@/features/marketing-content/model';

const marketingContext = {
  marketingCampaignId: '33333333-3333-4333-8333-333333333333',
  audienceKey: 'tabletop-designers',
  contentPillar: 'product-proof',
  funnelStage: 'consideration',
  contentKind: 'demonstration',
  callToAction: 'Open your Desk',
  creationSource: 'contributor',
  utmContent: 'founder_workflow_proof',
} as const;
import {
  EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE,
  OWNER_CONTRIBUTOR_ACCESS_PROJECTION,
  resolveContributorAccessProjectionForSession,
  resolveContributorScopes,
  shouldClearStoredContributorAccess,
} from '@/features/contributor-access/model';
import { assertDerivativeAccess } from '@/features/marketing-content/server/media';
import { getVisibleCampaignDerivatives } from '@/features/marketing-content/server/storeShared';

describe('Contributor access', () => {
  it('resolves independent job grants without conferring Owner or unrelated authority', () => {
    const base = { isOwner: false, profileStatus: 'active' as const, canDraftCampaigns: false };
    expect(resolveContributorScopes(base)).toEqual([]);
    expect(resolveContributorScopes({ ...base, coreGrants: { submitAssets: true, submitTemplates: false, review: false } })).toEqual(['assets.submit']);
    expect(resolveContributorScopes({ ...base, coreGrants: { submitAssets: false, submitTemplates: true, review: false } })).toEqual(['library.submit']);
    expect(resolveContributorScopes({ ...base, coreGrants: { submitAssets: false, submitTemplates: false, review: true } })).toEqual(['assets.review']);
    expect(resolveContributorScopes({ ...base, canDraftCampaigns: true, coreGrants: { submitAssets: false, submitTemplates: false, review: false } })).toEqual(['campaigns.draft']);
    expect(resolveContributorScopes({ ...base, profileStatus: 'suspended', canDraftCampaigns: true, coreGrants: { submitAssets: true, submitTemplates: true, review: true } })).toEqual([]);
  });
  it('resolves Roadmap editing only for an active explicitly granted Contributor or an Owner', () => {
    expect(resolveContributorScopes({ isOwner: false, profileStatus: 'active', canDraftCampaigns: false })).not.toContain('roadmap.edit');
    expect(resolveContributorScopes({ isOwner: false, profileStatus: 'active', canDraftCampaigns: false, canEditRoadmap: true })).toContain('roadmap.edit');
    expect(resolveContributorScopes({ isOwner: false, profileStatus: 'suspended', canDraftCampaigns: false, canEditRoadmap: true })).not.toContain('roadmap.edit');
    expect(resolveContributorScopes({ isOwner: true, profileStatus: null, canDraftCampaigns: false })).toContain('roadmap.edit');
  });
  it('keeps new contribution powers least-privilege while owners retain every approval boundary', () => {
    expect(resolveContributorScopes({
      isOwner: false,
      profileStatus: 'active',
      canDraftCampaigns: false,
      coreGrants: { submitAssets: true, submitTemplates: true, review: true },
    })).toEqual(['assets.submit', 'assets.review', 'library.submit']);

    expect(resolveContributorScopes({
      isOwner: false,
      profileStatus: 'active',
      canDraftCampaigns: true,
      coreGrants: { submitAssets: true, submitTemplates: true, review: true },
    })).toEqual([
      'assets.submit',
      'assets.review',
      'library.submit',
      'campaigns.draft',
    ]);

    expect(resolveContributorScopes({
      isOwner: false,
      profileStatus: 'suspended',
      canDraftCampaigns: true,
    })).toEqual([]);

    expect(resolveContributorScopes({
      isOwner: true,
      profileStatus: null,
      canDraftCampaigns: false,
    })).toContain('campaigns.publish');
  });

  it('projects owner revision controls from the current trusted account session', () => {
    expect(resolveContributorAccessProjectionForSession({
      eligible: true,
      isOwner: true,
      sessionKey: 'owner-session',
      state: EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE,
    })).toMatchObject({
      active: true,
      scopes: expect.arrayContaining(['library.submit', 'library.publish']),
    });

    expect(resolveContributorAccessProjectionForSession({
      eligible: true,
      isOwner: true,
      sessionKey: null,
      state: EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE,
    })).toMatchObject({
      active: false,
      scopes: [],
    });
  });

  it('clears an owner projection before the same account can return without owner access', () => {
    const priorOwnerState = {
      sessionKey: 'owner-session',
      projection: OWNER_CONTRIBUTOR_ACCESS_PROJECTION,
    };

    expect(shouldClearStoredContributorAccess({
      eligible: true,
      isOwner: true,
      sessionKey: 'owner-session',
      state: priorOwnerState,
    })).toBe(true);
    expect(resolveContributorAccessProjectionForSession({
      eligible: true,
      isOwner: true,
      sessionKey: null,
      state: EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE,
    })).toBe(EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE.projection);
    expect(resolveContributorAccessProjectionForSession({
      eligible: true,
      isOwner: false,
      sessionKey: 'owner-session',
      state: EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE,
    })).toMatchObject({
      scopes: [],
    });
  });

  it('removes a cached contributor projection as soon as trusted eligibility is revoked', () => {
    const priorContributorState = {
      sessionKey: 'contributor-session',
      projection: {
        active: true,
        scopes: ['assets.review', 'library.submit'] as const,
      },
    };

    expect(resolveContributorAccessProjectionForSession({
      eligible: false,
      isOwner: false,
      sessionKey: 'contributor-session',
      state: priorContributorState,
    })).toBe(EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE.projection);
    expect(shouldClearStoredContributorAccess({
      eligible: false,
      isOwner: false,
      sessionKey: 'contributor-session',
      state: priorContributorState,
    })).toBe(true);
  });

  it('normalizes complete channel-specific campaign packages', () => {
    expect(normalizeCampaignInput({
      ...marketingContext,
      title: '  Founder workflow proof  ',
      objective: '  Show the full card-set workflow.  ',
      destinationUrl: 'https://cardforges.com/',
      productionNote: 'Jam 42',
      requestedPublishAt: '2026-08-02T18:00:00.000Z',
      variants: [{
        service: 'facebook',
        text: '  Build one card, then forge the set.  ',
        attachments: [{
          mediaId: '11111111-1111-4111-8111-111111111111',
          altText: 'CardForge Studio showing a generated card set.',
        }],
      }],
    })).toEqual({
      ok: true,
      value: {
        ...marketingContext,
        title: 'Founder workflow proof',
        objective: 'Show the full card-set workflow.',
        destinationUrl: 'https://cardforges.com/',
        productionNote: 'Jam 42',
        requestedPublishAt: '2026-08-02T18:00:00.000Z',
        variants: [{
          service: 'facebook',
          text: 'Build one card, then forge the set.',
          attachments: [{
            mediaId: '11111111-1111-4111-8111-111111111111',
            derivativeId: null,
            displayOrder: 0,
            captionOverride: '',
            cropIntent: {},
            altText: 'CardForge Studio showing a generated card set.',
          }],
        }],
        associations: [],
      },
    });
  });

  it('rejects incomplete campaign inputs', () => {
    expect(normalizeCampaignInput({
      ...marketingContext,
      title: 'No channel copy',
      objective: 'Test',
        variants: [],
    })).toEqual({ ok: false, message: 'Add at least one channel variant.' });

    expect(normalizeCampaignInput({
      ...marketingContext,
      title: 'Legacy storage reference',
      objective: 'A package must refer to canonical media rather than a storage object.',
      variants: [{
        service: 'facebook',
        text: 'This must not preserve a raw storage path.',
        media: [{ sourceBucket: 'campaign-media', sourcePath: 'legacy.png' }],
      }],
    } as never)).toEqual({
      ok: false,
      message: 'Attach CardForge media by ID; storage references are not accepted.',
    });

    expect(normalizeCampaignInput({
      ...marketingContext,
      title: 'Instagram needs an image',
      objective: 'Prevent a delivery that Meta cannot publish.',
      variants: [{ service: 'instagram', text: 'Image coming soon.', attachments: [] }],
    })).toEqual({
      ok: false,
      message: 'Instagram content needs at least one approved image.',
    });

    expect(normalizeCampaignInput({
      ...marketingContext,
      title: 'Instagram caption too long',
      objective: 'Respect the provider limit before review.',
      variants: [{
        service: 'instagram',
        text: 'x'.repeat(2_201),
        attachments: [{
          mediaId: '11111111-1111-4111-8111-111111111111',
          altText: 'A CardForge card set.',
        }],
      }],
    })).toEqual({
      ok: false,
      message: 'Instagram copy must be 2,200 characters or fewer.',
    });
  });

  it('allows contributors to submit but reserves approval and publishing for owners', () => {
    expect(canTransitionCampaign('draft', 'submitted', 'contributor')).toBe(true);
    expect(canTransitionCampaign('submitted', 'approved', 'contributor')).toBe(false);
    expect(canTransitionCampaign('submitted', 'approved', 'owner')).toBe(true);
    expect(canTransitionCampaign('changes_requested', 'approved', 'owner')).toBe(false);
    expect(canTransitionCampaign('approved', 'scheduled', 'owner')).toBe(true);
    expect(canTransitionCampaign('approved', 'published', 'owner')).toBe(false);
  });

  it('rejects ambiguous attachment order and oversized development relationships', () => {
    expect(normalizeCampaignInput({
      ...marketingContext,
      title: 'Ambiguous image order',
      objective: 'Keep channel attachment order deterministic.',
      variants: [{
        service: 'facebook',
        text: 'Two campaign images.',
        attachments: [
          {
            mediaId: '11111111-1111-4111-8111-111111111111',
            displayOrder: 0,
            altText: 'First image.',
          },
          {
            mediaId: '22222222-2222-4222-8222-222222222222',
            displayOrder: 0,
            altText: 'Second image.',
          },
        ],
      }],
    })).toEqual({
      ok: false,
      message: 'Each campaign image needs a unique display order.',
    });

    expect(normalizeCampaignInput({
      ...marketingContext,
      title: 'Too many links',
      objective: 'Keep campaign relationships intentionally bounded.',
      variants: [{ service: 'facebook', text: 'A campaign.' }],
      associations: Array.from({ length: 13 }, (_, index) => ({
        kind: 'feature',
        externalKey: `feature-${index}`,
      })),
    })).toEqual({
      ok: false,
      message: 'A campaign can include at most 12 development associations.',
    });
  });

  it('does not expose a private derivative through otherwise reusable media', () => {
    const media = {
      ingesting_contributor_id: 'contributor-a',
      review_state: 'public',
    } as never;
    const access = {
      isOwner: false,
      user: { id: 'contributor-b' },
    } as never;

    expect(() => assertDerivativeAccess(
      media,
      { exposure: 'private' } as never,
      access,
    )).toThrow('Campaign media access denied.');
    expect(() => assertDerivativeAccess(
      media,
      { exposure: 'public' } as never,
      access,
    )).not.toThrow();

    expect(getVisibleCampaignDerivatives(
      media,
      [
        { id: 'private-derivative', exposure: 'private' } as never,
        { id: 'public-derivative', exposure: 'public' } as never,
      ],
      access,
    )).toEqual([
      expect.objectContaining({ id: 'public-derivative' }),
    ]);
  });
});
