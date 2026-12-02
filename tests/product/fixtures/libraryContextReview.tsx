import { StorageLocationProvider } from '@/features/storage-management/components/StorageLocationContents';
import { LibraryStorageConnectionsTool } from '@/features/storage-management/components/AccountStorageWorkspace';
import { ProjectWorkLocationDialog } from '@/features/project/components/ProjectWorkLocationDialog';
import { ConnectedPersonalLibraryPanel } from '@/features/storage-management/components/ConnectedPersonalLibraryPanel';
import { setProjectPersistenceScope } from '@/features/project/persistence/projectPersistenceScope';
import { hydrateProjectWorkspaceForScope, useProjectStore } from '@/features/project/store/workspaceStore';
import { CampaignLibraryWorkspace } from '@/features/marketing-content/components/CampaignLibraryWorkspace';
import { CampaignWorkspace } from '@/features/marketing-content/components/CampaignWorkspace';
import type { MarketingContentPackage, MarketingContentWorkspaceView } from '@/features/marketing-content/client';
import { OwnerStudioDependencyPanel } from '@/features/owner/components/OwnerStudioDependencyPanel';
import { OwnerInboxPanel } from '@/features/owner/components/OwnerInboxPanel';
import { OwnerStudioRoutingPanel } from '@/features/pipeline/components/OwnerStudioRoutingPanel';
import { MediaPresentationRevision } from '@/features/pipeline/components/MediaPresentationRevision';
import { SourceReviewEvidence } from '@/features/pipeline/components/SourceReviewEvidence';
import { PublishedClassificationEditor } from '@/features/pipeline/components/PublishedClassificationEditor';
import { PublicAuthControlContent } from '@/features/account/components/PublicAuthControls';
import { DEFAULT_MARKETING_STRATEGY } from '@/features/marketing/client';
import { OwnerPeoplePanel } from '@/features/owner/components/OwnerPeoplePanel';
import type { OwnerPerson } from '@/features/owner/model/ownerOperationsClient';
import { PipelineSubmissionEditPanel } from '@/features/pipeline/components/PipelineSubmissionEditPanel';
import { Toaster } from '@/components/ui/toaster';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { Desk } from '@/features/desk/components/Desk';
import { EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE } from '@/features/contributor-access/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { UnifiedAccountLibrary } from '@/features/storage-management/components/UnifiedAccountLibrary';
import { GoogleDriveProjectStoragePanel } from '@/features/storage-management/components/GoogleDriveProjectStoragePanel';
import { WorkspaceUpdatesBoundary } from '@/features/creator-workbench/components/WorkspaceUpdatesBoundary';
import type { AccountExperienceProjection } from '@/features/account/client/experience';
import { identityCatalog, identityTemplate } from './libraryTemplateIdentityData';
import { buildScopedFieldDataKey } from '@/domain/rendering';
import { LibraryCollection } from '@/features/storage-management/components/LibraryCollection';
import { LibraryRevisionQueueControls } from '@/features/storage-management/components/LibraryRevisionQueueControls';
import { useLibraryRevisionQueue } from '@/features/storage-management/hooks/useLibraryRevisionQueue';
import { useUnifiedLibraryView } from '@/features/storage-management/hooks/useUnifiedLibraryView';
import { useLibrarySharedProjection, projectPipelineLibraryObjects } from '@/features/storage-management/hooks/useLibrarySharedProjection';
import { libraryReviewSelection } from '@/features/storage-management/lib/libraryReviewSelection';
import { EnvironmentSearch } from '@/features/app-shell/client/environment';
import { createLibraryZoneAction } from '@/features/storage-management/components/LibraryObjectPresentation';
import { createSelectionSession } from '@/features/app-shell/client/environment';
import type { PipelineReviewTarget } from '@/features/pipeline/lib/pipelineReviewTarget';
import { EnvironmentShell } from '@/features/app-shell/environment/components/EnvironmentShell';
import { ENVIRONMENT_ZONES } from '@/features/app-shell/environment/model';
import { createLibraryReviewAction } from '@/features/storage-management/components/LibraryObjectPresentation';
import { createRoot } from 'react-dom/client';
import { usePortalRoot } from '@clerk/shared/react';
import { useEffect, useRef, useState } from 'react';
import { OwnerContributorProgramPanel } from '@/features/pipeline/components/OwnerContributorProgramPanel';
import { LibraryRevisionEntry } from '@/features/storage-management/components/LibraryRevisionEntry';
import { EnvironmentToolLayer } from '@/features/app-shell/environment/components/EnvironmentToolLayer';
import { DEFAULT_PIPELINE_PROGRAM_SETTINGS, PIPELINE_TYPES, PIPELINE_STATUSES } from '@/features/pipeline/lib/pipelineItems';
import { createPipelineReviewTarget } from '@/features/pipeline/lib/pipelineReviewTarget';
import type { PipelineSubmission, PipelineProgramView } from '@/features/pipeline/lib/pipelineProgram';
const peoplePerson: OwnerPerson = { id: 'synthetic-person', email: 'person@example.invalid', name: 'Synthetic person', identityState: 'connected', access: 'free', commercialPlan: 'free', ownerCommercialPlan: 'free', contributorAuthority: true, isOwner: false, ownerSource: 'none', createdAt: null, lastSignInAt: null, stripeCustomerId: null, stripeSubscriptionId: null, accountNote: '', profileStatus: 'active', canDraftCampaigns: false, canEditRoadmap: false, monthlySubmissionLimitOverride: null, monthlyPublishedRequirementOverride: null, contributorNote: '', submissions: { total: 1, published: 0, inReview: 1 } };
let peopleDeleted = false; let peopleRefreshes = 0;
const params = new URLSearchParams(location.search);
if (params.has('templateOutput')) {
  const ready = hydrateProjectWorkspaceForScope(params.has('deskActual') ? 'account:isolated-desk-proof' : 'account:isolated-library-fixture').then(() => {
    if (params.has('templateOutputBack')) useProjectStore.setState({ userTemplates: [{ ...identityTemplate('fixture-front', '#123456'), name: 'Matching saved front' }] });
  });
  Object.assign(window, { templateOutputReady: ready, templateOutputState: () => useProjectStore.getState() });
}
if (params.has('noticeProof')) setProjectPersistenceScope(params.has('deskActual') ? 'account:isolated-desk-proof' : 'account:isolated-library-fixture');
const row = { id: '10000000-0000-4000-8000-000000000001', lineageId: '20000000-0000-4000-8000-000000000001',
  registryAssetId: 'synthetic-material', targetRegistryAssetId: 'synthetic-material', revisionNumber: 1, baseRevisionNumber: null,
  contributorId: 'synthetic-owner', contributorDisplayName: 'Synthetic Owner', contributorEmail: null,
  assetType: params.has('media') ? 'textures' : 'elementPresets', requestedStudioDestination: 'style.material', semanticRole: 'material', specialtyTags: [], useCaseTags: [], compatibilityTags: [],
  visualFamily: null, variantKind: 'base', variantLabel: null, sourceNotes: 'Synthetic source-contained style.',
  name: 'Synthetic material revision one', description: 'Exact selected history', previewUrl: '', sourceUrl: null, sourcePayload: null,
  sourceStorageBucket: null, sourceStoragePath: null, sourceMimeType: null, sourceFileSizeBytes: 0,
  status: 'published', automatedStatus: 'published', calculatedAccessTier: 'free', automatedAccessTier: 'free', ownerStatusOverride: null,
  ownerAccessTierOverride: null, qualityScore: 100, tierDecisionReason: null, positiveVotes: 0, negativeVotes: 0, currentUserVote: null,
  editorialReviewStatus: 'approved', publishedAt: '2026-01-01T00:00:00Z', submittedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', purgeState: null,
} as PipelineSubmission;
if (params.has('upload')) Object.assign(row, { registryAssetId: null, targetRegistryAssetId: null, revisionNumber: null,
  assetType: 'dividers', status: 'voting', automatedStatus: 'voting', publishedAt: null, editorialReviewStatus: 'pending', name: 'Synthetic fresh SVG upload' });
if (params.has('sharedTrashOwnerRestore')) Object.assign(row, { assetType: 'icons', requestedStudioDestination: 'element.icon', name: 'Owner recoverable icon',
 catalogTrashedAt: '2026-11-01T21:00:00Z', catalogPurgeAfter: '2026-12-01T21:00:00Z', catalogRetentionHold: false, catalogSubmissionId: row.id });
