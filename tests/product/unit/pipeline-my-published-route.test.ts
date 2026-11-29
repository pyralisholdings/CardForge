import { expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ access: vi.fn(), read: vi.fn(), requireScope: vi.fn() }));
vi.mock('@/features/pipeline/server', () => ({
  PipelineStoreError: class extends Error { constructor(message: string, public status: number) { super(message); } },
  getCurrentPipelineRequestAccess: f.access, getOwnPublishedPipelineSubmissions: f.read, requirePipelineRequestScope: f.requireScope,
}));
import { GET } from '@/app/api/pipeline/my-published/route';
import { PipelineStoreError } from '@/features/pipeline/server';

it('lets either submission lane read its own published projection without review access', async () => {
  f.read.mockResolvedValue([]);
  for (const scope of ['assets.submit', 'library.submit']) {
    f.access.mockResolvedValue({ user: { id: 'author' }, scopes: [scope] });
    expect((await GET()).status).toBe(200);
    expect(f.read).toHaveBeenLastCalledWith('author');
  }
  expect(f.requireScope).not.toHaveBeenCalled();
});

it('does not grant own-published access to an unrelated job', async () => {
  f.read.mockClear(); f.access.mockResolvedValue({ user: { id: 'author' }, scopes: ['campaigns.draft'] });
  f.requireScope.mockImplementation(() => { throw new PipelineStoreError('Not permitted', 403); });
  expect((await GET()).status).toBe(403);
  expect(f.read).not.toHaveBeenCalled();
});
