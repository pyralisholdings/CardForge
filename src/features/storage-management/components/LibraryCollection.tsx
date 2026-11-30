"use client";

import dynamic from 'next/dynamic';
import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import {
  Boxes, Copy, ExternalLink, Grid2X2, Heart, LayoutList, Loader2, MoreHorizontal,
  PanelRightOpen, RefreshCcw, ThumbsDown, ThumbsUp, Trash2, UploadCloud,
} from 'lucide-react';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MultiSelectionFilterMenu } from '@/components/ui/multi-selection-filter-menu';
import { SelectionFilterMenu } from '@/components/ui/selection-filter-menu';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import type { CardFace } from '@/domain/cards';
import { hasCardBacking, type DisplayCard } from '@/domain/rendering';
import type { TCGCardTemplate } from '@/domain/templates';
import { isContributorPipelineVoteable, type PipelineSubmission } from '@/features/pipeline/client';
import type { BoundaryFailureKind } from '@/shared/boundaryFailure';
import { EnvironmentBoundaryNotice, type ActionDescriptor, type SelectionSession } from '@/features/app-shell/client/environment';
import { UpdateAttentionFilter } from '@/features/project/client/ui';

import type { useAccountLibraryProjection } from '../hooks/useAccountLibraryProjection';
import { ACCOUNT_LIBRARY_KINDS, getAccountLibrarySourceLabel, type AccountLibraryItem, type AccountLibrarySource } from '../model/accountLibrary';
import type { LibraryDensity, LibraryScope } from '../model/libraryScopes';
import { accountLibraryKindLabels } from './AccountLibraryItemRow';
import { LibraryVisual, getPipelineRevisionLabel, getSharedLibraryActions, pipelineLineageFor, type LibraryViewItem } from './LibraryObjectPresentation';
import styles from './UnifiedAccountLibrary.module.css';

const CampaignLibraryWorkspace = dynamic(() => import(
  '@/features/marketing-content/client'
).then((module) => module.CampaignLibraryWorkspace));
const OwnerMarketingPanel = dynamic(() => import(
  '@/features/marketing/client'
).then((module) => module.OwnerMarketingPanel));

const LIBRARY_SOURCES: AccountLibrarySource[] = ['device', 'google-drive', 'local-folder', 'assistant-draft'];

export interface LibraryBoundaryFailure {
  id?: string;
  message: string;
  nextAction?: string | null;
  retryable: boolean;
  kind?: BoundaryFailureKind;
  code?: string;
  correlationId?: string | null;
}

export const describeLibraryBoundaryFailure = (failure: LibraryBoundaryFailure): string => {
  const denied = failure.kind === 'authentication' || failure.kind === 'authorization' || failure.kind === 'not_found';
  const retention = denied
    ? ' Protected results from this source were removed.'
    : failure.id === 'google-drive'
      ? ' Previously loaded Google Drive items remain visible.'
      : ' Other Library scopes remain unchanged.';
  return `${failure.message}${failure.nextAction ? ` ${failure.nextAction}` : ''}${retention}${failure.code ? ` Error code: ${failure.code}.` : ''}${failure.correlationId ? ` Reference: ${failure.correlationId}.` : ''}`;
};

