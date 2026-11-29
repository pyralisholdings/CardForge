import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ access: vi.fn(), submit: vi.fn(), approve: vi.fn(), rate: vi.fn() }));
vi.mock('@/features/contributor-access/server', () => ({
  getCurrentContributorAccess: f.access,
  requireContributionScope: (access: { scopes: string[] }, scope: string) => { if (!access.scopes.includes(scope)) throw Object.assign(new Error('Not permitted'), { status: 403 }); },
}));
vi.mock('@/features/account/server', () => ({ getCurrentAccountToolAccess: vi.fn() }));
vi.mock('@/features/marketing-content/server', () => ({
  createMarketingContentErrorResponse: (error: { status?: number }) => new Response(null, { status: error.status ?? 500 }),
  MarketingContentStoreError: class extends Error {}, submitSocialCampaign: f.submit, approveSocialCampaign: f.approve,
  cancelSocialCampaign: vi.fn(), requestSocialCampaignChanges: vi.fn(), listCampaignDrafts: vi.fn(), createCampaignDraft: vi.fn(), saveCampaignDraft: vi.fn(), consumeCampaignMutationLimit: f.rate,
}));
import { PATCH } from '@/app/api/marketing-content/campaigns/route';

beforeEach(() => { vi.resetAllMocks(); f.access.mockResolvedValue({ user: { id: 'marketing-contributor' }, isOwner: false, scopes: ['campaigns.draft'] }); f.submit.mockResolvedValue({ campaign: { id: 'candidate', status: 'submitted' } }); });
const request = (action: string) => new Request('https://example.invalid/api/marketing-content/campaigns', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, campaignId: 'candidate', expectedVersion: 1, reviewNote: 'Synthetic' }) });

it('routes a Marketing-only contributor submission through the existing campaign command without approval authority', async () => {
  expect((await PATCH(request('submit'))).status).toBe(200);
  expect(f.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user: { id: 'marketing-contributor' } }), 'candidate', 1);
  expect((await PATCH(request('approve'))).status).toBe(403);
  expect(f.approve).not.toHaveBeenCalled();
});