if (params.has('templateOutput') && params.has('deskActual')) Object.assign(row, { assetType: 'templates', requestedStudioDestination: 'template.front', semanticRole: 'template-front', name: 'Saved desk Template', sourcePayload: identityTemplate('synthetic-material', '#00ff00') });
if (params.has('templateOutputBack') && params.has('deskActual')) Object.assign(row, { requestedStudioDestination: 'template.back', semanticRole: 'template-back' });
const target = createPipelineReviewTarget(row)!;
if (params.has('published')) target.catalogPublication = { submissionId: row.id, updatedAt: 'registry-epoch' };
const newer = { ...row, id: '10000000-0000-4000-8000-000000000002', name: 'Newer revision must not replace selection', revisionNumber: 2 };
const rows = params.has('missing') ? [newer] : [newer, params.has('stale') ? { ...row, updatedAt: '2026-02-01T00:00:00Z' } : row];
const program = { configured: true, settings: DEFAULT_PIPELINE_PROGRAM_SETTINGS, submissions: rows, votingQueue: [],
  submissionPage: { page: 1, pageSize: 50, total: rows.length }, votingPage: { page: 1, pageSize: 50, total: 0 },
  submissionStatusCounts: Object.fromEntries(PIPELINE_STATUSES.map(status => [status, status === 'published' ? 2 : 0])),
  submissionTypeCounts: Object.fromEntries(PIPELINE_TYPES.map(type => [type, type === 'elementPresets' ? 2 : 0])),
  managedStorageBytes: 0, managedFileCount: 0, totalSubmissionCount: rows.length, totalVoteableCount: 0, activeContributorCount: 0,
  assetTypeSummaries: [], contributions: [], currentContributorIds: [],
} as unknown as PipelineProgramView;
const proof = window as typeof window & { libraryRequests: { url: string; method: string; body?: string }[]; releasePeopleRefresh?: () => void; releaseHeartRead?: () => void; releaseVoteRead?: () => void; voteReadAvailable?: boolean; voteReadUnavailable?: boolean; voteExternalValue?: 'negative'; releaseNewHeartRead?: () => void; heartExactRead?: boolean; releasePersonalRead?: () => void; releasePersonalRemoval?: () => void; releaseCampaignDraftRefresh?: () => void; releaseCampaignDraftPost?: () => void; releaseContributorRefresh?: () => void; contributorRefreshes?: number; releaseInboxRefresh?: () => void; releaseConfigurationRefresh?: () => void; releaseMediaRefresh?: () => void; mediaRefreshes?: number; releaseClassificationRefresh?: () => void; classificationRefreshes?: number; classificationCloses?: number; releaseStylePost?: () => void; releaseEvidencePost?: () => void; libraryNavigations: string[] };
proof.libraryRequests = []; proof.libraryNavigations = [];
const receipt = { id: '30000000-0000-4000-8000-000000000001', assetId: row.registryAssetId, revisionNumber: 2, status: 'submitted', editorialReviewStatus: 'pending', requestFingerprint: 'synthetic-fingerprint' };
let stylePosts = 0; let fixtureVote: {id:string; value:'positive'|'negative'} | null = null;
let noticeLibraryReads = 0;
const queueCatalog: ReturnType<typeof identityCatalog> = { ...identityCatalog(), pipeline: { items: [] } };
const oldBridge = { ...row, id: '10000000-0000-4000-8000-000000000003',
  lineageId: '20000000-0000-4000-8000-000000000002', registryAssetId: 'other-bridge', targetRegistryAssetId: 'other-bridge',
  assetType: 'templates', name: 'Unrelated Bridge Back', revisionNumber: 1,
  sourcePayload: identityTemplate('other-bridge', '#660000') } as PipelineSubmission;
const currentBridge = { ...oldBridge, id: '10000000-0000-4000-8000-000000000004', revisionNumber: 2,
  sourcePayload: identityTemplate('other-bridge', '#006600') };
