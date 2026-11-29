"use client";

import { useEffect, useState } from 'react';
import { Boxes, Cloud, FolderOpen, ImageIcon, RefreshCcw, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';

import type { CardFace } from '@/domain/cards';
import type { DisplayCard } from '@/domain/rendering';
import { hasCardBacking } from '@/domain/rendering';
import type { ActionDescriptor, EnvironmentDetailRecord, EnvironmentStatusTone } from '@/features/app-shell/client/environment';
import { getStudioAssetDestinationDefinition } from '@/domain/templates';
import { AppearanceSurface, appearanceToStyle, AuthoredObjectPreview } from '@/features/card-rendering/client';
import { formatContentTaxonomyTag, getSemanticRoleLabel, getPipelineDecisionReasonLabel, getPipelineStatusLabel, isContributorPipelineVoteable, getPipelineTrashState, ContributorReviewHistoryDisclosure } from '@/features/pipeline/client';
import { MediaPresentationRevision, MediaPresentationPreview } from '@/features/pipeline/client/media-revisions';
import { RevisionRecoveryControls, CatalogTrashControls } from '@/features/pipeline/client/revision-recovery';
import type { PipelineSubmission } from '@/features/pipeline/client';
import type { selectAllTemplates } from '@/features/project/client/workspace';
import { LocalLibraryResourcePreview } from '@/features/project/client/library-resources';

import type { PipelineLibraryObject, PublishedLibraryObject } from '../hooks/useLibrarySharedProjection';
import { getAccountLibraryActionSources } from '../model/accountLibraryEnvironment';
import { getAccountLibraryMcpWorkflow, getAccountLibraryWorkPreview, type AccountLibraryItem } from '../model/accountLibrary';
import { formatAccountLibraryBytes, formatAccountLibraryDate } from './AccountLibraryItemRow';
import styles from './UnifiedAccountLibrary.module.css';

export type LibraryViewItem =
  | { id: string; scope: 'personal'; name: string; kindLabel: string; sourceLabel: string; statusLabel: string; summary: string; updatedAt: string | null; sizeBytes: number | null; previewUrl: null; fontFamily: null; personal: AccountLibraryItem }
  | { id: string; scope: 'published'; name: string; kindLabel: string; sourceLabel: string; statusLabel: string; summary: string; updatedAt: null; sizeBytes: number | null; previewUrl: string | null; fontFamily: string | null; published: PublishedLibraryObject }
  | { id: string; scope: 'pipeline'; name: string; kindLabel: string; sourceLabel: string; statusLabel: string; summary: string; updatedAt: string | null; sizeBytes: number | null; previewUrl: string | null; fontFamily: string | null; pipeline: PipelineLibraryObject };

export const pipelineLineageFor = (item: LibraryViewItem): string | null => item.scope === 'pipeline'
  ? item.pipeline.submission.lineageId ?? null
  : item.scope === 'published'
    ? item.published.lineageId
    : null;

export const getPersonalLibraryStatus = (item: AccountLibraryItem): { label: string; tone: EnvironmentStatusTone } => (
  item.localResource?.status === 'missing-source'
    ? { label: 'Source missing', tone: 'warning' }
    : item.localResource?.status === 'unavailable' || item.locations.some((location) => location.status === 'unavailable')
      ? { label: 'Source unavailable', tone: 'warning' }
      : item.locations.some((location) => location.status === 'needs-permission')
    ? { label: 'Permission required', tone: 'warning' }
    : item.kind === 'working-draft' ? { label: 'Temporary work', tone: 'warning' }
      : item.references.localFolderWorkId ? { label: 'Saved file · not loaded', tone: 'neutral' } : { label: 'Available', tone: 'success' }
);

const agentLabel = (item: AccountLibraryItem): string => {
  const workflow = getAccountLibraryMcpWorkflow(item).availability;
  if (workflow === 'revision-safe') return 'Agent editable';
  if (workflow === 'working-document') return 'Agent workspace';
  if (workflow === 'read-only') return 'Agent can search';
  return 'Not available to agent';
};

const safePreviewUrl = (url: string | null): string | null => (
  url && !url.startsWith('/api/templates') && !url.startsWith('/api/styles') ? url : null
);
const formatDate = (value: string | null) => formatAccountLibraryDate(value) ?? 'No timestamp';

function SourceIcon({ item }: { item: LibraryViewItem }) {
  if (item.scope === 'personal') {
    const source = item.personal.locations[0]?.source;
    if (source === 'google-drive') return <Cloud aria-hidden="true" />;
    if (source === 'local-folder') return <FolderOpen aria-hidden="true" />;
    if (source === 'assistant-draft') return <Sparkles aria-hidden="true" />;
    return item.personal.kind === 'asset' ? <ImageIcon aria-hidden="true" /> : <Boxes aria-hidden="true" />;
  }
  if (item.kindLabel === 'Image' || item.kindLabel === 'Texture' || item.kindLabel === 'Font') return <ImageIcon aria-hidden="true" />;
  if (item.kindLabel === 'Divider' || item.kindLabel === 'Icon' || item.kindLabel === 'Style') return <Sparkles aria-hidden="true" />;
  return <Boxes aria-hidden="true" />;
}

function SharedLibraryVisual({ item, previewUrl }: { item: LibraryViewItem; previewUrl: string | null }) {
  const [previewFailed, setPreviewFailed] = useState(false);
  const template = item.scope === 'published' ? item.published.template : item.scope === 'pipeline' ? item.pipeline.template : null;
  const style = item.scope === 'published' && item.published.kind === 'elementPreset'
    ? item.published.style
    : item.scope === 'pipeline' && item.pipeline.submission.assetType === 'elementPresets' ? item.pipeline.style : null;
  if (item.scope === 'published' && item.published.kind === 'set') {
    return <span className={styles.objectFallback} aria-label={`${item.name} complete Set`}><Boxes aria-hidden="true" /><small>Complete Set</small></span>;
  }
  if (template) return <AuthoredObjectPreview template={template} label={item.name} size="standard" />;
  if ((item.scope === 'published' && item.published.kind === 'template') || (item.scope === 'pipeline' && item.pipeline.submission.assetType === 'templates')) {
    return <span className={styles.objectFallback} aria-label={`${item.name} Template preview unavailable`}><SourceIcon item={item} /><small>Template preview unavailable</small></span>;
  }
  if (style) return <AppearanceSurface as="span" className={styles.stylePreview} style={{ borderWidth: 1, borderStyle: 'solid', borderColor: 'color-mix(in srgb, var(--cf-border-strong) 75%, transparent)', ...appearanceToStyle(style.appearance) }} aria-label={`${item.name} style preview`} />;
  if (item.scope === 'pipeline' && item.pipeline.submission.mediaPresentation) return item.pipeline.submission.sourceUrl
    ? <MediaPresentationPreview sourceUrl={item.pipeline.submission.sourceUrl} presentation={item.pipeline.submission.mediaPresentation} />
    : <span>Exact source preview requires Owner or original contributor access.</span>;
  if (previewUrl && !previewFailed) return <img src={previewUrl} alt="" className={styles.objectImage} onError={() => setPreviewFailed(true)} />;
  const fileBacked = item.scope === 'published'
    ? ['image', 'texture', 'divider', 'icon', 'border', 'frame'].includes(item.published.kind)
    : item.scope === 'pipeline' && ['imageAssets', 'textures', 'dividers', 'icons'].includes(item.pipeline.submission.assetType);
  if (fileBacked || (previewUrl && previewFailed)) return <span className={styles.objectFallback}>Preview unavailable</span>;
  if (item.fontFamily || (item.scope === 'pipeline' && item.pipeline.submission.assetType === 'fonts')) return <span className={styles.fontSample} style={{ fontFamily: item.fontFamily ?? undefined }}>Aa</span>;
  return <span className={styles.objectFallback}><SourceIcon item={item} /></span>;
}

export const getPipelineRevisionLabel = (revision: Pick<PipelineSubmission, 'id' | 'revisionNumber'> & Partial<Pick<PipelineSubmission, 'status' | 'publishedAt'>>): string => (
  revision.revisionNumber == null
    ? `${revision.status === 'published' || revision.publishedAt ? 'Unnumbered published submission' : 'Unnumbered submission'} · ${revision.id.slice(0, 8)}`
    : `Revision ${revision.revisionNumber}`
);

function PersonalLibraryVisual({ item }: { item: Extract<LibraryViewItem, { scope: 'personal' }> }) {
  const [previewFailed, setPreviewFailed] = useState(false);
  const preview = getAccountLibraryWorkPreview(item.personal);
  if (preview.kind === 'image' && !previewFailed) {
    return <img src={preview.url} alt="" className={styles.objectImage} onError={() => setPreviewFailed(true)} />;
  }
  return <span className={styles.objectFallback}><SourceIcon item={item} /></span>;
}

export function LibraryVisual({ item, cards, template, large = false, face = 'front' }: { item: LibraryViewItem; cards: DisplayCard[]; template?: ReturnType<typeof selectAllTemplates>[number] | null; large?: boolean; face?: CardFace }) {
  if (item.scope === 'personal' && item.personal.localResource) return <LocalLibraryResourcePreview resource={item.personal.localResource} className={item.personal.localResource.kind === 'font' ? styles.fontSample : styles.objectImage} />;
  if (item.scope === 'personal' && (item.personal.references.localSetId || item.personal.references.localTemplateId)) {
    return <AuthoredObjectPreview cards={cards} template={template} label={item.name} size={large ? 'large' : 'standard'} emptyLabel={item.personal.references.localSetId && cards.length === 0 ? 'Empty Set' : undefined} face={face} />;
  }
  if (item.scope === 'personal') return <PersonalLibraryVisual item={item} />;
  return <SharedLibraryVisual key={safePreviewUrl(item.previewUrl) ?? item.id} item={item} previewUrl={safePreviewUrl(item.previewUrl)} />;
}

export function LibraryDetailVisual({ item, cards, template }: { item: LibraryViewItem; cards: DisplayCard[]; template?: ReturnType<typeof selectAllTemplates>[number] | null }) {
  const [face, setFace] = useState<CardFace>('front');
  const canFlip = cards.some(hasCardBacking);
  return <div className={styles.detailVisual} data-card-face={face}>
    <LibraryVisual item={item} cards={cards} template={template} large face={face} />
    {canFlip ? <button type="button" className={styles.detailFlip} onClick={() => setFace((current) => current === 'front' ? 'back' : 'front')} aria-label={`Show ${face === 'front' ? 'back' : 'front'} of ${item.name}`}><RefreshCcw aria-hidden="true" />Show {face === 'front' ? 'back' : 'front'}</button> : null}
  </div>;
}

export const createLibraryDetailRecord = (item: LibraryViewItem): EnvironmentDetailRecord => {
  if (item.scope === 'personal') {
    const status = getPersonalLibraryStatus(item.personal);
    return {
      id: item.id, kind: item.personal.kind, eyebrow: `${item.kindLabel} · Personal`, title: item.name,
      summary: item.summary, status: status.label, tone: status.tone,
      actionSources: getAccountLibraryActionSources(item.personal),
      meta: [
        ['Location', item.personal.locations.map((location) => location.label).join(' + ')],
        ['Agent access', agentLabel(item.personal)],
        ...(item.personal.organization.type ? [['Descriptive type', item.personal.organization.type] as const] : []),
        ...(item.personal.organization.tags.length ? [['Personal tags', item.personal.organization.tags.join(' · ')] as const] : []),
        ...(item.personal.organization.publicationState === 'published' ? [['Publication', 'Immutable published revision'] as const] : []),
        ...(item.personal.revision ? [['Revision', item.personal.revision] as const] : []),
        ...(formatAccountLibraryBytes(item.sizeBytes) ? [['Size', formatAccountLibraryBytes(item.sizeBytes)!] as const] : []),
        ['Updated', formatDate(item.updatedAt)],
        ...(item.personal.expiresAt ? [['Expires', formatDate(item.personal.expiresAt)] as const] : []),
      ],
    };
  }
  if (item.scope === 'published') return {
    id: item.id, kind: 'published-asset', eyebrow: `${item.kindLabel} · Published`, title: item.name,
    summary: item.summary, status: item.statusLabel, tone: 'success',
    actionSources: [{ id: `${item.id}:catalog`, label: 'CardForge catalog', source: 'provider-native', currentRevisionAvailable: true }],
    meta: [
      ['Collection', item.published.accessLabel], ['Authorship', item.sourceLabel],
      ...(item.published.publicAiDisclosure ? [['AI-use disclosure', item.published.publicAiDisclosure] as const] : []),
      ...(item.published.specialtyTags.length ? [['Specialties', item.published.specialtyTags.map(formatContentTaxonomyTag).join(' · ')] as const] : []),
      ...(item.published.useCaseTags.length ? [['Use cases', item.published.useCaseTags.map(formatContentTaxonomyTag).join(' · ')] as const] : []),
      ...(item.published.semanticRole ? [['Semantic role', getSemanticRoleLabel(item.published.semanticRole) ?? formatContentTaxonomyTag(item.published.semanticRole)] as const] : []),
      ...(item.published.visualFamily ? [['Visual family', item.published.visualFamily] as const] : []),
      ...(item.published.variantKind && item.published.variantKind !== 'base' ? [[
        'Variant',
        [formatContentTaxonomyTag(item.published.variantKind), item.published.variantLabel].filter(Boolean).join(' · '),
      ] as const] : []),
      ...((item.published.compatibilityTags ?? []).length ? [[
        'Compatibility',
        (item.published.compatibilityTags ?? []).map(formatContentTaxonomyTag).join(' · '),
      ] as const] : []),
      ...(item.published.revision ? [['Published revision', String(item.published.revision)] as const] : []),
      ...(formatAccountLibraryBytes(item.sizeBytes) ? [['Size', formatAccountLibraryBytes(item.sizeBytes)!] as const] : []),
      ...(item.published.studioDestinations.length ? [[
        'Studio placement',
        item.published.studioDestinations
          .map((destination) => getStudioAssetDestinationDefinition(destination).shortLabel)
          .join(' · '),
      ] as const] : []),
      ['Design access', item.published.kind === 'set'
        ? 'Creates an independent Set'
        : item.published.template
          ? 'Open or copy into Design'
          : 'Available through contextual Design pickers'],
    ],
  };
  const reviewSubmission = item.pipeline.reviewSubmission;
  const displayedRevision = item.pipeline.submission;
  return {
    id: item.id, kind: 'pipeline-asset', eyebrow: `${item.kindLabel} · Pipeline`, title: item.name,
    summary: item.summary, status: item.statusLabel,
    tone: getPipelineTrashState(displayedRevision).trashed ? 'warning' : item.pipeline.submission.status === 'rejected' ? 'danger' : item.pipeline.submission.status === 'published' ? 'success' : 'warning',
    actionSources: [{ id: `${item.id}:pipeline`, label: 'Forge Review', source: 'provider-native', currentRevisionAvailable: true }],
    meta: [
      ['Displayed revision contributor', item.pipeline.submission.contributorDisplayName ?? item.pipeline.submission.contributorEmail ?? 'CardForge contributor'],
      ['Lineage participation', item.pipeline.ownership === 'mine' ? 'You contributed to this lineage' : 'Shared Pipeline'],
      ['Lifecycle', item.statusLabel],
      ['Review', isContributorPipelineVoteable(displayedRevision) ? 'Revision feedback available' : 'Voting begins after submission'],
      ['Displayed revision', getPipelineRevisionLabel(item.pipeline.submission)],
      ...(item.pipeline.currentPublishedSubmission ? [['Published revision', getPipelineRevisionLabel(item.pipeline.currentPublishedSubmission)] as const] : []),
      ...(reviewSubmission ? [['Reviewing revision', getPipelineRevisionLabel(reviewSubmission)] as const] : []),
      ['Displayed revision votes', `${displayedRevision.positiveVotes} up · ${displayedRevision.negativeVotes} down`],
      ['Semantic role', getSemanticRoleLabel(displayedRevision.semanticRole) ?? 'Needs curation'],
      ['Visual family', displayedRevision.visualFamily ?? 'Independent / not grouped'],
      ...(displayedRevision.variantKind && displayedRevision.variantKind !== 'base' ? [[
        'Variant',
        [formatContentTaxonomyTag(displayedRevision.variantKind), displayedRevision.variantLabel].filter(Boolean).join(' · '),
      ] as const] : []),
      ...(displayedRevision.compatibilityTags.length ? [[
        'Compatibility',
        displayedRevision.compatibilityTags.map(formatContentTaxonomyTag).join(' · '),
      ] as const] : []),
      ['Tier', item.pipeline.submission.calculatedAccessTier === 'paid' ? 'Creator Pass' : item.pipeline.submission.calculatedAccessTier === 'free' ? 'Starter Library' : item.pipeline.submission.calculatedAccessTier === 'hidden' ? 'Hidden' : 'Contributor review'],
      ['Quality', displayedRevision.positiveVotes + displayedRevision.negativeVotes ? `${displayedRevision.qualityScore}/100` : 'Not yet rated'],
      ['Revisions', String(item.pipeline.revisions.length)],
      ['Updated', formatDate(item.updatedAt)],
    ],
  };
};

export function PipelineDetailContent({ item, voteMetrics, onVoteRevision, canReview, isVoteBlocked, isSelfVoteBlocked, isOwner = false, currentContributorIds = [], onRevisionCreated, onReviewRevision, onEditRevision, focusRevisionId }: {
  item: Extract<LibraryViewItem, { scope: 'pipeline' }>;
  voteMetrics: Record<string, { positiveVotes: number; negativeVotes: number; currentUserVote: 'positive' | 'negative' | null; voteIssue: string | null }>;
  onVoteRevision: (submissionId: string, name: string, value: 'positive' | 'negative') => void;
  canReview: boolean;
  isVoteBlocked: (submissionId: string) => boolean;
  isSelfVoteBlocked: (contributorId: string) => boolean;
  isOwner?: boolean;
  currentContributorIds?: readonly string[];
  onRevisionCreated?: () => Promise<void> | void;
  onReviewRevision?: (submission: PipelineSubmission) => void;
  onEditRevision?: (submission: PipelineSubmission) => void;
  focusRevisionId?: string | null;
}) {
  useEffect(() => {
    if (!focusRevisionId) return;
    document.getElementById(`pipeline-review-revision-${focusRevisionId}`)?.focus();
  }, [focusRevisionId, item.id]);
  const submission = item.pipeline.submission;
  const published = item.pipeline.currentPublishedSubmission;
  const assetId = published?.registryAssetId ?? published?.targetRegistryAssetId;
  return <section className={styles.pipelineDetail} aria-label="Pipeline review details">
    {isOwner && assetId && published?.assetType === 'textures' && onRevisionCreated ? <MediaPresentationRevision key={assetId} assetId={assetId} onCreated={onRevisionCreated} /> : null}
    <div><h3>Classification &amp; rights</h3><p>{submission.sourceNotes || 'No source or rights notes were supplied.'}</p>{submission.publicAiDisclosure ? <p>AI-use disclosure: {submission.publicAiDisclosure}</p> : null}<p>{[...submission.specialtyTags, ...submission.useCaseTags].join(' · ') || 'No classification tags supplied.'}</p></div>
    {submission.tierDecisionReason || submission.decisionReason ? <div><h3>Placement</h3><p>{getPipelineDecisionReasonLabel(submission.tierDecisionReason ?? submission.decisionReason)}</p></div> : null}
    <div><h3>Revision history</h3><ol>{item.pipeline.revisions.map((originalRevision) => {
      const revision = { ...originalRevision, ...voteMetrics[originalRevision.id] };
      const selfVoteBlocked = isSelfVoteBlocked(revision.contributorId);
      const trash = getPipelineTrashState(revision);
      const revisionRole = trash.trashed
        ? 'Trash'
        : item.pipeline.currentPublishedSubmission?.id === revision.id
          ? 'Live'
          : item.pipeline.reviewSubmission?.id === revision.id
            ? 'Reviewing'
            : revision.publishedAt || revision.decisionReason === 'superseded_revision'
              ? 'History'
              : getPipelineStatusLabel(revision.status);
      return <li key={revision.id} id={`pipeline-review-revision-${revision.id}`} tabIndex={-1} aria-current={focusRevisionId === revision.id ? 'true' : undefined}>
        <div className={styles.revisionOpen}><span>{getPipelineRevisionLabel(revision)}</span><span>{revisionRole}</span>{isOwner && onReviewRevision ? <button type="button" onClick={() => onReviewRevision(revision)}>Review &amp; manage {getPipelineRevisionLabel(revision)}</button> : null}{item.pipeline.ownership === 'mine' && item.pipeline.editableSubmission?.id === revision.id && onEditRevision ? <button type="button" onClick={() => onEditRevision(revision)}>Edit {getPipelineRevisionLabel(revision)}</button> : null}</div>
        {revision.decisionReason === 'superseded_revision' && (isOwner || currentContributorIds.includes(revision.contributorId))
          ? <ContributorReviewHistoryDisclosure submissionId={revision.id} /> : null}
        {revision.mediaPresentation ? <details><summary>Inspect exact presentation revision</summary>{revision.sourceUrl
          ? <MediaPresentationPreview sourceUrl={revision.sourceUrl} presentation={revision.mediaPresentation} />
          : <p>Exact source preview requires Owner or original contributor access.</p>}</details> : null}
        {trash.scope === 'catalog' ? isOwner && trash.catalogSubmissionId
          ? <CatalogTrashControls submissionId={trash.catalogSubmissionId} onChanged={onRevisionCreated} />
          : <p className="text-xs">Owner catalog Trash is active. An Owner must restore this catalog before revision recovery is available.</p>
          : isOwner || currentContributorIds.includes(revision.contributorId) ? trash.trashed
            ? <RevisionRecoveryControls submissionId={revision.id} actorScope={`${isOwner}:${currentContributorIds.join('|')}`} onChanged={onRevisionCreated} />
            : <details><summary>Trash &amp; recovery options</summary><RevisionRecoveryControls submissionId={revision.id} actorScope={`${isOwner}:${currentContributorIds.join('|')}`} onChanged={onRevisionCreated} /></details> : null}
        {canReview && isContributorPipelineVoteable(revision) ? <div className={styles.revisionVotes} aria-label={`Votes for ${item.name} ${getPipelineRevisionLabel(revision).toLocaleLowerCase()}`}>
          <button type="button" disabled={isVoteBlocked(revision.id) || Boolean(voteMetrics[revision.id]?.voteIssue) || selfVoteBlocked} data-active={revision.currentUserVote === 'positive'} onClick={() => onVoteRevision(revision.id, revision.name, 'positive')} aria-label={`Vote up on ${revision.name} ${getPipelineRevisionLabel(revision).toLocaleLowerCase()}`} title={selfVoteBlocked ? 'Contributor self-voting is disabled by the owner.' : 'Vote up on this exact revision'}><ThumbsUp aria-hidden="true" />{revision.positiveVotes}</button>
          <button type="button" disabled={isVoteBlocked(revision.id) || Boolean(voteMetrics[revision.id]?.voteIssue) || selfVoteBlocked} data-active={revision.currentUserVote === 'negative'} onClick={() => onVoteRevision(revision.id, revision.name, 'negative')} aria-label={`Vote down on ${revision.name} ${getPipelineRevisionLabel(revision).toLocaleLowerCase()}`} title={selfVoteBlocked ? 'Contributor self-voting is disabled by the owner.' : 'Vote down on this exact revision'}><ThumbsDown aria-hidden="true" />{revision.negativeVotes}</button>
        </div> : null}
      </li>;
    })}</ol></div>
  </section>;
}

export function PublishedRevisionFeedback({ revision, name, canReview, isVoteBlocked, selfVoteBlocked, onVoteRevision }: {
  revision: PipelineSubmission;
  name: string;
  canReview: boolean;
  isVoteBlocked: (submissionId: string) => boolean;
  selfVoteBlocked: boolean;
  onVoteRevision: (submissionId: string, name: string, value: 'positive' | 'negative') => void;
}) {
  return <section className={styles.pipelineDetail} aria-label="Published revision feedback">
    <h3>Revision {revision.revisionNumber ?? 'unassigned'} feedback</h3>
    <p>Hearts appreciate the whole work. Thumbs review this exact published revision.</p>
    {canReview && isContributorPipelineVoteable(revision) ? <div className={styles.revisionVotes}>
      <button type="button" disabled={isVoteBlocked(revision.id) || selfVoteBlocked} data-active={revision.currentUserVote === 'positive'} onClick={() => onVoteRevision(revision.id, name, 'positive')} aria-label={`Vote up on ${name} revision ${revision.revisionNumber ?? 'unassigned'}`}><ThumbsUp aria-hidden="true" />{revision.positiveVotes}</button>
      <button type="button" disabled={isVoteBlocked(revision.id) || selfVoteBlocked} data-active={revision.currentUserVote === 'negative'} onClick={() => onVoteRevision(revision.id, name, 'negative')} aria-label={`Vote down on ${name} revision ${revision.revisionNumber ?? 'unassigned'}`}><ThumbsDown aria-hidden="true" />{revision.negativeVotes}</button>
    </div> : null}
  </section>;
}

export const createLibraryZoneAction = (id: 'library.create-set' | 'library.refresh' | 'library.close-locations' | 'library.close-tool', label: string, loading = false): ActionDescriptor => ({
  id, label, ownerFeature: 'storage-management', supportedObjectKinds: [], supportedSources: [], revisionPolicy: 'none',
  requiredPermission: 'guest', scope: 'zone', hierarchy: 'primary',
  availability: loading ? { kind: 'disabled', reason: 'Library sources are already refreshing.' } : { kind: 'available' },
  commitment: 'none', automation: { kind: 'human-only', owner: 'cardforge' }, result: id === 'library.create-set' ? 'tool-opened' : id === 'library.refresh' ? 'refresh-requested' : 'navigation',
});

export const createLibraryReviewAction = (): ActionDescriptor => ({
  id: 'library.review-manage', label: 'Review & manage', ownerFeature: 'pipeline',
  supportedObjectKinds: ['pipeline-asset', 'published-asset'], supportedSources: ['provider-native'],
  revisionPolicy: 'none', requiredPermission: 'owner', scope: 'object', hierarchy: 'primary',
  availability: { kind: 'available' }, commitment: 'none',
  automation: { kind: 'human-only', owner: 'cardforge' }, result: 'tool-opened',
});

export const getSharedLibraryActions = (item: Extract<LibraryViewItem, { scope: 'published' | 'pipeline' }>): ActionDescriptor[] => {
  if (item.scope === 'pipeline') return [
    ...(item.pipeline.packageUrl ? [{
      id: 'library.use-published' as const, label: 'Create from published Set', ownerFeature: 'pipeline' as const, supportedObjectKinds: ['pipeline-asset'],
      supportedSources: ['provider-native'] as const, revisionPolicy: 'none' as const, requiredPermission: 'guest' as const, scope: 'object' as const, hierarchy: 'primary' as const,
      availability: { kind: 'available' as const }, commitment: 'none' as const, automation: { kind: 'human-only' as const, owner: 'cardforge' as const }, result: 'navigation' as const,
    }] : []),
    ...(item.pipeline.editableSubmission?.id === item.pipeline.submission.id && item.pipeline.ownership === 'mine' ? [{
      id: 'library.edit-pipeline' as const, label: `Edit revision ${item.pipeline.editableSubmission.revisionNumber ?? 'unassigned'}`, ownerFeature: 'pipeline' as const, supportedObjectKinds: ['pipeline-asset'],
      supportedSources: ['provider-native'] as const, revisionPolicy: 'current-required' as const, requiredPermission: 'contributor' as const, scope: 'object' as const, hierarchy: 'primary' as const,
      availability: { kind: 'available' as const }, commitment: 'none' as const, automation: { kind: 'human-only' as const, owner: 'cardforge' as const }, result: 'tool-opened' as const,
    }] : []),
    ...(item.pipeline.template ? [{
      id: 'library.test-pipeline' as const, label: 'Test exact revision in Design', ownerFeature: 'pipeline' as const, supportedObjectKinds: ['pipeline-asset'],
      supportedSources: ['provider-native'] as const, revisionPolicy: 'current-required' as const, requiredPermission: 'contributor' as const, scope: 'object' as const, hierarchy: 'primary' as const,
      availability: { kind: 'available' as const }, commitment: 'none' as const, automation: { kind: 'human-only' as const, owner: 'cardforge' as const }, result: 'navigation' as const,
    }] : []),
    ...(item.pipeline.editableSubmission?.id === item.pipeline.submission.id && item.pipeline.ownership === 'mine' ? [{
      id: 'library.withdraw-pipeline' as const, label: `Withdraw revision ${item.pipeline.editableSubmission.revisionNumber ?? 'unassigned'}`, ownerFeature: 'pipeline' as const, supportedObjectKinds: ['pipeline-asset'],
      supportedSources: ['provider-native'] as const, revisionPolicy: 'current-required' as const, requiredPermission: 'contributor' as const, scope: 'object' as const, hierarchy: 'overflow' as const,
      availability: { kind: 'available' as const }, commitment: 'destructive' as const, automation: { kind: 'human-only' as const, owner: 'cardforge' as const }, result: 'mutation' as const,
    }] : []),
    ...(item.pipeline.retirableSubmission ? [{
      id: 'library.retire-pipeline' as const, label: `Retire published revision ${item.pipeline.retirableSubmission.revisionNumber ?? 'unassigned'}`, ownerFeature: 'pipeline' as const, supportedObjectKinds: ['pipeline-asset'],
      supportedSources: ['provider-native'] as const, revisionPolicy: 'current-required' as const, requiredPermission: 'contributor' as const, scope: 'object' as const, hierarchy: 'overflow' as const,
      availability: { kind: 'available' as const }, commitment: 'publication' as const, automation: { kind: 'human-only' as const, owner: 'cardforge' as const }, result: 'mutation' as const,
    }] : []),
  ];
  const actions: ActionDescriptor[] = item.published.kind === 'set' || item.published.template ? [{
    id: 'library.use-published', label: item.published.kind === 'set' ? 'Create from this Set' : 'Use in Design', ownerFeature: 'pipeline', supportedObjectKinds: ['published-asset'],
    supportedSources: ['provider-native'], revisionPolicy: 'none', requiredPermission: 'guest', scope: 'object', hierarchy: 'primary',
    availability: { kind: 'available' },
    commitment: 'none', automation: { kind: 'planned-mcp', capability: 'select a published catalog asset for Design' }, result: 'navigation',
  }] : [];
  if (item.published.template) actions.push({
    id: 'library.copy-published-template', label: 'Make editable copy', ownerFeature: 'template-editor', supportedObjectKinds: ['published-asset'],
    supportedSources: ['provider-native'], revisionPolicy: 'none', requiredPermission: 'guest', scope: 'object', hierarchy: 'supporting',
    availability: { kind: 'available' }, commitment: 'none', automation: { kind: 'planned-mcp', capability: 'copy a published Template into personal work' }, result: 'navigation',
  });
  return actions;
};
