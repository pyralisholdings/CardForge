import { buildPipelineProgramView, type SharedPipelineTrashPage, type PipelineProgramView } from './pipelineProgram';
import { fetchPipelineSubmissionPage, fetchSharedPipelineTrashMetadataPage } from './pipelineProjections';
import { readPipelineDependencyHealth } from './pipelineDependencyHealth';
import { getPipelineProgramContext } from './pipelineStore';

type ProgramContext = Awaited<ReturnType<typeof getPipelineProgramContext>>;

const fetchAllPipelineSubmissions = async ({
  currentUserId,
  profiles,
  includeRegistryRecipePayloads,
  allowSelfVoting,
  scope,
  trash,
}: {
  currentUserId: string;
  profiles: ProgramContext['profiles'];
  includeRegistryRecipePayloads: boolean;
  allowSelfVoting: boolean;
  scope: 'own' | 'review';
  trash: string;
}) => {
  const pageSize = 50;
  const fetchPage = (page: number) => fetchPipelineSubmissionPage({
    currentUserId,
    profiles,
    includeRegistryRecipePayloads,
    allowSelfVoting,
    query: { scope, trash, page, pageSize },
  });
  const firstPage = await fetchPage(1);
  const pageCount = Math.ceil(firstPage.total / pageSize);
  if (pageCount <= 1) return firstPage;
  const remainingPages = await Promise.all(Array.from(
    { length: pageCount - 1 },
    (_, index) => fetchPage(index + 2),
  ));
  return {
    submissions: [firstPage, ...remainingPages].flatMap((page) => page.submissions),
    total: firstPage.total,
    page: 1,
    pageSize: Math.max(1, firstPage.total),
  };
};

export const getPipelineLibraryProgramView = async (
  currentUserId: string,
  currentContributorIds: string[] = [currentUserId],
  { includeRegistryRecipePayloads = false, trash = 'active', ownOnly = false }: { includeRegistryRecipePayloads?: boolean; trash?: string; ownOnly?: boolean } = {},
): Promise<PipelineProgramView> => {
  const context = await getPipelineProgramContext(currentUserId);
  const [submissionPage, votingPage, dependencyImpacts] = await Promise.all([
    fetchAllPipelineSubmissions({
      currentUserId,
      profiles: context.profiles,
      includeRegistryRecipePayloads,
      allowSelfVoting: context.settings.allowContributorSelfVoting,
      scope: 'own',
      trash,
    }),
    ownOnly ? Promise.resolve({ submissions: [], total: 0, page: 1, pageSize: 50 }) : fetchAllPipelineSubmissions({
      currentUserId,
      profiles: context.profiles,
      includeRegistryRecipePayloads,
      allowSelfVoting: context.settings.allowContributorSelfVoting,
      scope: 'review',
      trash,
    }),
    ownOnly ? Promise.resolve([]) : readPipelineDependencyHealth(),
  ]);
  return { dependencyImpacts, ...buildPipelineProgramView({
    ...context,
    ...(ownOnly ? { profiles: context.profiles.filter(profile => profile.clerk_user_id === currentUserId), aggregate: undefined } : {}),
    currentUserId,
    currentContributorIds,
    submissions: submissionPage.submissions,
    votingQueue: votingPage.submissions,
    submissionPage,
    votingPage,
  }) };
};

/**
 * A contributor's published projection is intentionally narrower than Forge
 * Review: it reads only that contributor's published lineages and does not
 * provide voting queues or other contributors' records.
 */
export const getOwnPublishedPipelineSubmissions = async (
  currentUserId: string,
) => {
  const context = await getPipelineProgramContext(currentUserId);
  const pageSize = 50;
  const loadPage = (page: number) => fetchPipelineSubmissionPage({
    currentUserId,
    profiles: context.profiles,
    includeRegistryRecipePayloads: false,
    allowSelfVoting: context.settings.allowContributorSelfVoting,
    query: { scope: 'own', status: 'published', page, pageSize },
  });
  const firstPage = await loadPage(1);
  const pageCount = Math.ceil(firstPage.total / pageSize);
  if (pageCount <= 1) return firstPage.submissions;
  const remaining = await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) => loadPage(index + 2)));
  return [firstPage, ...remaining].flatMap((page) => page.submissions);
};

export const getSharedPipelineTrashPage = (
  currentUserId: string,
  query: Omit<import('./pipelineProjections').PipelineListQuery, 'scope' | 'trash'> = {},
): Promise<SharedPipelineTrashPage> => fetchSharedPipelineTrashMetadataPage(currentUserId, query);