const deskSearchRows = [row, oldBridge, currentBridge];
if (params.has('deskSearch')) {
  queueCatalog.pipeline = { items: [row, currentBridge].map(submission => ({
    id: submission.registryAssetId!, name: submission.name, assetType: submission.assetType === 'templates' ? 'template' : 'elementPreset',
    submissionId: submission.id, lineageId: submission.lineageId ?? null, updatedAt: 'registry-epoch',
    previewUrl: null, access: 'free', source: 'official', fileSizeBytes: null,
  })) };
  program.submissions = deskSearchRows;
}
const queueRows = Array.from({ length: 15 }, (_, index) => ({ ...row,
  id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  lineageId: index < 2 ? row.lineageId : `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  registryAssetId: index < 2 ? row.registryAssetId : `synthetic-material-${index + 1}`, targetRegistryAssetId: index < 2 ? row.registryAssetId : `synthetic-material-${index + 1}`,
  name: index < 2 ? 'Shared material' : `Material ${index + 1}`,
  description: index === 1 ? 'Pending emerald correction' : 'Published gold specimen',
  contributorDisplayName: index === 1 ? 'Candidate Author' : 'Original Author',
  status: index === 1 ? 'publish_candidate' : 'published', revisionNumber: index === 1 ? 3 : 2,
  sourcePayload: { id: row.registryAssetId, name: row.name, kind: 'material', targets: ['shape'], appearance: { material: { baseColor: index === 1 ? '#00cc88' : '#d5ad54' } } },
} as PipelineSubmission));
if (params.has('noticeTrash')) Object.assign(queueRows[1], {trashedAt:'2026-11-26T12:30:00Z', purgeAfter:'2026-12-26T12:30:00Z', trashActorRole:'voting',trashPreviousStatus:'voting'});
if (params.has('noticeCatalogTrash')) Object.assign(queueRows[1], {catalogTrashedAt:'2026-11-26T12:30:00Z', catalogPurgeAfter:'2026-12-26T12:30:00Z', catalogSubmissionId:queueRows[1].id});
if (params.has('historyTemplate')) {
  const current = { ...identityTemplate('synthetic-material', '#0000ff'), name: 'Current blue Template', templateRevision: 2 };
  const historical = { ...identityTemplate('synthetic-material', '#00ff00'), name: 'Historical green Template', templateRevision: 1 };
  if (params.has('reviewDefaults')) {
    historical.fieldContracts = [{ key: 'name', type: 'text', elementId: 'name', defaultValue: 'Corrected review default' }];
    historical.freeformCanvas!.elements = [{ id: 'name', type: 'text', name: 'Name', content: '{{name:"Original review fallback"}}', x: 10, y: 10, width: 500, height: 100, zIndex: 1 }];
    if (params.has('reviewExample')) historical.templatePreviewData = { name: 'Authored review example' };
    if (params.has('reviewScoped')) {
      historical.fieldContracts.push({ key: 'name', type: 'text', elementId: 'name2', defaultValue: 'Second review default' });
      historical.freeformCanvas!.elements.push({ id: 'name2', type: 'text', name: 'Name 2', content: '{{name:"Original second"}}', x: 10, y: 130, width: 500, height: 100, zIndex: 2 });
      historical.templatePreviewData = { name: params.has('reviewBlank') ? '' : 'Shared review example',
        ...(params.has('reviewScopedOverride') ? { [buildScopedFieldDataKey('name', 'name')]: 'Scoped review example' } : {}) };
    }
  }
  Object.assign(queueRows[0], { assetType: 'templates', name: 'Current blue Template', revisionNumber: 2,
    previewUrl: '/api/templates#synthetic-material', sourcePayload: current });
  Object.assign(queueRows[14], { assetType: 'templates', name: 'Historical green Template', revisionNumber: 1,
    lineageId: row.lineageId, registryAssetId: 'synthetic-material', targetRegistryAssetId: 'synthetic-material',
    previewUrl: '/api/templates#synthetic-material', sourcePayload: params.has('missingHistory') ? null : historical });
  queueCatalog.templates.defaults = [current];
  queueCatalog.pipeline = { items: [{ id: 'synthetic-material', name: current.name, assetType: 'template',
    submissionId: queueRows[0].id, lineageId: row.lineageId ?? null, updatedAt: 'registry-epoch',
    previewUrl: null, access: 'free', source: 'official', fileSizeBytes: null }] };
}
if (params.has('catalogTrashProof')) {
  queueRows.splice(2);
  Object.assign(queueRows[0], { name: 'Catalog-trashed exact icon', assetType: 'icons', requestedStudioDestination: 'element.icon',
    catalogTrashedAt: '2026-11-01T20:42:50Z', catalogPurgeAfter: '2026-12-01T20:42:50Z', catalogRetentionHold: false,
    catalogSubmissionId: queueRows[0].id });
  Object.assign(queueRows[1], { name: 'Private draft control', status: 'draft', registryAssetId: null, targetRegistryAssetId: 'private-draft-control', lineageId: '20000000-0000-4000-8000-000000000099' });
}
const marketingStrategy = { ...DEFAULT_MARKETING_STRATEGY, id: 'synthetic-strategy', version: 1, updatedAt: '2026-01-01T00:00:00Z', updatedBy: 'synthetic-owner' };
const marketingCampaigns = [{ id: 'synthetic-campaign', name: 'Founder Beta Introduction', objective: 'Invite tabletop designers to try their first printable Set.', audienceKey: 'tabletop-designers', offer: 'Create a Set', status: 'active', startsOn: null, endsOn: null, successMetric: 'First completed Set', utmCampaign: 'founder-beta', version: 1, createdBy: 'synthetic-owner', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }];
const campaignPackage = { id: 'synthetic-package', contributorId: params.has('campaignComposer') ? 'synthetic-owner' : 'synthetic-author', contributorEmail: null, contributorName: 'Synthetic author', title: 'Printable Deck Introduction', objective: 'Explain the printable card workflow', destinationUrl: 'https://cardforges.com', productionNote: '', marketingCampaignId: 'synthetic-campaign', audienceKey: 'tabletop-designers', contentPillar: 'product-proof', funnelStage: 'awareness', contentKind: 'demonstration', callToAction: 'Open Desk', creationSource: 'human', utmContent: '', variants: [{ service: 'facebook', text: 'Synthetic package copy', attachments: [] }], associations: [], status: params.has('campaignComposer') ? 'draft' : 'submitted', requestedPublishAt: null, reviewNote: '', reviewedBy: null, submittedAt: '2026-01-01T00:00:00Z', approvedAt: null, version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' } satisfies MarketingContentPackage;
let inboxWritten = false;
let configurationWritten = false;
let ownerCatalogRestored = false;
let campaignDraftWritten = false;
let personalExactReads = 0;
let ownerDecisionWritten = false;
const nativeFetch = window.fetch;
let disconnectAttempts = 0;
window.fetch = async (input, init) => {
  if (params.has('disconnectProof') && String(input).startsWith('/api/project-sources/google-drive')) {
    const method = init?.method ?? 'GET';
    proof.libraryRequests.push({ url: String(input), method, body: typeof init?.body === 'string' ? init.body : undefined });
    if (method === 'DELETE') {
      disconnectAttempts += 1;
      if (params.get('disconnectProof') === 'confirmed') return Response.json({ receipt: 'b'.repeat(64) }, { status: 202 });
      return Response.json({ error: { code: 'google_drive_disconnect_unconfirmed', kind: 'unavailable', message: 'CardForge cannot confirm whether Google revoked access.', retryable: false } }, { status: 503 });
    }
    if (String(input).includes('disconnect=1')) return Response.json({ generation: 'a'.repeat(64) });
    if (method === 'POST') {
      const body = JSON.parse(String(init?.body));
      if (body.action === 'inspect_disconnect') return Response.json({ record: params.get('disconnectProof') === 'changed' ? 'changed' : 'same', google: body.receipt ? 'confirmed' : 'unknown' });
      if (body.action === 'remove_connection_only') return Response.json({ record: 'absent' });
    }
    return Response.json({ connection: { provider: 'google-drive', configured: true, connected: disconnectAttempts === 0, displayName: 'synthetic@example.invalid', rootFolderId: 'folder', status: disconnectAttempts === 0 ? 'active' : 'disconnected', statusNote: null }, projects: [], nextPageToken: null });
  }
  if (params.has('ownerPeople') && String(input).startsWith('/api/owner/people')) {
    const method = init?.method ?? 'GET'; proof.libraryRequests.push({ url: String(input), method, body: typeof init?.body === 'string' ? init.body : undefined });
    if (method === 'DELETE') {
      if (params.get('ownerPeople') === 'uncertain') return Response.json({ error: { message: 'Clerk account deletion is unconfirmed.' }, receipt: { userId: peoplePerson.id, committed: null, outcome: 'uncertain', retryable: false } }, { status: 503 });
      peopleDeleted = true;
      return Response.json({ userId: peoplePerson.id, committed: true, outcome: 'committed', profileReconciled: false, activityRecorded: true, warnings: ['Clerk account deleted; retained-profile reconciliation is incomplete. Use Deactivate retained profile after readback.'] });
    }
    if (method === 'PATCH') return Response.json({ warnings: [] });
    if (peopleDeleted && ++peopleRefreshes === 1) {
      await new Promise<void>(resolve => { proof.releasePeopleRefresh = resolve; });
      return Response.json({ error: { message: 'Synthetic directory refresh unavailable.' } }, { status: 503 });
    }
    const history = peopleRefreshes >= 3;
    return Response.json({ people: { items: [{ ...peoplePerson, ...(history ? { identityState: 'history_only' } : {}) }], total: 1, page: 1, pageSize: 12,
      summary: { accounts: history ? 0 : 1, activeContributors: 1, historyOnly: history ? 1 : 0, needsAttention: history ? 1 : 0 } } });
  }
  const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const requestMethod = init?.method ?? 'GET';
  if (params.has('heartRace') && requestUrl === '/api/pipeline/hearts' && requestMethod === 'POST') {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: String(init?.body ?? '') });
    const writes = proof.libraryRequests.filter(entry => entry.url === requestUrl && entry.method === 'POST').length;
    if (writes === 1) return Response.json({ message: 'Intermediary timeout' }, { status: 408 });
    const requested = JSON.parse(String(init?.body));
    const metric = { lineageId: requested.lineageId, count: requested.hearted ? 5 : 4, hearted: requested.hearted };
    return Response.json({ receipt: { lineageId: requested.lineageId, outcome: 'committed', metric, warnings: [] }, metric });
  }
  if (params.has('heartRace') && requestUrl.startsWith('/api/pipeline/hearts?')) {
    const ids = new URL(requestUrl, location.origin).searchParams.getAll('lineageId');
    const hasWrite = proof.libraryRequests.some(entry => entry.url === '/api/pipeline/hearts' && entry.method === 'POST');
    if (hasWrite && !proof.releaseHeartRead) return new Promise<Response>((resolve, reject) => { proof.releaseHeartRead = () => params.get('heartRace') === 'failure' ? reject(new Error('Old collection failed')) : resolve(Response.json({ metrics: ids.map(lineageId => ({ lineageId, count: 4, hearted: false })) })); });
    if (hasWrite && proof.heartExactRead && !proof.releaseNewHeartRead) return new Promise<Response>(resolve => { proof.releaseNewHeartRead = () => resolve(Response.json({ metrics: ids.map(lineageId => ({ lineageId, count: 5, hearted: true })) })); });
    if (hasWrite) proof.heartExactRead = true;
    return Response.json({ metrics: ids.map(lineageId => ({ lineageId, count: hasWrite ? 5 : 4, hearted: hasWrite })) });
  }
  if (params.has('voteReceipt') && requestUrl.endsWith('/vote') && requestMethod === 'POST') {
    proof.libraryRequests.push({url:requestUrl,method:requestMethod}); campaignDraftWritten=true;
    const mode=params.get('voteReceipt'); const submissionId=requestUrl.split('/').at(-2);
    if(mode==='rejected')return Response.json({error:{code:'pipeline_not_permitted',message:'Native vote rejected'}},{status:403});
    if(mode==='unknownTimeout'||mode==='unknownOpaque')return Response.json({message:'Intermediary response'},{status:mode==='unknownTimeout'?408:403});
    return Response.json({program:mode==='healthy'?{...program,submissions:queueRows}:null,receipt:{submissionId,outcome:mode?.startsWith('unknown')?'uncertain':'committed',warnings:mode==='healthy'?[]:[mode==='invalidation'?'catalog_invalidation_unavailable':'program_refresh_unavailable']}});
  }
  if(params.has('voteReceipt') && requestUrl.startsWith('/api/pipeline/engagement?')) {
    const submissionId=new URL(requestUrl,location.origin).searchParams.get('submissionId'); const mode=params.get('voteReceipt');
    if(mode==='committedPending' && !proof.voteReadAvailable) await new Promise<void>(resolve => { proof.releaseVoteRead = () => { proof.voteReadAvailable = true; resolve(); }; });
    if(proof.voteReadUnavailable||mode==='unknownUnavailable'||mode==='unknownTimeout'||mode==='unknownOpaque'||(mode==='committedUnavailable' && !proof.voteReadAvailable))return Response.json({error:{message:'read unavailable'}},{status:503});
    if(mode==='unknownPartial')return Response.json({submissionId});
    return Response.json({submissionId:mode==='unknownWrongId'?'99999999-9999-4999-8999-999999999999':submissionId,lineageId:row.lineageId,name:'Exact vote revision',revisionNumber:1,status:'published',trashedAt:null,purgeState:null,positiveVotes:mode==='unknownMalformed'?-1:proof.voteExternalValue?2:mode?.startsWith('committed')?3:2,negativeVotes:proof.voteExternalValue?2:1,currentUserVote:proof.voteExternalValue??(mode?.startsWith('committed')?'positive':null),voteIssue:null,heart:null,heartIssue:'Unavailable'});
  }
  if(params.has('voteReceipt') && campaignDraftWritten && requestUrl.startsWith('/api/pipeline/library')) return Response.json({error:{message:'Optional Library read unavailable'}},{status:503});
  if (params.has('personalItemProof') && requestUrl.startsWith('/api/personal-library')) {
    const id = '10000000-0000-4000-8000-000000000001';
    const item = { id, provider: 'google-drive', providerFileId: 'synthetic-file', providerRevision: 'v1', displayName: 'Synthetic indexed artwork', mimeType: 'image/png', role: 'artwork', byteSize: 100, providerModifiedAt: '2026-11-02T00:00:00Z', providerWebViewLink: null, contentHash: null, lastVerifiedAt: '2026-11-02T00:00:00Z', createdAt: '2026-11-02T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z' };
    const mode = params.get('personalItemProof') ?? '';
    const second = { ...item, id: '20000000-0000-4000-8000-000000000002', providerFileId: 'second-file', displayName: 'Second indexed artwork' };
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: String(init?.body ?? '') });
    if (requestMethod === 'DELETE') {
      campaignDraftWritten = true;
      if (mode === 'twoAbsentAck') return Response.json({ receipt: { itemId: requestUrl.split('/').at(-1), outcome: 'absent', committed: false, retryable: false, message: 'The exact index entry is already absent. This request did not remove it.' } }, { status: 404 });
      if (params.get('personalItemProof') === 'deferred') await new Promise<void>(resolve => { proof.releasePersonalRemoval = resolve; });
      if (mode === 'uncertain' || mode === 'absent' || mode === 'readSequence' || mode.startsWith('twoAbsent')) throw new Error('Synthetic lost DELETE response');
      return new Response(null, { status: 204 });
    }
    if (requestUrl.endsWith(id) && mode === 'twoAbsentUnavailable' && ++personalExactReads === 1) return Response.json({ error: { message: 'Synthetic exact read unavailable' } }, { status: 503 });
    if (requestUrl.endsWith(id) && params.get('personalItemProof') === 'readSequence' && ++personalExactReads > 1) {
      await new Promise<void>(resolve => { proof.releasePersonalRead = resolve; });
      return Response.json({ error: { message: 'Synthetic exact read unavailable' } }, { status: 503 });
    }
    if (requestUrl.endsWith(id)) return Response.json({ itemId: id, item: mode === 'absent' || mode.startsWith('twoAbsent') ? null : { itemId: id, provider: item.provider, displayName: item.displayName, mimeType: item.mimeType, role: item.role, byteSize: item.byteSize, providerRevision: item.providerRevision, contentHash: null } });
    if (campaignDraftWritten && (mode === 'refreshFail' || mode === 'twoAbsentRefreshFail')) return Response.json({ error: { message: 'Synthetic index refresh failed' } }, { status: 503 });
    if (params.get('personalItemProof') === 'listMalformed') return Response.json({ items: null, count: 0, limit: 2000 });
    if (params.get('personalItemProof') === 'listEmpty') return Response.json({ items: [], count: 0, limit: 2000 });
    return Response.json({ items: mode.startsWith('twoAbsent') ? [item, second] : [item], count: mode.startsWith('twoAbsent') ? 2 : 1, limit: 2000 }); // Deliberately stale list after confirmed commit.
  }

  if (params.get('campaignDraftReceipt') === 'libraryRefresh' && requestUrl === '/api/marketing-content') {
    if (campaignDraftWritten) return Response.json({error:{message:'Synthetic library readback failed'}},{status:503});
    return Response.json({campaigns:campaignWorkspaceProof});
  }
  if (params.has('campaignDraftReceipt') && requestUrl.startsWith('/api/marketing-content/campaigns')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const mode=params.get('campaignDraftReceipt');
    if(requestMethod==='GET')return Response.json(requestUrl.includes('creation-receipt')?{campaignId:campaignProof.id,campaign:campaignProof,found:true,warning:'Matching current state is not causation.'}:{campaign:campaignProof,canSave:true});
    if(mode==='pendingUnknown') { await new Promise<void>(resolve=>{proof.releaseCampaignDraftPost=resolve;}); return Response.json({error:{message:'Campaign outcome is unconfirmed. Read retained state; do not replay automatically.'}},{status:503}); }
    if(mode==='uncertain'||mode==='createUnknown')return Response.json({error:{message:'Campaign outcome is unconfirmed. Read retained state; do not replay automatically.'}},{status:503});
    if(mode==='unstructured')throw new Error('Synthetic ACK lost');
    if(mode==='rejected')return Response.json({error:{message:'This campaign changed elsewhere. Reload before saving.'}},{status:409});
    campaignDraftWritten = true;
    const create=requestMethod==='POST';
    return Response.json({campaignId:campaignProof.id,campaign:{...campaignProof,version:create?1:2},canSave:true,receipt:{outcome:create?'identity_acknowledged':'committed',committed:create?null:true,identityAcknowledged:true,acknowledgedVersion:create?null:2,readbackComplete:mode!=='readback',warnings:mode==='readback'?['Campaign acknowledgement is retained; independent campaign readback is unavailable.']:create?['Native key reuse does not prove changed content saved.']:[],retryable:false,nextAction:mode==='readback'||create?'read':'none'}});
  }
  if (params.has('contributorReceipt') && String(input) === `/api/pipeline/${row.id}`) {
    const method = init?.method ?? 'GET'; proof.libraryRequests.push({ url: String(input), method, body: String(init?.body ?? '') });
    const kind = params.get('contributorReceipt'); const outcome = kind === 'partial' ? 'metadata_committed_not_submitted' : kind;
    const receipt = { submissionId: row.id, outcome, metadataCommitted: true, submitted: outcome === 'submitted' ? true : outcome === 'uncertain' ? null : false,
      committedMetadataFields: ['semanticRole'], warnings: outcome === 'metadata_committed_not_submitted' ? ['Semantic classification was saved, but submission was rejected.'] : outcome === 'uncertain' ? ['Semantic classification was saved; submission outcome is unconfirmed.'] : [], retryable: false, nextAction: outcome === 'committed' || outcome === 'submitted' ? 'none' : 'read' };
    return Response.json({ receipt, snapshot: null, ...(outcome === 'uncertain' ? { error: { message: 'Exact write outcome is unconfirmed.', retryable: false } } : {}) }, { status: outcome === 'uncertain' ? 503 : 200 });
  }
  if (params.has('dependencyReceipt') && requestUrl.startsWith('/api/owner/studio-dependencies')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const mode = params.get('dependencyReceipt');
    const snapshot = { documentId: '8856f600-6c95-4835-8733-3ecb0ceb951d', revision: 7, contractVersion: 1, complete: true, opaqueReasons: [], state: 'complete' };
    if (requestMethod === 'GET') return Response.json(snapshot);
    if (mode === 'uncertain') return Response.json({ error: { message: 'Reconciliation is unconfirmed. Read exact persisted metadata; do not replay.' } }, { status: 503 });
    if (mode === 'unstructured') throw new Error('Synthetic lost response');
    if (mode === 'conflict') return Response.json({ error: { message: 'Studio revision changed; no newer revision was substituted.' } }, { status: 409 });
    return Response.json({ documentId: snapshot.documentId, revision: snapshot.revision, contractVersion: snapshot.contractVersion, complete: snapshot.complete, opaqueReasons: snapshot.opaqueReasons, snapshot: mode === 'readback' ? null : snapshot, receipt: { outcome: 'committed', committed: true, readbackComplete: mode !== 'readback', activityRecorded: mode !== 'activity', warnings: mode === 'readback' ? ['Reconciliation committed; exact persisted readback is unavailable.'] : mode === 'activity' ? ['Reconciliation committed; Owner activity is incomplete.'] : [], retryable: false, nextAction: mode === 'success' ? 'none' : 'read' } });
  }
  if (params.has('inboxReceipt') && requestUrl.startsWith('/api/owner/contact-requests')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const mode = params.get('inboxReceipt');
    const request = { id: '1f5bd520-ff5c-4e25-bcb3-c1e828c277ab', kind: 'support', name: 'Synthetic sender', email: 'sender@example.invalid', subject: 'Synthetic Inbox workflow', message: 'Synthetic private request text', pageUrl: null, status: inboxWritten ? 'closed' : 'received', resendEmailId: 'synthetic-delivery', createdAt: '2026-11-02T00:00:00Z' };
    if (requestMethod === 'GET') {
      if (inboxWritten && mode === 'refreshFalse') return Response.json({ error: { message: 'Synthetic Inbox unavailable' } }, { status: 503 });
      if (inboxWritten && mode === 'refreshThrow') throw new Error('Synthetic Inbox unavailable');
      if (inboxWritten && mode === 'deferred') await new Promise<void>((_, reject) => { proof.releaseInboxRefresh = () => reject(new Error('Synthetic Inbox unavailable')); });
      return Response.json({ requests: [request] });
    }
    inboxWritten = true;
    if (mode === 'uncertain') return Response.json({ error: { message: 'Status update unconfirmed', retryable: false } }, { status: 503 });
    if (mode === 'unstructured') return new Response('Unknown outcome', { status: 503 });
    return Response.json({ requestId: request.id, status: 'closed', snapshot: { ...request, status: 'closed' }, activityRecorded: mode !== 'activity', receipt: { outcome: 'committed', committed: true, activityRecorded: mode !== 'activity', readbackComplete: true, warnings: mode === 'activity' ? ['Inbox status committed; Owner activity is incomplete.'] : [], retryable: false, nextAction: mode === 'activity' ? 'read' : 'none' } });
  }
  if (params.has('programReceipt') && requestUrl.startsWith('/api/pipeline')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const mode = params.get('programReceipt');
    if (requestMethod === 'GET') {
      if (configurationWritten && mode === 'refreshFalse') return Response.json({ error: { message: 'Program refresh failed' } }, { status: 503 });
      if (configurationWritten && mode === 'refreshThrow') throw new Error('Program refresh failed');
      if (configurationWritten && mode === 'deferred') await new Promise<void>((_, reject) => { proof.releaseConfigurationRefresh = () => reject(new Error('Program refresh failed')); });
      return Response.json({ program });
    }
    configurationWritten = true;
    if (mode === 'uncertain') return Response.json({ error: { message: 'Program outcome unconfirmed', retryable: false } }, { status: 503 });
    if (mode === 'unstructured') return new Response('Unknown reply', { status: 503 });
    program.settings = JSON.parse(String(init?.body)).settings;
    return Response.json({ program, snapshot: { configured: true, settings: program.settings }, receipt: { outcome: 'committed', committed: true, activityRecorded: mode !== 'activity', refreshComplete: true, refreshFailures: [], warnings: mode === 'activity' ? ['Native save confirmed; audit activity is incomplete.'] : [], retryable: false, nextAction: mode === 'activity' ? 'read' : 'none' } });
  }
  if (params.has('routingReceipt') && requestUrl.startsWith('/api/owner/studio-routing')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const mode = params.get('routingReceipt');
    const item = { assetId: 'synthetic-icon', name: 'Synthetic routed icon', assetType: 'icon', url: '', status: 'published', accessTier: 'free', librarySource: 'contributor', pipelineSubmissionId: row.id, studioDestinations: ['element.icon'], compatibleDestinations: ['element.icon'], studioSortOrder: 100, studioFeatured: false, studioRoutingMode: 'automatic' };
    if (requestMethod === 'GET') {
      if (configurationWritten && mode === 'refreshFalse') return Response.json({ error: { message: 'Studio Map refresh failed' } }, { status: 503 });
      if (configurationWritten && mode === 'refreshThrow') throw new Error('Studio Map refresh failed');
      if (configurationWritten && mode === 'deferred') await new Promise<void>((_, reject) => { proof.releaseConfigurationRefresh = () => reject(new Error('Studio Map refresh failed')); });
      return Response.json({ asset: null, page: { items: [item], counts: [], total: 1, page: 1, pageSize: 12, totalPages: 1 } });
    }
    configurationWritten = true;
    if (mode === 'uncertain') return Response.json({ error: { message: 'Placement outcome unconfirmed', retryable: false } }, { status: 503 });
    if (mode === 'unstructured') return new Response('Unknown reply', { status: 503 });
    return Response.json({ ok: true, assetId: item.assetId, snapshot: item, receipt: { outcome: 'committed', committed: true, activityRecorded: mode !== 'activity', refreshComplete: true, refreshFailures: [], warnings: mode === 'activity' ? ['Native save confirmed; audit activity is incomplete.'] : [], retryable: false, nextAction: mode === 'activity' ? 'read' : 'none' } });
  }
  if (params.has('mediaReceipt') && requestUrl.startsWith('/api/owner/pipeline/media-revisions')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const mode = params.get('mediaReceipt');
    const query = new URL(requestUrl, window.location.origin).searchParams;
    const presentation = { schemaVersion: 1, parentSubmissionId: row.id, lineageId: row.lineageId, baseRevisionNumber: 1, baseVersion: 'a'.repeat(32), registryVersion: 'b'.repeat(32), intendedAccessTier: 'free', sourceSha256: 'c'.repeat(64), baseline: { tileMode: 'repeat', seamless: true }, proposed: { tileMode: 'repeat', seamless: true } };
    if (requestMethod === 'GET' && !query.has('submissionKey')) return Response.json({ assetId: row.registryAssetId, name: 'Synthetic texture', sourceUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/%3E', presentation });
    const receipt = { id: 'bc615bd7-07b1-460c-9e25-9d3b13b65ed1', assetId: row.registryAssetId, revisionNumber: 4, status: 'submitted', editorialReviewStatus: 'pending' };
    if (requestMethod === 'GET') {
      if (mode === 'unavailableReceipt') return Response.json({ error: { message: 'Receipt read unavailable', retryable: false } }, { status: 503 });
      return Response.json({ assetId: row.registryAssetId, submissionKey: query.get('submissionKey'), receipt: mode === 'nullReceipt' ? null : receipt });
    }
    const body = JSON.parse(String(init?.body));
    if (mode === 'unstructured') return new Response('Lost provider reply', { status: 503 });
    if (['uncertain','nullReceipt','unavailableReceipt'].includes(mode ?? '')) return Response.json({ error: { message: 'Outcome unconfirmed', retryable: false } }, { status: 503 });
    return Response.json({ assetId: row.registryAssetId, submissionKey: body.submissionKey, receipt, outcome: 'committed', committed: true, activityRecorded: mode !== 'activity', reused: false, cleanupPending: false, warnings: mode === 'activity' ? ['Owner activity recording is incomplete.'] : [], retryable: false, nextAction: mode === 'activity' ? 'read' : 'none' });
  }
  if (params.get('classificationReceipt') === 'libraryFailure' && requestUrl === '/api/catalog') return Response.json({ error: { message: 'Synthetic catalog refresh failed' } }, { status: 503 });
  if (params.has('classificationReceipt') && String(input).startsWith('/api/owner/pipeline/classification')) {
    const method = init?.method ?? 'GET'; proof.libraryRequests.push({ url: String(input), method, body: String(init?.body ?? '') });
    const snapshot = { assetId: row.registryAssetId, name: 'Synthetic published texture', assetType: 'textures', expectedSubmissionId: row.id, expectedLineageId: row.lineageId, expectedRevision: 1,
      expectedSpecialtyTags: ['general'], expectedUseCaseTags: [], expectedSemanticRole: 'texture', expectedVisualFamily: null, expectedVariantKind: 'base', expectedVariantLabel: null, expectedCompatibilityTags: [] };
    if (method === 'GET') return Response.json(snapshot);
    const outcome = params.get('classificationReceipt');
    if (outcome === 'unstructured') return new Response('Unstructured provider failure', { status: 503 });
    if (outcome === 'conflict') return Response.json({ error: { message: 'The published revision or classification changed. Reload before classifying it again.', code: 'pipeline_classification_conflict', retryable: false } }, { status: 409 });
    const uncertain = outcome === 'uncertain';
    return Response.json({ snapshot: outcome === 'readback' ? null : snapshot, receipt: { assetId: row.registryAssetId, expectedSubmissionId: row.id, expectedLineageId: row.lineageId, expectedRevision: 1,
      outcome: uncertain ? 'uncertain' : 'committed', committed: uncertain ? null : true, refreshComplete: !uncertain && outcome !== 'readback',
      warnings: outcome === 'readback' ? ['Exact classification readback is unavailable.'] : uncertain ? ['Native outcome unconfirmed.'] : [], retryable: false, nextAction: uncertain || outcome === 'readback' ? 'read' : 'none' },
      ...(uncertain ? { error: { message: 'Classification outcome is unconfirmed.', retryable: false } } : {}) }, { status: uncertain ? 503 : 200 });
  }

  if (params.has('ownerDecisionReceipt') || params.has('sourceEvidenceReceipt')) {
    proof.libraryRequests.push({ url: requestUrl, method: requestMethod, body: typeof init?.body === 'string' ? init.body : undefined });
    const committedReceipt = { submissionId: row.id, outcome: 'committed', committed: true, refreshComplete: true, refreshFailures: [], activityRecorded: !params.has('sourceEvidenceReceipt'), retryable: false, nextAction: 'read', message: 'Decision committed.' };
    if (params.has('ownerDecisionReceipt') && requestMethod === 'GET' && requestUrl === `/api/pipeline/${row.id}?view=editorial`) {
      return Response.json({ submissionId: row.id, authorNote: '', reviewNote: '', reviewStatus: 'approved', evidenceVersion: 0 });
    }
    if (params.has('ownerDecisionReceipt') && requestUrl.startsWith('/api/pipeline?')) {
      return ownerDecisionWritten ? Response.json({ error: { message: 'Synthetic read refresh failed' } }, { status: 503 }) : Response.json({ program });
    }
    if (requestUrl === `/api/pipeline/${row.id}`) {
      if (requestMethod === 'PUT') {
        ownerDecisionWritten = true;
        if (params.get('ownerDecisionReceipt') === 'uncertain') return Response.json({ error: { message: 'The native decision outcome is unconfirmed.', retryable: false }, receipt: { ...committedReceipt, outcome: 'uncertain', committed: null, refreshComplete: false, activityRecorded: null } }, { status: 503 });
        if (params.get('ownerDecisionReceipt') === 'rejected') return Response.json({ error: { message: 'Exact reviewed evidence changed; decision rejected.', retryable: false } }, { status: 409 });
        if (params.get('ownerDecisionReceipt') === 'missing') return Response.json({ snapshot: null });
        if (params.get('ownerDecisionReceipt') === 'wrongTarget') return Response.json({ receipt: { ...committedReceipt, submissionId: newer.id } });
        if (params.get('ownerDecisionReceipt') === 'inconsistent') return Response.json({ receipt: { ...committedReceipt, committed: null } });
        if (params.get('ownerDecisionReceipt') === 'callbackFalse') return Response.json({ receipt: { ...committedReceipt, nextAction: 'none' }, snapshot: null });
        if (params.get('sourceEvidenceReceipt') === 'uncertain') return new Response('Unstructured failure', { status: 503 });
        const body = JSON.parse(String(init?.body));
        if (params.has('sourceEvidenceReceipt')) await new Promise<void>(resolve => { proof.releaseEvidencePost = resolve; });
        return Response.json({ receipt: committedReceipt, program: null, snapshot: params.has('sourceEvidenceReceipt') ? {
          submissionId: row.id, candidateVersion: 'a'.repeat(32), canRecord: true,
          evidence: { schemaVersion: 1, version: 1, facts: body.sourceReviewEvidence.facts, recordedBy: 'synthetic-owner', recordedAt: '2026-11-02T00:00:00Z' },
        } : null });
      }
      return Response.json({ submissionId: row.id, candidateVersion: 'a'.repeat(32), evidence: null, canRecord: true });
    }
  }

  if (params.has('catalogTrashProof') && String(input).endsWith('/catalog-trash')) {
    proof.libraryRequests.push({ url: String(input), method: init?.method ?? 'GET' });
    if (init?.method && init.method !== 'GET') throw new Error('Read-only recovery reachability proof must not mutate');
    return Response.json({ name: queueRows[0].name, retentionDays: 30, entryReasons: [], reasons: [],
      state: { trashedAt: queueRows[0].catalogTrashedAt, purgeAfter: queueRows[0].catalogPurgeAfter, held: false,
        submissionId: queueRows[0].id, impactFingerprint: 'fixture-fresh-impact' } });
  }
  if (params.has('sharedTrashOwnerRestore')) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    proof.libraryRequests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
    const selected = { ...row, catalogTrashedAt: ownerCatalogRestored ? null : row.catalogTrashedAt, catalogPurgeAfter: ownerCatalogRestored ? null : row.catalogPurgeAfter };
    if (url.startsWith('/api/pipeline/library?scope=shared&trash=trashed')) {
      const page = Number(new URL(url, location.origin).searchParams.get('page') ?? 1);
      const item = { id: row.id, lineageId: row.lineageId, name: row.name, description: 'Public description', assetType: 'icons', status: 'published', revisionNumber: 1,
        catalogTrashedAt: row.catalogTrashedAt, catalogPurgeAfter: row.catalogPurgeAfter, catalogRetentionHold: false, catalogSubmissionId: row.id,
        trashedAt: null, purgeAfter: null, trashActorRole: null, trashPreviousStatus: null, publicationRetained: true, positiveVotes: 0, negativeVotes: 0, ownedByViewer: true };
      const items = page === 1 ? Array.from({length:12}, (_,index) => ({ ...item, id: `10000000-0000-4000-8000-${String(index+10).padStart(12,'0')}`, name: `Other icon ${index}` })) : ownerCatalogRestored ? [] : [item];
      return Response.json({ sharedTrash: { items, total: ownerCatalogRestored ? 12 : 13, page, pageSize: 12 } });
    }
    if (url.endsWith('/catalog-trash')) {
      if (method === 'POST') { const command = JSON.parse(String(init?.body)); if (command.action !== 'restore' || command.expected.impactFingerprint !== 'fresh-owner-impact') throw new Error('Unexpected recovery command'); ownerCatalogRestored = true; }
      return Response.json({ name: row.name, retentionDays:30, reasons:[], entryReasons:[], state: {
        identity: { submissionId: row.id, lineageId: row.lineageId, registrySubmissionId: row.id, revisionHighWater: 1 }, impactFingerprint:'fresh-owner-impact',
        trashedAt: ownerCatalogRestored ? null : row.catalogTrashedAt, purgeAfter: ownerCatalogRestored ? null : row.catalogPurgeAfter, held:false } });
    }
    if (url.startsWith('/api/pipeline?') || url.startsWith('/api/pipeline/library')) return Response.json({ program: { ...program, submissions:[selected], votingQueue:[] } });
    if (url.startsWith('/api/pipeline/hearts?')) return Response.json({metrics:[]});
    if (url === '/api/catalog') return Response.json(queueCatalog);
    return Response.json({error:{message:'Excluded provider'}},{status:503});
  }
  if (params.has('sharedTrashProof')) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    if (url.startsWith('/api/pipeline/library?scope=shared&trash=trashed')) { proof.libraryRequests.push({url,method:'GET'}); return Response.json({ sharedTrash: {
      total: 1, page: 1, pageSize: 12, items: [{ id: row.id, lineageId: row.lineageId, name: 'Recoverable shared card back',
        description: 'Public description', assetType: 'elementPresets', status: 'archived', revisionNumber: 1,
        trashedAt: '2026-10-31T18:00:00Z', purgeAfter: '2026-11-30T18:00:00Z',
        trashActorRole: 'contributor', trashPreviousStatus: 'voting', publicationRetained: true,
        positiveVotes: 2, negativeVotes: 1, ownedByViewer: false }] } }); }
    if (url === '/api/pipeline/library') return Response.json({ program: { ...program, submissions: [] } });
    if (url.startsWith('/api/pipeline/engagement?')) return Response.json({
      submissionId: row.id, lineageId: row.lineageId, name: 'Recoverable shared card back',
      revisionNumber: 1, status: 'archived', trashedAt: '2026-10-31T18:00:00Z', purgeState: null,
      positiveVotes: 2, negativeVotes: 1, currentUserVote: null,
      voteIssue: params.has('sharedDenied') ? 'Voting not permitted' : null, heart: null, heartIssue: null });
    if (url.endsWith('/lifecycle')) {
      if (method === 'POST') { proof.libraryRequests.push({ url, method, body: String(init?.body ?? '') }); return Response.json({ error: { message: 'Not permitted' } }, { status: 403 }); }
      return Response.json({ name: 'Recoverable shared card back', state: {
        scope: 'revision', submissionId: row.id, lineageId: row.lineageId, revisionNumber: 1,
        registrySubmissionId: null, revisionHighWater: 2, recoveryVersion: '2', status: 'archived',
        updatedAt: '2026-10-31T18:00:00Z', trashedAt: '2026-10-31T18:00:00Z',
        purgeAfter: '2026-11-30T18:00:00Z', held: false },
        retentionDays: 30, trashActor: 'owner', trashReasons: ['revision_already_trashed'],
        restoreReasons: ['owner_recovery_required'], canHold: false,
        publicationRetained: true, sourceUncertainty: null });
    }
    if (url.endsWith('/vote') && method === 'POST') {
      proof.libraryRequests.push({ url, method, body: String(init?.body ?? '') });
      return params.has('sharedDenied') ? Response.json({ error: { message: 'Voting not permitted' } }, { status: 403 }) : Response.json({ receipt: { submissionId: url.split('/').at(-2), outcome: 'committed', warnings: [] } });
    }
    if (url.startsWith('/api/pipeline/hearts?')) return Response.json({ metrics: [] });
    if (url === '/api/catalog') return Response.json(queueCatalog);
  }
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (params.has('noticeProof') && url.endsWith('/vote') && init?.method === 'POST') { const id=url.split('/').at(-2)!; fixtureVote={id,value:JSON.parse(String(init.body)).voteValue}; proof.libraryRequests.push({url,method:'POST'}); return Response.json({receipt:{submissionId:id,outcome:'committed',warnings:[]}}); }
  if (params.has('noticeMissingEverywhere') && url.startsWith('/api/pipeline/library?scope=shared')) return Response.json({sharedTrash:{total:0,page:1,pageSize:50,items:[]}});
  if ((params.has('noticeTrash') || params.has('noticeCatalogTrash')) && url.startsWith('/api/pipeline/library?scope=shared')) { const item=queueRows[1]; return Response.json({sharedTrash:{total:1,page:1,pageSize:50,items:[{...item,ownedByViewer:false,publicationRetained:false}]}}); }
  if (params.has('noticeProof') && url === '/api/pipeline/review-notices') { const entry = queueRows[params.has('noticeHistory') ? 0 : 1]; return Response.json({items:[{submissionId:entry.id,lineageId:entry.lineageId,name:entry.name,revisionNumber:entry.revisionNumber,submittedAt:entry.submittedAt}]}); }
  if (params.has('noticeProof') && url.startsWith('/api/pipeline/engagement?')) {
    if (params.has('noticeRevoked')) return Response.json({}, {status:403});
    const selected = queueRows.find(candidate => candidate.id === new URL(url, location.origin).searchParams.get('submissionId'))!;
    return Response.json({submissionId:selected.id,lineageId:selected.lineageId,name:selected.name,revisionNumber:selected.revisionNumber,status:selected.status,trashedAt:selected.trashedAt??null,purgeState:null,positiveVotes:0,negativeVotes:0,currentUserVote:fixtureVote?.id === selected.id ? fixtureVote.value : null,voteIssue:null,heart:null,heartIssue:null});
  }
  if ((params.has('deskActual') || (params.has('queueActual') && params.has('deskDrive'))) && (!init?.method || init.method === 'GET')) {
    if (params.has('deskSearch') && url === '/api/catalog') return Response.json(queueCatalog);
    if(params.has('deskDrive') && url.startsWith('/api/project-sources/google-drive')) return Response.json({connection:{provider:'google-drive',configured:true,connected:true,displayName:'Synthetic Drive',rootFolderId:'folder',status:'active',statusNote:null,lastVerifiedAt:null},projects:[{provider:'google-drive',accountId:'synthetic-account',fileId:'synthetic-drive-file',workId:'synthetic-drive-work',name:'Synthetic Drive Set.cardforge',providerRevision:'head:'+'a'.repeat(64),projectRevision:'b'.repeat(64),modifiedAt:'2026-10-30T00:00:00Z',size:100,webViewLink:'https://drive.google.com/file/d/synthetic-drive-file',thumbnailLink:null}],nextPageToken:null});
    if (url === '/api/pipeline/my-published') return Response.json({submissions:params.has('deskSearch')?deskSearchRows:[row]});
    if (url === '/api/catalog/studio-bootstrap') return Response.json({...queueCatalog,studioDefaults:{defaultTemplateId:null}});
    if (url !== '/api/catalog' && !url.startsWith('/api/pipeline?') && !url.startsWith('/api/owner/pipeline/')) return Response.json({error:{code:'fixture_unavailable',kind:'unavailable',message:'Provider excluded from isolated Desk proof',retryable:false}},{status:503});
  }
  if ((params.has('queueActual') || params.has('campaignActual')) && (!init?.method || init.method === 'GET')) {
    if (url === '/api/owner/marketing') return Response.json({ marketing: { configured: true, strategy: marketingStrategy, campaigns: marketingCampaigns, destinations: [], connections: [], meta: { configured: true, publishingEnabled: false, missing: [] } } });
    if (url === '/api/marketing-content') return Response.json({ campaigns: { currentUserId: 'synthetic-owner', isOwner: !params.has('campaignContributor'), scopes: params.has('campaignComposer') ? ['campaigns.draft'] : [], campaigns: [campaignPackage], campaignMedia: [], campaignMediaSummary: { mediaCount: 0, protectedBytes: 0, derivativeBytes: 0, unusedMediaCount: 0 }, campaignMediaPage: { total: 0, page: 1, pageSize: 20 }, publishJobs: [], marketingStrategy, marketingCampaigns } });
    if (url === '/api/catalog/studio-bootstrap') return Response.json({ ...queueCatalog, studioDefaults: { defaultTemplateId: null } });
    if (url === '/api/catalog') {
      if (params.has('catalogFailure')) return Response.json({ error: { code: 'catalog_unavailable', kind: 'unavailable', message: 'Catalog unavailable', retryable: true } }, { status: 503 });
      if (params.has('catalogMissing') || params.has('catalogLoading')) return new Promise<Response>(() => {});
      return Response.json(queueCatalog);
    }
    if (url === '/api/pipeline/library') {
      noticeLibraryReads++;
      const submissions = params.has('noticeTrash') || params.has('noticeCatalogTrash') ? queueRows.filter(candidate => !candidate.trashedAt && !candidate.catalogTrashedAt)
        : params.has('noticeMissingEverywhere') || params.has('noticeStaleLibrary') && noticeLibraryReads === 1 ? queueRows.filter(candidate => candidate.id !== queueRows[1].id) : queueRows;
      return params.has('noticeUnavailable') ? Response.json({error:{message:'Synthetic Pipeline unavailable'}},{status:503}) : Response.json({ program: { ...program, submissions } });
    }
    if (url.startsWith('/api/pipeline/hearts?')) return Response.json({ metrics: [] });
    if (!url.startsWith('/api/pipeline?')) return Response.json({ error: { code: 'fixture_unavailable', kind: 'unavailable', message: 'Provider excluded from isolated Library proof', retryable: false } }, { status: 503 });
  }
  if (params.has('globalSettingsSave') && url === '/api/pipeline' && init?.method === 'PUT') {
    proof.libraryRequests.push({url,method:'PUT',body:String(init.body)});
    program.settings = JSON.parse(String(init.body)).settings;
    return Response.json({program, snapshot:{configured:true,settings:program.settings},receipt:{outcome:'committed',committed:true,activityRecorded:true,refreshComplete:true,refreshFailures:[],warnings:[],retryable:false,nextAction:'none'}});
  }
  if (params.has('submit') && url.startsWith('/api/owner/pipeline/style-revisions')) {
    proof.libraryRequests.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
    if (init?.method === 'POST') {
      stylePosts += 1;
      if (params.get('submit') === 'busy') await new Promise<void>(resolve => { proof.releaseStylePost = resolve; });
      if (params.get('submit')?.startsWith('uncertain') && stylePosts === 1) return Response.json({ error: { code: 'style_library_unavailable', kind: 'unavailable', message: 'The submission may have succeeded; retain this attempt.', retryable: true } }, { status: 503 });
      return Response.json(receipt);
    }
    if (url.includes('submissionKey=')) return Response.json({ receipt: params.get('submit') === 'uncertainRetry' && stylePosts === 1 ? null : receipt });
  }
  if (url.startsWith('/api/owner/pipeline/media-revisions?')) return Response.json({ assetId: row.registryAssetId, name: row.name, sourceUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E', presentation: {
    schemaVersion: 1, parentSubmissionId: params.has('mediaStale') ? newer.id : row.id, lineageId: row.lineageId, baseRevisionNumber: params.has('mediaStale') ? 2 : 1,
    baseVersion: 'a'.repeat(32), registryVersion: 'b'.repeat(32), intendedAccessTier: 'free', sourceSha256: 'c'.repeat(64), baseline: { tileMode: 'repeat', seamless: false }, proposed: { tileMode: 'repeat', seamless: false },
  } });
  if ((!init?.method || init.method === 'GET') && url === '/api/catalog') return Response.json({ pipeline: { items: [{ id: row.registryAssetId, lineageId: row.lineageId, submissionId: row.id, updatedAt: params.has('publicationChanged') ? 'new-registry-epoch' : 'registry-epoch' }] } });
  if ((!init?.method || init.method === 'GET') && url.startsWith('/api/pipeline?')) {
    if (params.has('queue') || params.has('queueActual')) {
      proof.libraryRequests.push({ url, method: 'GET' });
      const filters = new URL(url, location.origin).searchParams;
      const query = (filters.get('query') ?? '').toLowerCase();
      const filtered = queueRows.filter(row => (!params.has('catalogTrashProof') || (filters.get('trash') ?? 'active') === 'all'
          || ((filters.get('trash') ?? 'active') === 'trashed') === Boolean(row.catalogTrashedAt || row.trashedAt))
        && (!filters.get('assetType') || filters.get('assetType') === 'all' || row.assetType === filters.get('assetType'))
        && (!filters.get('status') || filters.get('status') === 'all' || row.status === filters.get('status'))
        && [row.name, row.description, row.contributorDisplayName, row.registryAssetId].join(' ').toLowerCase().includes(query));
      const page = Number(filters.get('page') ?? 1); const pageSize = Number(filters.get('pageSize') ?? 12);
      return Response.json({ program: { ...program, submissions: filtered.slice((page - 1) * pageSize, page * pageSize),
        submissionPage: { total: filtered.length, page, pageSize } } });
    }
    return Response.json({ program });
  }
  if ((!init?.method || init.method === 'GET') && (url.startsWith('/api/owner/pipeline/style-revisions?') || url.startsWith('/api/owner/pipeline/template-revisions?'))) return Response.json({
    expectedBase: { assetId: row.registryAssetId, lineageId: row.lineageId, parentSubmissionId: params.has('historical') ? newer.id : row.id,
      baseRevisionNumber: params.has('historical') ? 2 : 1, revisionHighWater: 2, parentContentVersion: 'a'.repeat(32), registryContentVersion: 'b'.repeat(32) },
    template: { id: row.registryAssetId, name: 'Synthetic Template', aspectRatio: '63:88', freeformCanvas: { width: 630, height: 880, elements: [] }, templateLineageId: row.lineageId, templateRevision: 1 },
    style: { id: row.registryAssetId, kind: 'material', name: row.name, targets: ['shape'], appearance: { material: { baseColor: '#ebd39f' } } },
  });
  return nativeFetch(input, init);
};
function Proof() {
  const [mode, setMode] = useState<'review' | 'global' | 'revise' | null>(params.has('template') ? 'revise' : null);
  const [closeBlocked, setCloseBlocked] = useState<string | null>(null);
  const [blockedNotice, setBlockedNotice] = useState(false);
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false); const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const close = () => { setMode(null); setDirty(false); setConfirm(false); requestAnimationFrame(() => trigger.current?.focus()); };
  return <EnvironmentShell ariaLabel="Isolated Library composition proof" brand={{ src: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E', alt: 'Fixture' }}
    viewer={{ owner: true, signedIn: true, contributor: true }} zones={ENVIRONMENT_ZONES.filter(zone => zone.id === 'library')} activeZone="library" viewportPolicy="desk" primaryScroll="contained"
    presentation={{ mode: mode ? 'task' : 'browse', focusDepth: 'zone' }} detail={null}
    actionContext={{ kind: 'pipeline-asset', actionSources: [{ id: row.id, label: 'Selected revision', source: 'provider-native', currentRevisionAvailable: true }] }}
    actions={[createLibraryReviewAction()]} statusContent="Synthetic revision 1" footerContent={null} onCommand={() => {}} onCloseDetail={() => {}}
    onAction={() => { trigger.current = document.activeElement as HTMLElement; setMode('review'); }}>
    <h1>Isolated Library composition proof</h1><button onClick={() => { close(); }}>Leave Library</button><input aria-label="Library search" defaultValue="material" />
    <button onClick={() => { trigger.current = document.activeElement as HTMLElement; setMode('global'); }}>Pipeline operations</button>
    {mode ? <EnvironmentToolLayer id="library-context-proof" presentation={mode === 'global' ? 'inline' : 'sheet'} title={mode === 'global' ? 'Pipeline operations' : 'Review & manage'} eyebrow="Library" summary="Synthetic selected revision 1" closeLabel="Close Pipeline tool" onClose={close} dirty={dirty} closeBlocked={Boolean(closeBlocked)} onDirtyCloseRequest={() => { if (closeBlocked) setBlockedNotice(true); else setConfirm(true); }}><div className="w-full min-w-0 overflow-auto">
      {blockedNotice && closeBlocked ? <p role="status">{closeBlocked}</p> : null}{draft ? <pre data-testid="local-template-draft">{draft}</pre> : null}{confirm ? <div role="alertdialog" aria-label="Unsaved changes"><p>Discard changes?</p><button onClick={() => setConfirm(false)}>Keep editing</button><button onClick={close}>Discard changes</button></div> : null}
      {mode === 'revise' ? <LibraryRevisionEntry target={target} kind={params.has('template') ? 'templates' : 'elementPresets'} onDirtyChange={setDirty} onCloseBlockedChange={setCloseBlocked} onTemplateDraft={value => setDraft(JSON.stringify(value))} /> : <OwnerContributorProgramPanel target={mode === 'global' ? undefined : target} onDirtyChange={setDirty} onRevise={() => setMode('revise')} onSelectionMutated={params.get('ownerDecisionReceipt') === 'callbackFalse' ? async () => false : undefined} />}
    </div></EnvironmentToolLayer> : null}</EnvironmentShell>;
}
function QueueProof() {
  const [revisions, setRevisions] = useState(false); const [query, setQuery] = useState('');
  const [selection, setSelection] = useState(createSelectionSession);
  const [target, setTarget] = useState<PipelineReviewTarget | undefined>();
  const [dirty, setDirty] = useState(false); const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLElement | null>(null); const searchRef = useRef<HTMLInputElement>(null);
  const owner = !params.has('contributor') && !params.has('signedOut');
  const queue = useLibraryRevisionQueue({ enabled: owner && revisions, query, catalog: params.has('catalogMissing') ? null : queueCatalog, catalogLoading: params.has('catalogLoading'), catalogFailure: params.has('catalogFailure') ? { message: 'Catalog unavailable', retryable: true, kind: 'unavailable', code: 'catalog_unavailable', correlationId: null } : null });
  const shared = { publishedItems: [], pipelineItems: projectPipelineLibraryObjects({ ...program, submissions: queueRows }, null), program };
  const projection = { query, setQuery, sort: 'recent', setSort: () => {}, items: [], visibleItems: [], failures: [], isLoading: false, savedViews: [], saveView: async () => true, applySavedView: () => {} };
  const view = useUnifiedLibraryView({ activeScope: 'pipeline', pipelineAccess: true, projection: projection as never, shared: shared as never, sharedType: 'all', revisionPage: owner && revisions ? queue : undefined });
  const close = () => { setTarget(undefined); setDirty(false); setConfirm(false); requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true })); };
  return <main style={{ padding: 12 }}>
    {owner ? <LibraryRevisionQueueControls revisions={revisions} queue={queue} onModeChange={setRevisions} /> : null}
    <input ref={searchRef} aria-label="Search Library" value={query} onChange={event => setQuery(event.target.value)} />
    <LibraryCollection {...view} serverFiltered={revisions} activeScope="pipeline" campaignTargetId={null} canReview={false} canSubmit={false}
      cardsFor={() => []} density="gallery" heartMetrics={{}} voteMetrics={{}} heartMetricsFailed={true} heartBlocked={false} heartMetricsLoading={false} heartingId={null}
      isSignedIn={!params.has('signedOut')} isOwner={owner} isSelfVoteBlocked={() => true} onDensityChange={() => {}}
      onOpenContribution={() => {}} onSelect={item => setSelection(current => ({ ...current, objectId: item.id }))} onOpenDetail={item => { if (!owner) return; trigger.current = document.activeElement as HTMLElement; setTarget(libraryReviewSelection(item, queueRows) ?? undefined); }}
      onPersonalAction={() => {}} onPublishedAction={() => {}} onRefresh={queue.refresh} onToggleHeart={() => {}} onVote={() => {}}
      personalActions={() => []} publishedRevisionByLineage={new Map()} projection={projection as never} scopeDefinition={{ label: 'Pipeline', description: 'Synthetic Library revision queue' }}
      selection={selection} sharedType="all" sharedTypes={[]} templateFor={() => null} isVoteBlocked={() => false} onSharedTypeChange={() => {}} />
    {target ? <EnvironmentToolLayer id="queue-review" title="Review & manage" eyebrow="Library" summary="Exact selected revision" closeLabel="Close revision review" presentation="sheet" onClose={close} dirty={dirty} onDirtyCloseRequest={() => setConfirm(true)}>
      {confirm ? <div role="alertdialog"><button onClick={() => setConfirm(false)}>Keep editing</button><button onClick={close}>Discard changes</button></div> : null}
      <OwnerContributorProgramPanel target={target} onDirtyChange={setDirty} />
    </EnvironmentToolLayer> : null}
  </main>;
}
function RailPortalAccountProof() {
  const [open, setOpen] = useState(false);
  const container = usePortalRoot();
  useEffect(() => {
    if (!open) return;
    const mount = document.createElement('div');
    (container() ?? document.body).appendChild(mount);
    const root = createRoot(mount);
    root.render(<div role="dialog" aria-label="Account"><button type="button" autoFocus onClick={() => { document.body.dataset.accountAction = 'manage'; }}>Manage account</button><button type="button">Sign out</button></div>);
    return () => { queueMicrotask(() => { root.unmount(); mount.remove(); }); };
  }, [container, open]);
  return <button type="button" onClick={() => setOpen(true)}>Open user menu</button>;
}
function RailProof() {
  const [zone, setZone] = useState<'desk' | 'library' | 'profile'>(() => params.get('rail') as 'desk' | 'library' | 'profile');
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const railRouter = { ...fixtureRouter, push: (href: string) => {
    const section = new URL(href, location.origin).searchParams.get('section');
    setZone(section === 'library' || section === 'profile' ? section : 'desk'); setQuery('');
  } };
  return <AppRouterContext.Provider value={railRouter}><div onClickCapture={event => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (link instanceof HTMLAnchorElement && new URL(link.href).pathname === '/account') {
      event.preventDefault(); event.stopPropagation(); railRouter.push(link.href);
    }
  }}><EnvironmentShell ariaLabel="Native shared rail proof" brand={{ src: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E', alt: 'Fixture' }} viewer={{ owner: false, signedIn: true, contributor: false }} zones={ENVIRONMENT_ZONES.filter(item => ['desk', 'library', 'profile'].includes(item.id))} activeZone={zone} viewportPolicy="desk" primaryScroll="contained" presentation={{ mode: 'browse', focusDepth: 'zone' }} detail={null} actions={[]} primaryAction={zone === 'profile' ? undefined : createLibraryZoneAction('library.create-set', 'New Set')} showPrimaryAction={zone !== 'profile'} accountControlLabel={zone === 'profile' ? undefined : 'Account and notifications'} accountControl={params.get('railAuth') === 'portal' ? <RailPortalAccountProof /> : params.has('railAuth') ? <PublicAuthControlContent state={params.get('railAuth') === 'connecting' ? 'connecting' : 'signed-out'} returnTo="/account" /> : <button aria-label="Profile" style={{ width: 44, height: 44, flexShrink: 0 }}>P</button>} search={<EnvironmentSearch label={`Search ${zone}`} value={query} onChange={setQuery} inputRef={searchRef} />} onCommand={() => searchRef.current?.focus()} onAction={() => {}} onCloseDetail={() => {}} statusContent="Local storage ready" footerContent="Synthetic account control; no provider session"><p>Native shell layout proof</p></EnvironmentShell></div></AppRouterContext.Provider>;
}
const campaignProof:MarketingContentPackage={...campaignPackage,id:'10000000-0000-4000-8000-000000000001',marketingCampaignId:'20000000-0000-4000-8000-000000000001',contributorId:'different-contributor',status:'draft',utmContent:'synthetic-proof',productionNote:'Synthetic source context'};
const campaignWorkspaceProof:MarketingContentWorkspaceView = {currentUserId:'synthetic-owner',isOwner:true,scopes:['campaigns.draft'],campaigns:[campaignProof],campaignMedia:[],campaignMediaSummary:{mediaCount:0,protectedBytes:0,derivativeBytes:0,unusedMediaCount:0},campaignMediaPage:{total:0,page:1,pageSize:24},publishJobs:[],marketingStrategy,marketingCampaigns:marketingCampaigns.map(row=>({...row,id:campaignProof.marketingCampaignId,status:'active' as const,audienceKey:campaignProof.audienceKey}))};
function CampaignDraftReceiptProof(){
 const mode=params.get('campaignDraftReceipt');
 return <CampaignWorkspace workspace={campaignWorkspaceProof} initialCampaignId={mode?.startsWith('create')?'new':undefined} onRefresh={async()=>{if(mode==='refreshFalse')return false;if(mode==='refreshThrow')throw new Error('Synthetic refresh failed');if(mode==='deferred')await new Promise<void>((_,reject)=>{proof.releaseCampaignDraftRefresh=()=>reject(new Error('Synthetic refresh failed'));});}}/>;
}
const mount = document.createElement('div'); document.body.append(mount); const fixtureRouter = { bfcacheId: 'isolated-library', back: () => history.back(), forward: () => history.forward(), refresh: () => {}, push: (href: string) => { proof.libraryNavigations.push(href); }, replace: () => {}, prefetch: async () => {} };
function ClassificationLibraryRefreshProof() {
  const shared = useLibrarySharedProjection({ pipelineEnabled: false, activeScope: 'published' });
  return <PublishedClassificationEditor assetId={row.registryAssetId!} onClose={() => { proof.classificationCloses = (proof.classificationCloses ?? 0) + 1; }} onSaved={shared.refresh} />;
}
function MediaReceiptProof() {
  return <MediaPresentationRevision assetId={row.registryAssetId!} onCreated={async () => {
    proof.mediaRefreshes = (proof.mediaRefreshes ?? 0) + 1;
    if (params.get('mediaReceipt') === 'refreshFalse') return false;
    if (params.get('mediaReceipt') === 'refreshThrow') throw new Error('Synthetic refresh failed');
    if (params.get('mediaReceipt') === 'deferred') await new Promise<void>((_, reject) => { proof.releaseMediaRefresh = () => reject(new Error('Synthetic refresh failed')); });
  }} />;
}
createRoot(mount).render(<><Toaster />{params.has('linkedLocationProof') ? <ProjectWorkLocationDialog open onOpenChange={() => {}} isSignedIn canUseProjectFiles driveConnected localFolderSupported={false} driveAvailabilityMessage={params.has('missingBaseline') ? 'Cannot compare this browser copy with Drive.' : null} target={{ name: 'Disposable linked Set', localSetId: 'set-proof', locations: ['device', 'google-drive'], driveFileId: 'drive-file-proof' }} /> : params.has('storageContentsProof') ? <StorageLocationProvider isSignedIn canUseProjectFiles projection={{ items: [{ id: 'set:linked', kind: 'set', name: 'Disposable linked Set', locations: [{ source: 'device', status: 'available', label: 'This device' }, { source: 'google-drive', status: 'attached', label: 'Google Drive' }], references: { localSetId: 'set-linked', driveFileId: 'drive-file-12345', driveFileName: 'Original Drive File.cardforge', driveAccountId: 'account-a', driveProviderRevision: 'head:' + 'a'.repeat(64), driveProjectRevision: 'b'.repeat(64) } }], sourceStatuses: [{ id: 'workspace', phase: 'ready', failure: null }, { id: 'device-assets', phase: 'ready', failure: null }, { id: 'google-drive', phase: 'ready', failure: null }], refresh: () => {}, driveConnection: { connected: true, accountId: 'account-a', rootFolderId: 'folder-12345' }, localFolderSupported: false } as never}><LibraryStorageConnectionsTool workspaceStorage={<p>Device controls</p>} googleDriveProjects={<p>Project folder: QA folder</p>} localProjectFolder={<p>Folder controls</p>} connectedAssets={<p>Assets</p>} /></StorageLocationProvider> : params.has('disconnectProof') ? <AppRouterContext.Provider value={fixtureRouter}><SearchParamsContext.Provider value={params}><GoogleDriveProjectStoragePanel canUseProjectFiles isSignedIn persistenceScope="account:isolated-disconnect-proof" /></SearchParamsContext.Provider></AppRouterContext.Provider> : params.has('ownerPeople') ? <OwnerPeoplePanel currentOwnerId="synthetic-owner" /> : params.has('personalItemProof') ? <ConnectedPersonalLibraryPanel canUseConnectedStorage isSignedIn /> : params.has('campaignDraftReceipt') ? (params.get('campaignDraftReceipt')==='libraryRefresh'?<CampaignLibraryWorkspace />:<CampaignDraftReceiptProof />) : params.has('contributorReceipt') ? <PipelineSubmissionEditPanel submission={{ ...row, assetType: 'templates', status: 'draft', editorialReviewStatus: 'pending', semanticRole: 'template-front', requestedStudioDestination: 'template.front', specialtyTags: ['games'], useCaseTags: ['tcg'] }} onCancel={() => {}} onUpdated={async () => { proof.contributorRefreshes = (proof.contributorRefreshes ?? 0) + 1; await new Promise<void>((_, reject) => { proof.releaseContributorRefresh = () => reject(new Error('Synthetic Library refresh unavailable')); }); }} /> : params.has('dependencyReceipt') ? <OwnerStudioDependencyPanel /> : params.has('inboxReceipt') ? <OwnerInboxPanel /> : params.has('programReceipt') ? <OwnerContributorProgramPanel /> : params.has('routingReceipt') ? <OwnerStudioRoutingPanel /> : params.has('mediaReceipt') ? <MediaReceiptProof /> : params.get('classificationReceipt') === 'libraryFailure' ? <ClassificationLibraryRefreshProof /> : params.has('classificationReceipt') ? <PublishedClassificationEditor assetId={row.registryAssetId!} onClose={() => { proof.classificationCloses = (proof.classificationCloses ?? 0) + 1; }} onSaved={async () => { proof.classificationRefreshes = (proof.classificationRefreshes ?? 0) + 1; if (params.get('classificationReceipt') === 'committed') await new Promise<void>((_, reject) => { proof.releaseClassificationRefresh = () => reject(new Error('Synthetic Library refresh unavailable')); }); }} /> : params.has('sourceEvidenceReceipt') ? <SourceReviewEvidence submissionId={row.id} onVersionChange={() => {}} onRecorded={async () => { throw new Error('Synthetic refresh rejected'); }} /> : params.has('rail') ? <RailProof /> : params.has('deskActual') ? <AppRouterContext.Provider value={fixtureRouter}><SearchParamsContext.Provider value={params}><WorkspaceUpdatesBoundary scope="account:isolated-desk-proof"><Desk businessIdentity={{} as never} persistenceScope="account:isolated-desk-proof" initialFocusedWorkId={params.has('deskMenu') ? null : `pipeline:${row.lineageId}`} initialContributorAccess={EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE} experience={{signedIn:true,owner:true,plan:'designer',capabilities:{canUseProjectFiles:params.has('deskDrive')},contributor:{active:true,canSubmit:true,canReview:true,canPublish:true,canDraftCampaigns:false}} as AccountExperienceProjection} /></WorkspaceUpdatesBoundary></SearchParamsContext.Provider></AppRouterContext.Provider> : (params.has('queueActual') || params.has('campaignActual')) ? <AppRouterContext.Provider value={fixtureRouter}><SearchParamsContext.Provider value={params}><WorkspaceUpdatesBoundary scope="account:isolated-library-fixture"><UnifiedAccountLibrary
  experience={{ signedIn: true, owner: !params.has('campaignContributor') && !params.has('sharedTrashProof') && !params.has('noticeContributor'), plan: 'designer', capabilities: { canUseProjectFiles: params.has('deskDrive') }, contributor: { active: true, canSubmit: true, canReview: true, canPublish: !params.has('noticeContributor'), canDraftCampaigns: true } } as AccountExperienceProjection}
  businessIdentity={{} as never} persistenceScope="account:isolated-library-fixture" />
</WorkspaceUpdatesBoundary></SearchParamsContext.Provider></AppRouterContext.Provider> : params.has('queue') ? <QueueProof /> : <Proof />}</>);