interface LibraryCollectionProps {
  scrollRef?: RefObject<HTMLElement>;
  serverFiltered?: boolean;
  interactionDisabled?: boolean;
  activeFailure: LibraryBoundaryFailure | null;
  activeLoading: boolean;
  activeScope: LibraryScope;
  campaignTargetId: string | null;
  onCampaignDirtyChange?: (dirty: boolean) => void;
  onCampaignCloseBlockedChange?: (reason: string | null) => void;
  campaignNotice?: { kind: 'success' | 'error'; message: string };
  canReview: boolean;
  canSubmit: boolean;
  cardsFor: (item: LibraryViewItem) => DisplayCard[];
  density: LibraryDensity;
  heartMetrics: Record<string, { count: number; hearted: boolean }>;
  voteMetrics: Record<string, { positiveVotes: number; negativeVotes: number; currentUserVote: 'positive' | 'negative' | null; voteIssue: string | null }>;
  heartBlocked: boolean;
  heartMetricsFailed: boolean;
  heartMetricsLoading: boolean;
  heartingId: string | null;
  isSignedIn: boolean;
  isSelfVoteBlocked: (contributorId: string) => boolean;
  isOwner: boolean;
  onDensityChange: (density: LibraryDensity) => void;
  onOpenContribution: () => void;
  onSelect: (item: LibraryViewItem) => void;
  onOpenDetail: (item: LibraryViewItem) => void;
  onInspect?: (item: LibraryViewItem) => void;
  onPersonalAction: (actionId: string, item: AccountLibraryItem) => void;
  onPublishedAction: (actionId: string, item: Extract<LibraryViewItem, { scope: 'published' }>) => void;
  onRefresh: () => void;
  onToggleHeart: (item: LibraryViewItem) => void;
  onVote: (submissionId: string, name: string, value: 'positive' | 'negative') => void;
  personalActions: (item: AccountLibraryItem) => ActionDescriptor[];
  publishedRevisionByLineage: ReadonlyMap<string, PipelineSubmission>;
  projection: ReturnType<typeof useAccountLibraryProjection>;
  scopeDefinition: { label: string; description: string };
  selection: SelectionSession;
  sharedType: string;
  sharedTypes: string[];
  templateFor: (item: LibraryViewItem) => TCGCardTemplate | null;
  unfilteredScopeItemCount: number;
  viewItems: LibraryViewItem[];
  isVoteBlocked: (submissionId: string) => boolean;
  onSharedTypeChange: (type: string) => void;
}

