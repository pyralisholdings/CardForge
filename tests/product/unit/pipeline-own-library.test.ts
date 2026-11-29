import { expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ context: vi.fn(), page: vi.fn(), dependencies: vi.fn() }));
vi.mock('@/features/pipeline/lib/pipelineStore', () => ({ getPipelineProgramContext: f.context }));
vi.mock('@/features/pipeline/lib/pipelineProjections', () => ({ fetchPipelineSubmissionPage: f.page, fetchSharedPipelineTrashMetadataPage: vi.fn() }));
vi.mock('@/features/pipeline/lib/pipelineDependencyHealth', () => ({ readPipelineDependencyHealth: f.dependencies }));
import { getPipelineLibraryProgramView } from '@/features/pipeline/lib/pipelineLibraryStore';
import { DEFAULT_PIPELINE_PROGRAM_SETTINGS } from '@/features/pipeline/lib/pipelineItems';

it('builds a submitter-only Library without querying the review queue or projecting other profiles', async () => {
  f.context.mockResolvedValue({ configured: true, settings: DEFAULT_PIPELINE_PROGRAM_SETTINGS, activeContributorCount: 2,
    profiles: [{ clerk_user_id: 'author', status: 'active' }, { clerk_user_id: 'other', status: 'active', email: 'other@example.test' }],
    aggregate: { monthlyStatsByContributor: { other: { submitted: 7 } } } });
  f.page.mockResolvedValue({ submissions: [], total: 0, page: 1, pageSize: 50 });
  const program = await getPipelineLibraryProgramView('author', ['author'], { ownOnly: true });
  expect(f.page).toHaveBeenCalledOnce();
  expect(f.page).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ scope: 'own' }) }));
  expect(f.dependencies).not.toHaveBeenCalled();
  expect(program.votingQueue).toEqual([]);
  expect(program.contributions.map(row => row.contributorId)).toEqual(['author']);
  expect(JSON.stringify(program)).not.toContain('other@example.test');
});