export function LibraryCollection({
  activeFailure, activeLoading, activeScope, onCampaignDirtyChange, onCampaignCloseBlockedChange, campaignNotice, campaignTargetId, canReview, canSubmit, cardsFor, density,
  heartMetrics, voteMetrics, heartBlocked, heartMetricsFailed, heartMetricsLoading, heartingId, isSignedIn, isSelfVoteBlocked, onDensityChange, onOpenContribution, onSelect, onOpenDetail, onInspect, onPersonalAction,
  onPublishedAction, onRefresh, onSharedTypeChange, onToggleHeart, onVote, personalActions, publishedRevisionByLineage, projection,
  scopeDefinition, selection, sharedType, sharedTypes, templateFor, unfilteredScopeItemCount, viewItems, isVoteBlocked, isOwner,
  serverFiltered = false, interactionDisabled = false, scrollRef,
}: LibraryCollectionProps) {
  const [faces, setFaces] = useState<Record<string, CardFace>>({});
  const [viewName, setViewName] = useState('');
  const [namingScope, setNamingScope] = useState<LibraryScope | null>(null);
  const scopeSession = useRef({ scope: activeScope, epoch: 0 });
  if (scopeSession.current.scope !== activeScope) scopeSession.current = { scope: activeScope, epoch: scopeSession.current.epoch + 1 };
  useEffect(() => { setNamingScope(null); setViewName(''); setSavingView(false); setSaveFailed(false); }, [activeScope]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const filterContentRef = useRef<HTMLDivElement>(null);
  const filterEscapeRef = useRef(false);
  const filterOpenRef = useRef(false);
  const compact = useSyncExternalStore(
    (callback) => { const media = window.matchMedia('(max-width: 767px)'); media.addEventListener('change', callback); return () => media.removeEventListener('change', callback); },
    () => window.matchMedia('(max-width: 767px)').matches,
    () => false,
  );
  useEffect(() => { if (!compact) { filterOpenRef.current = false; setFiltersOpen(false); } }, [compact]);
  useEffect(() => {
    if (!filtersOpen) return;
    const frame = requestAnimationFrame(() => {
      if (filterOpenRef.current && (document.activeElement === filterTriggerRef.current || document.activeElement === document.body)) {
        filterContentRef.current?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [filtersOpen]);
  const [includeSearch, setIncludeSearch] = useState(true);
  const [savingView, setSavingView] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveView = async () => {
    if (savingView || !viewName.trim() || activeScope === 'campaigns' || namingScope !== activeScope) return;
    const session = scopeSession.current.epoch;
    setSavingView(true); setSaveFailed(false);
    const saved = await projection.saveView(viewName, includeSearch, activeScope, sharedType);
    if (scopeSession.current.epoch !== session) return;
    setSavingView(false);
    if (!saved) { setSaveFailed(true); return; }
    setViewName(''); setNamingScope(null);
  };
  const activeFilters = activeScope === 'personal'
    ? projection.sourceFilters.length + projection.kindFilters.length + projection.typeFilters.length + projection.tagFilters.length + Number(projection.updatesOnly)
    : Number(sharedType !== 'all');
  const filterControls = <>
        {activeScope === 'personal' ? <>
          <MultiSelectionFilterMenu allLabel="All sources" ariaLabel="Filter Library by source" compactLabel="Source" className={styles.filterSelect} values={projection.sourceFilters} onChange={projection.setSourceFilters} options={LIBRARY_SOURCES.map((source) => ({ value: source, label: `${getAccountLibrarySourceLabel(source)} · ${projection.sourceCounts.get(source) ?? 0}` }))} />
          <MultiSelectionFilterMenu allLabel="All object kinds" ariaLabel="Filter Library by object kind" compactLabel="Kind" className={styles.filterSelect} values={projection.kindFilters} onChange={projection.setKindFilters} options={ACCOUNT_LIBRARY_KINDS.map((kind) => ({ value: kind, label: accountLibraryKindLabels[kind] }))} />
          {projection.typeFacets.length ? <MultiSelectionFilterMenu allLabel="All Set types" ariaLabel="Filter Library by descriptive type" compactLabel="Type" className={styles.filterSelect} values={projection.typeFilters} onChange={projection.setTypeFilters} options={projection.typeFacets.map((type) => ({ value: type.id, label: `${type.label} · ${type.count}` }))} /> : null}
          {projection.tagFacets.length ? <MultiSelectionFilterMenu allLabel="All tags" ariaLabel="Filter Library by tag" compactLabel="Tags" className={styles.filterSelect} values={projection.tagFilters} onChange={projection.setTagFilters} options={projection.tagFacets.map((tag) => ({ value: tag.id, label: `${tag.label} · ${tag.count}` }))} /> : null}
          {projection.tagFilters.length > 1 ? <SelectionFilterMenu allLabel="Any tag" ariaLabel="Choose Library tag matching" compactLabel="Tags" className={styles.filterSelect} value={projection.tagMatch} onChange={(value) => projection.setTagMatch(value === 'all' ? 'all' : 'any')} options={[{ value: 'any', label: 'Any tag' }, { value: 'all', label: 'All tags' }]} /> : null}
        </> : serverFiltered ? null : <SelectionFilterMenu allLabel={activeScope === 'pipeline' ? 'All work' : 'All types'} ariaLabel={activeScope === 'pipeline' ? 'Filter Pipeline' : 'Filter by type'} className={styles.filterSelect} value={sharedType} onChange={onSharedTypeChange} options={sharedTypes.map((value) => ({ value, label: value }))} />}
        {activeScope === 'personal' ? <div className={styles.updatesFilter}><UpdateAttentionFilter active={projection.updatesOnly} onChange={projection.setUpdatesOnly} /></div> : null}
        {!serverFiltered ? <>
          {projection.savedViews.some((view) => view.scope === activeScope) ? <SelectionFilterMenu allLabel="Saved views" ariaLabel="Apply a saved Library view" compactLabel="Saved" value="all" onChange={(id) => { const view = projection.savedViews.find((entry) => entry.id === id && entry.scope === activeScope); if (view) { projection.applySavedView(view); onSharedTypeChange(view.sharedType); } }} options={projection.savedViews.filter((view) => view.scope === activeScope).map((view) => ({ value: view.id, label: view.name }))} /> : null}
          {namingScope === activeScope ? <>
            <Input aria-label="Name this Library view" value={viewName} disabled={savingView} onChange={(event) => setViewName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void saveView(); } else if (event.key === 'Escape' && !savingView) { event.preventDefault(); setNamingScope(null); setViewName(''); setSaveFailed(false); } }} />
            <label><input type="checkbox" checked={includeSearch} disabled={savingView} onChange={(event) => setIncludeSearch(event.target.checked)} /> Include search</label>
            <Button type="button" size="sm" variant="ghost" disabled={savingView || !viewName.trim()} onClick={() => void saveView()}>{savingView ? 'Saving…' : 'Save'}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={savingView} onClick={() => { setNamingScope(null); setViewName(''); setSaveFailed(false); }}>Cancel</Button>
            {saveFailed ? <span role="alert">Could not save this view. Try again.</span> : null}
          </> : <Button type="button" size="sm" variant="ghost" onClick={() => { setIncludeSearch(true); setViewName(''); setNamingScope(activeScope); }}>Save view</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={() => { projection.resetView(); onSharedTypeChange('all'); }}>Reset</Button>
        </> : null}
  </>;
  return <section ref={scrollRef} className={styles.collection} aria-labelledby="library-collection-heading">
    <div className={styles.collectionHeading}><div><h2 id="library-collection-heading">{scopeDefinition.label}</h2><p>{scopeDefinition.description}</p></div>{activeScope === 'campaigns' ? null : <span>{viewItems.length} {serverFiltered ? 'on this page' : 'shown'}</span>}</div>
    {activeScope === 'campaigns' ? isOwner
      ? <OwnerMarketingPanel onDirtyChange={onCampaignDirtyChange} onCloseBlockedChange={onCampaignCloseBlockedChange} initialNotice={campaignNotice} searchQuery={projection.query} onSearchQueryChange={projection.setQuery} />
      : <CampaignLibraryWorkspace onDirtyChange={onCampaignDirtyChange} onCloseBlockedChange={onCampaignCloseBlockedChange} initialCampaignId={campaignTargetId} searchQuery={projection.query} onSearchQueryChange={projection.setQuery} /> : <>
      <fieldset disabled={interactionDisabled} className={`${styles.toolbar} min-w-0`} aria-label="Library toolbar" data-server-filtered={serverFiltered}>
        {!serverFiltered && compact ? <Popover open={filtersOpen} onOpenChange={(open) => { filterOpenRef.current = open; if (open) filterEscapeRef.current = false; setFiltersOpen(open); }}>
          <PopoverTrigger asChild><Button ref={filterTriggerRef} type="button" variant="outline" className={styles.filterDisclosure} aria-label={`Filters & views${activeFilters ? `, ${activeFilters} active` : ''}`}>
            <span>Filters &amp; views</span>{activeFilters ? <span aria-hidden="true" className={styles.activeFilterCount}>{activeFilters}</span> : null}
          </Button></PopoverTrigger>
          <PopoverContent ref={filterContentRef} align="start" collisionPadding={8} className={styles.compactFilterPopover} aria-label="Library filters and views"
            onOpenAutoFocus={(event) => event.preventDefault()}
            onEscapeKeyDown={() => { filterEscapeRef.current = true; }}
            onCloseAutoFocus={(event) => {
              if (filterOpenRef.current) { event.preventDefault(); return; }
              if (!filterEscapeRef.current) return;
              filterEscapeRef.current = false;
              event.preventDefault();
              const active = document.activeElement;
              if (!active || active === document.body || filterContentRef.current?.contains(active)) {
                filterTriggerRef.current?.focus({ preventScroll: true });
              }
            }}>
            <fieldset disabled={interactionDisabled} className={styles.compactFilterOptions}>{filterControls}</fieldset>
          </PopoverContent>
        </Popover> : null}
        {!compact ? <div className={styles.toolbarOptions}>{filterControls}</div> : null}
        {!serverFiltered ? <Select value={projection.sort === 'updates' && activeScope !== 'personal' ? 'recent' : projection.sort} onValueChange={(value) => projection.setSort(value as 'recent' | 'name' | 'kind' | 'updates')}><SelectTrigger aria-label="Sort library" className={styles.sortSelect}><span><span className={styles.mobileSortLabel}>Sort: </span>{projection.sort === 'name' ? 'Name' : projection.sort === 'kind' ? 'Type' : projection.sort === 'updates' && activeScope === 'personal' ? 'Updates first' : 'Recent'}</span></SelectTrigger><SelectContent><SelectItem value="recent">Recently updated</SelectItem><SelectItem value="name">Name</SelectItem><SelectItem value="kind">Type</SelectItem>{activeScope === 'personal' ? <SelectItem value="updates">Updates first</SelectItem> : null}</SelectContent></Select> : <span className={styles.sortSelect}>Newest submissions first</span>}
        <div className={styles.densityControls} aria-label="Collection view"><button type="button" aria-label="Gallery view" aria-pressed={density === 'gallery'} onClick={() => onDensityChange('gallery')}><Grid2X2 aria-hidden="true" /></button><button type="button" aria-label="Compact list view" aria-pressed={density === 'list'} onClick={() => onDensityChange('list')}><LayoutList aria-hidden="true" /></button><button type="button" aria-label="Expanded view" aria-pressed={density === 'expanded'} onClick={() => onDensityChange('expanded')}><PanelRightOpen aria-hidden="true" /></button></div>
        {canSubmit && activeScope === 'published' ? <button id="library-contribute-trigger" type="button" className={styles.contributeButton} onClick={onOpenContribution}><UploadCloud size={16} aria-hidden="true" />Submit new</button> : null}
      </fieldset>
      {activeFailure ? <EnvironmentBoundaryNotice
        title={unfilteredScopeItemCount ? 'Some sources are unavailable' : `${scopeDefinition.label} is unavailable`}
        message={describeLibraryBoundaryFailure(activeFailure)}
        settingsHref={activeFailure.id === 'google-drive' || activeFailure.id === 'local-folder' ? '/account?section=library&tool=locations' : undefined}
        actionLabel={activeFailure.retryable ? 'Retry' : undefined}
        onAction={activeFailure.retryable ? onRefresh : undefined}
      /> : null}
      {activeFailure && !unfilteredScopeItemCount ? null : activeLoading && !unfilteredScopeItemCount ? <div className={styles.emptyState}><Loader2 className="animate-spin" aria-hidden="true" /><strong>Preparing {activeScope}</strong></div> : viewItems.length ? <div className={styles.objectGrid} aria-label={`${activeScope} Library objects`}>
        {viewItems.map((item) => {
          const pipelineItem = item.scope === 'pipeline' ? item : null;
          const lineageId = pipelineLineageFor(item);
          const originalRevision: PipelineSubmission | null = pipelineItem?.pipeline.submission
            ?? (item.scope === 'published' && lineageId ? publishedRevisionByLineage.get(lineageId) ?? null : null);
          const displayedRevision = originalRevision ? { ...originalRevision, ...voteMetrics[originalRevision.id] } : null;
          const heart = lineageId ? heartMetrics[lineageId] ?? { count: 0, hearted: false } : null;
          const cards = cardsFor(item);
          const face = faces[item.id] ?? 'front';
          const canFlip = cards.some(hasCardBacking);
          return <article key={item.id} className={styles.objectTile} data-selected={selection.objectId === item.id}>
            <button id={`library-object-${item.id}`} type="button" className={styles.objectButton} aria-pressed={selection.objectId === item.id} onClick={() => onSelect(item)} onDoubleClick={() => onOpenDetail(item)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (selection.objectId === item.id) onOpenDetail(item); else onSelect(item); } }}><span className={styles.visualSlot} data-card-face={face}><LibraryVisual item={item} cards={cards} template={templateFor(item)} face={face} /></span><span className={styles.objectCopy}><span className={styles.objectTopline}><small>{item.kindLabel}</small><small>{item.statusLabel}</small></span><strong>{item.name}</strong>{item.scope === 'personal' && item.personal.kind === 'template' ? <small className={styles.objectOwnership}>{item.personal.details.join(' · ')}</small> : null}{serverFiltered && displayedRevision ? <span>{getPipelineRevisionLabel(displayedRevision)}{pipelineItem?.pipeline.catalogPublication ? ' · Current publication' : ''}</span> : null}<span>{item.sourceLabel}</span><p>{item.summary}</p></span></button>
            <button type="button" className={styles.objectOpen} onClick={() => onOpenDetail(item)} aria-label={`Open ${item.name}`}>Open</button>
            {canFlip ? <button type="button" className={styles.objectFlip} onClick={() => setFaces((current) => ({ ...current, [item.id]: face === 'front' ? 'back' : 'front' }))} aria-label={`Show ${face === 'front' ? 'back' : 'front'} of ${item.name}`} title={`Show ${face === 'front' ? 'back' : 'front'}`}><RefreshCcw aria-hidden="true" /></button> : null}
            {item.scope === 'personal' ? <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className={styles.objectMenu} aria-label={`Actions for ${item.name}`}><MoreHorizontal aria-hidden="true" /></button></DropdownMenuTrigger><DropdownMenuContent align="end">
              {item.personal.kind === 'set' && onInspect ? <DropdownMenuItem onSelect={() => onInspect(item)}>Details</DropdownMenuItem> : null}
              {personalActions(item.personal).map((action) => <Fragment key={action.id}>{action.commitment === 'destructive' ? <DropdownMenuSeparator /> : null}<DropdownMenuItem disabled={action.availability.kind === 'disabled'} title={action.availability.kind === 'disabled' ? action.availability.reason : undefined} className={action.commitment === 'destructive' ? 'text-destructive focus:text-destructive' : undefined} onSelect={() => onPersonalAction(action.id, item.personal)}>{action.id === 'library.send-pipeline' ? <UploadCloud aria-hidden="true" /> : action.id === 'library.duplicate' ? <Copy aria-hidden="true" /> : action.id === 'library.delete-copy' ? <Trash2 aria-hidden="true" /> : action.id === 'library.view-source' ? <ExternalLink aria-hidden="true" /> : null}{action.label}</DropdownMenuItem></Fragment>)}
            </DropdownMenuContent></DropdownMenu> : item.scope === 'published' ? <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className={styles.objectMenu} aria-label={`Actions for ${item.name}`}><MoreHorizontal aria-hidden="true" /></button></DropdownMenuTrigger><DropdownMenuContent align="end">
              {getSharedLibraryActions(item).map((action) => <DropdownMenuItem key={action.id} disabled={action.availability.kind === 'disabled'} title={action.availability.kind === 'disabled' ? action.availability.reason : undefined} onSelect={() => onPublishedAction(action.id, item)}>{action.id === 'library.copy-published-template' ? <Copy aria-hidden="true" /> : null}{action.label}</DropdownMenuItem>)}
            </DropdownMenuContent></DropdownMenu> : null}
            {heart ? <div className={styles.reactionActions}><button type="button" disabled={heartBlocked || heartingId === lineageId || heartMetricsLoading || heartMetricsFailed || !lineageId || !heartMetrics[lineageId]} data-active={heart.hearted} onClick={() => onToggleHeart(item)} aria-label={`${heart.hearted ? 'Remove heart from' : 'Heart'} ${item.name}`} title={heartMetricsFailed ? 'Hearts are temporarily unavailable. Refresh to try again.' : heartMetricsLoading ? 'Loading hearts' : isSignedIn ? 'Heart this Pipeline object' : 'Sign in to heart this Pipeline object'}><Heart aria-hidden="true" />{heartMetricsLoading ? '…' : heart.count}</button>{displayedRevision && canReview && isContributorPipelineVoteable(displayedRevision) ? <><button type="button" disabled={isVoteBlocked(displayedRevision.id) || Boolean(voteMetrics[displayedRevision.id]?.voteIssue) || isSelfVoteBlocked(displayedRevision.contributorId)} data-active={displayedRevision.currentUserVote === 'positive'} onClick={() => onVote(displayedRevision.id, item.name, 'positive')} aria-label={`Vote up for ${item.name} revision ${displayedRevision.revisionNumber ?? 'unassigned'}`} title={`Vote up on displayed revision ${displayedRevision.revisionNumber ?? 'unassigned'}`}><ThumbsUp aria-hidden="true" />{displayedRevision.positiveVotes}</button><button type="button" disabled={isVoteBlocked(displayedRevision.id) || Boolean(voteMetrics[displayedRevision.id]?.voteIssue) || isSelfVoteBlocked(displayedRevision.contributorId)} data-active={displayedRevision.currentUserVote === 'negative'} onClick={() => onVote(displayedRevision.id, item.name, 'negative')} aria-label={`Vote down for ${item.name} revision ${displayedRevision.revisionNumber ?? 'unassigned'}`} title={`Vote down on displayed revision ${displayedRevision.revisionNumber ?? 'unassigned'}`}><ThumbsDown aria-hidden="true" />{displayedRevision.negativeVotes}</button></> : null}</div> : null}
          </article>;
        })}
      </div> : <div className={styles.emptyState}><Boxes aria-hidden="true" /><strong>{unfilteredScopeItemCount ? 'No objects match this view' : `${scopeDefinition.label} is ready`}</strong><p>{unfilteredScopeItemCount ? 'Clear the search or change the filter.' : activeScope === 'personal' ? 'Create a Set or connect a location to begin.' : activeScope === 'published' ? 'Your published Pipeline work will appear here.' : 'Shared work available to your account will appear here.'}</p></div>}
    </>}
  </section>;
}
