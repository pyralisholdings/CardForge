"use client";

import { configurationReceipt, pipelineSettingsSnapshot } from '../lib/ownerProgramRoutingContract';
import { ownerPipelineDecisionReceipt } from '../lib/ownerPipelineDecisionContract';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Crown, Save, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useToast } from '@/components/ui/use-toast';
import { FieldHelp } from '@/features/pipeline/components/PipelineContributionUi';
import {
  OwnerAssetLibraryPanel,
  type OwnerAssetOverrideInput,
  type OwnerEditorialReviewInput,
} from '@/features/pipeline/components/OwnerAssetLibraryPanel';
import { OwnerContributorProgramOverview } from '@/features/pipeline/components/OwnerContributorProgramOverview';
import { OwnerStudioRoutingPanel } from '@/features/pipeline/components/OwnerStudioRoutingPanel';
import {
  CompactNumberField,
  DecisionCard,
  NumberField,
} from '@/features/pipeline/components/OwnerContributorProgramControls';
import {
  PIPELINE_TYPES,
  buildPipelineVotingPresetSettings,
  getPipelineVotingPresetLabel,
  type PipelineProgramSettings,
  type PipelineVotingPreset,
} from '@/features/pipeline/lib/pipelineItems';
import type { PipelineProgramView } from '@/features/pipeline/lib/pipelineProgram';
import type { PipelineTemplateSpecimen } from './PipelineContributionModel';
import { getPipelineTypeLabel } from '@/features/pipeline/lib/pipelineAssetTaxonomy';
import { ApiClientError, readApiError, readApiErrorMessage } from '@/infrastructure/http/clientResponses';

import { readReviewPublication, resolvePipelineReviewTarget, type PipelineReviewTarget } from '../lib/pipelineReviewTarget';

interface PipelineItemsResponse {
  program: PipelineProgramView;
}

/** A successful response is not proof unless the receipt confirms this exact revision. */
async function readCommittedDecisionReceipt(response: Response, submissionId: string) {
  const body = await response.json() as { receipt?: unknown };
  const receipt = ownerPipelineDecisionReceipt.safeParse(body.receipt);
  if (!receipt.success || receipt.data.submissionId !== submissionId
    || receipt.data.outcome !== 'committed' || receipt.data.committed !== true) {
    throw new Error('The exact decision receipt could not be confirmed.');
  }
  return receipt.data;
}

export function OwnerContributorProgramPanel({
  target,
  onDirtyChange,
  onRevise,
  onSelectionMutated,
  renderTemplateOutput,
  onOpenRevisionQueue,
  navigationBlocked = false,
}: {
  target?: PipelineReviewTarget;
  onOpenRevisionQueue?: () => void;
  navigationBlocked?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSelectionMutated?: () => void | boolean | Promise<void | boolean>;
  onRevise?: (submission: PipelineProgramView['submissions'][number]) => void;
  renderTemplateOutput?: (specimen: PipelineTemplateSpecimen) => ReactNode;
}) {
  const { toast } = useToast();
  const [program, setProgram] = useState<PipelineProgramView | null>(null);
  const [settings, setSettingsState] = useState<PipelineProgramSettings | null>(null);
  const setSettings: typeof setSettingsState = update => { onDirtyChange?.(true); setSettingsState(update); };
  const [updatingSubmissionId, setUpdatingSubmissionId] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [configurationStatus, setConfigurationStatus] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);

  const loadProgram = useCallback(async () => {
    if (!hasLoadedRef.current) setIsLoading(true);
    setLoadError(null);
    try {
      if (target) await readReviewPublication(target);
      const params = new URLSearchParams({
        query: '',
        assetType: 'all',
        status: 'all',
        trash: target ? 'all' : 'active',
        page: '1',
        pageSize: target ? '50' : '12',
      });
      const response = await fetch(`/api/pipeline?${params.toString()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, 'Unable to load the Contributor program.'));
      const body = await response.json() as PipelineItemsResponse;
      if (target) {
        const total = body.program.submissionPage.total;
        const count = Math.ceil(total / body.program.submissionPage.pageSize);
        for (let next = 2; !body.program.submissions.some(row => row.id === target.submissionId) && next <= count; next += 1) {
          params.set('page', String(next));
          const more = await fetch(`/api/pipeline?${params.toString()}`, { cache: 'no-store' });
          if (!more.ok) throw new Error(await readApiErrorMessage(more, 'The selected revision is unavailable.'));
          const extra = await more.json() as PipelineItemsResponse;
          if (extra.program.submissionPage.total !== total) throw new Error('The review inventory changed. Close and reopen this exact selection.');
          body.program.submissions = extra.program.submissions;
        }
      }
      if (target) {
        const exact = resolvePipelineReviewTarget(target, body.program.submissions);
        setProgram({ ...body.program, submissions: [exact], submissionPage: { ...body.program.submissionPage, page: 1, total: 1 } });
      } else setProgram(body.program);
      setSettingsState(body.program.settings);
      hasLoadedRef.current = true;
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load the Contributor program.';
      setLoadError(message);
      toast({
        title: 'Contributor program unavailable',
        description: message,
        variant: 'destructive',
      });
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [target, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadProgram(), 250);
    return () => window.clearTimeout(timer);
  }, [loadProgram]);

  const saveSettings = async () => {
    if (!settings) return;
    setIsSaving(true); setConfigurationStatus(''); let committed = false;
    try {
      const response = await fetch('/api/pipeline', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings }) });
      if (!response.ok) throw await readApiError(response, 'Program save outcome is unconfirmed. Read exact current settings before another write.');
      const body = await response.json(); const receipt = configurationReceipt.parse(body.receipt);
      if (receipt.outcome !== 'committed' || receipt.committed !== true) throw new Error('Unconfirmed program receipt');
      committed = true;
      const warnings = [...receipt.warnings];
      setConfigurationStatus(`Program rules saved; governed global rebalance acknowledged. ${warnings.join(' ')}`);
      toast({ title: 'Contributor program saved', description: 'Program rules and governed global rebalance are committed. Publication/status/access follow existing policy.' });
      const snapshot = pipelineSettingsSnapshot.safeParse(body.snapshot);
      if (snapshot.success && snapshot.data.configured) { setSettingsState(snapshot.data.settings); onDirtyChange?.(false); }
      else warnings.push('Persisted settings readback is unavailable; do not repeat the committed save.');
      if (body.program) setProgram(body.program);
      try {
        const refreshed = target && onSelectionMutated ? await onSelectionMutated() : await loadProgram();
        if (refreshed === false) warnings.push('Program refresh is incomplete; reopen the view rather than repeating the committed save.');
      } catch { warnings.push('Program refresh is unavailable; reopen the view rather than repeating the committed save.'); }
      setConfigurationStatus(`Program rules saved; governed global rebalance acknowledged. ${warnings.join(' ')}`);
      setLastSavedAt(new Date().toISOString());
    } catch (error) {
      const rejected = error instanceof ApiClientError && error.status < 500;
      const message = committed ? 'Program save is confirmed; follow-up refresh is incomplete. Do not repeat the save.' : rejected ? error.message : 'Program save outcome is unconfirmed. Read exact current settings before any further write; do not replay automatically.';
      setConfigurationStatus(message);
      toast({ title: committed ? 'Contributor program saved' : rejected ? 'Contributor program not saved' : 'Contributor program not confirmed', description: message, variant: committed ? 'default' : 'destructive' });
    } finally { setIsSaving(false); }
  };

  const updateOverride = async (
    submissionId: string,
    input: OwnerAssetOverrideInput,
    success?: { title: string; description: string },
  ): Promise<boolean> => {
    if (target && submissionId !== target.submissionId) throw new Error('The action does not match the selected revision.');
    setUpdatingSubmissionId(submissionId);
    let rejected = false;
    try {
      const response = await fetch(`/api/pipeline/${submissionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!response.ok) { rejected = response.status < 500; throw new Error(await readApiErrorMessage(response, 'Asset control outcome is unconfirmed.')); }
      const receipt = await readCommittedDecisionReceipt(response, submissionId);
      let followupIncomplete = !receipt.refreshComplete || receipt.activityRecorded !== true || receipt.refreshFailures.length > 0 || receipt.nextAction === 'read';
      try {
        const refreshed = target && onSelectionMutated ? await onSelectionMutated() : await loadProgram();
        if (refreshed === false) followupIncomplete = true;
      } catch { followupIncomplete = true; }
      setLastSavedAt(new Date().toISOString());
      onDirtyChange?.(false);
      toast(followupIncomplete ? { title: 'Asset control committed', description: 'Refresh or activity is incomplete. Read current state rather than repeating the decision.' } : success ?? { title: 'Asset control saved', description: 'The owner override and automatic recommendation are now synchronized.' });
      return true;
    } catch (error) {
      toast({
        title: rejected ? 'Asset control not saved' : 'Asset control not confirmed',
        description: `${error instanceof Error ? error.message : 'Asset control outcome is unconfirmed.'}${rejected ? '' : ' Read this exact revision before any further write; do not replay automatically.'}`,
        variant: 'destructive',
      });
      return false;
    } finally {
      setUpdatingSubmissionId(null);
    }
  };

  const updateEditorialReview = async (
    submissionId: string,
    input: OwnerEditorialReviewInput,
  ): Promise<boolean> => {
    if (target && submissionId !== target.submissionId) throw new Error('The action does not match the selected revision.');
    setUpdatingSubmissionId(submissionId);
    let rejected = false;
    try {
      const response = await fetch(`/api/pipeline/${submissionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!response.ok) { rejected = response.status < 500; throw new Error(await readApiErrorMessage(response, 'Editorial review outcome is unconfirmed.')); }
      const receipt = await readCommittedDecisionReceipt(response, submissionId);
      let followupIncomplete = !receipt.refreshComplete || receipt.activityRecorded !== true || receipt.refreshFailures.length > 0 || receipt.nextAction === 'read';
      try {
        const refreshed = target && onSelectionMutated ? await onSelectionMutated() : await loadProgram();
        if (refreshed === false) followupIncomplete = true;
      } catch { followupIncomplete = true; }
      setLastSavedAt(new Date().toISOString());
      onDirtyChange?.(false);
      toast(followupIncomplete ? { title: 'Editorial review committed', description: 'Refresh or activity is incomplete. Read current state rather than repeating the decision.' } : { title: 'Editorial review saved', description: 'The exact revision now carries the recorded publication-quality decision.' });
      return true;
    } catch (error) {
      toast({
        title: rejected ? 'Editorial review not saved' : 'Editorial review not confirmed',
        description: `${error instanceof Error ? error.message : 'Editorial review outcome is unconfirmed.'}${rejected ? '' : ' Read this exact revision before any further write; do not replay automatically.'}`,
        variant: 'destructive',
      });
      return false;
    } finally {
      setUpdatingSubmissionId(null);
    }
  };

  const deleteRevisionNow = async (submissionId:string,confirmationName:string,storagePath:string|null) => {
    if (target && submissionId !== target.submissionId) throw new Error('The action does not match the selected revision.');
    setUpdatingSubmissionId(submissionId);
    try{
      const response=await fetch(`/api/pipeline/${submissionId}/delete-revision`,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({confirmationName,storagePath})
      });
      if(!response.ok)throw new Error(await readApiErrorMessage(response,'Unable to delete selected revision.'));
      if (target && onSelectionMutated) onSelectionMutated(); else await loadProgram();
      toast({title:'Revision deleted',description:'One selected trashed revision was permanently removed.'});
    }catch(error){
      toast({title:'Revision not confirmed deleted',
        description:error instanceof Error?error.message:'Deletion incomplete',variant:'destructive'});
    }finally{setUpdatingSubmissionId(null);}
  };

  const deletePermanently = async (submissionId: string, confirmationName: string) => {
    if (target && submissionId !== target.submissionId) throw new Error('The action does not match the selected revision.');
    setUpdatingSubmissionId(submissionId);
    try {
      const response = await fetch(`/api/pipeline/${submissionId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationName }),
      });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, 'Unable to permanently delete this asset.'));
      await response.json() as PipelineItemsResponse;
      if (target && onSelectionMutated) onSelectionMutated(); else await loadProgram();
      setLastSavedAt(new Date().toISOString());
      onDirtyChange?.(false);
      toast({ title: 'Asset permanently deleted', description: 'The registry entry, revision lineage, votes, and managed storage were removed.' });
    } catch (error) {
      toast({
        title: 'Asset was not deleted',
        description: error instanceof Error ? error.message : 'Unable to permanently delete this asset.',
        variant: 'destructive',
      });
    } finally {
      setUpdatingSubmissionId(null);
    }
  };

  const applyVotingPreset = (preset: PipelineVotingPreset) => {
    if (!settings) return;
    setSettings(buildPipelineVotingPresetSettings(settings, preset, program?.activeContributorCount ?? 1));
  };

  if (isLoading) {
    return (
      <section className="border border-[var(--cf-border)] bg-[var(--cf-surface)] p-6 text-[var(--cf-text-muted)]">
        Loading Contributor program...
      </section>
    );
  }

  if (loadError || !program || !settings) {
    return (
      <section className="border border-[var(--cf-danger-border)] bg-[var(--cf-danger-surface-muted)] p-6 text-[var(--cf-danger)]">
        {configurationStatus ? <p role="status">{configurationStatus}</p> : null}
        <div className="flex items-center gap-3 text-[#ffb8a8]">
          <Crown className="h-5 w-5" />
          <h2 className="font-serif text-2xl text-[#ffe1d8]">Contributor program unavailable</h2>
        </div>
        <p className="mt-3 text-sm leading-6">
          {loadError ?? 'Unable to load the Contributor program.'}
        </p>
        <p className="mt-3 text-sm leading-6 text-[#e7b3a8]">
          Retry when the source is available, or close and refresh Library to select the current exact revision.
        </p>
        <Button
          className="mt-5 border-[#ffb8a8] bg-transparent text-[#ffe1d8] hover:bg-[#2a120d]"
          variant="outline"
          onClick={loadProgram}
        >
          Retry
        </Button>
      </section>
    );
  }

  const lastSavedLabel = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : 'No changes saved in this session';

  if (target) return <TooltipProvider><section aria-label="Exact revision governance" onChangeCapture={() => onDirtyChange?.(true)}>
    <p>Selected revision {target.revisionNumber ?? 'unassigned'} · {target.status}</p>
    <p className="break-all text-xs">{target.assetId ?? 'Not yet cataloged'} · {target.submissionId}</p>
    <OwnerAssetLibraryPanel key={target.submissionId} focused program={program} renderTemplateOutput={renderTemplateOutput}
      query="" assetTypeFilter="all" statusFilter="all" page={1} onQueryChange={() => {}} onAssetTypeFilterChange={() => {}}
      onStatusFilterChange={() => {}} onPageChange={() => {}} updatingSubmissionId={updatingSubmissionId}
      onUpdateOverride={updateOverride} onUpdateEditorialReview={updateEditorialReview} onDeletePermanently={deletePermanently}
      onDeleteRevisionNow={deleteRevisionNow} onRevisionCreated={async () => { const refreshed = target && onSelectionMutated ? await onSelectionMutated() : await loadProgram(); if (refreshed === false) throw new Error('Contributor program refresh is incomplete.'); }} onRevise={onRevise} />
  </section></TooltipProvider>;

  return (
    <TooltipProvider>
    <section onChangeCapture={() => onDirtyChange?.(true)} className="border border-[var(--cf-warning-border)] bg-[var(--cf-surface)] p-6">
      <OwnerContributorProgramOverview program={program} settings={settings} lastSavedLabel={lastSavedLabel} />

      <div className="mt-5 border border-[var(--cf-border)] p-4">
        <h3 className="font-serif text-xl">Review queue</h3>
        <p className="mt-2 text-sm text-[var(--cf-text-muted)]">Discover and filter every authorized submission in Library’s Pipeline revision queue. Select a revision there for Review &amp; manage; Desk offers the same controls for an exact published selection.</p>
        {onOpenRevisionQueue ? <Button type="button" className="mt-3" variant="outline" disabled={navigationBlocked || isSaving} onClick={onOpenRevisionQueue}>Open Library revision queue</Button> : null}
        {navigationBlocked ? <p className="mt-2 text-sm">Save these changes, or close and discard them, before opening the queue.</p> : null}
      </div>
      <Tabs defaultValue="rules" className="mt-5 space-y-5">
        <TabsList className="flex h-auto flex-wrap justify-start rounded-none border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-1">
          <TabsTrigger value="studio-map" className="rounded-none border-b-2 border-transparent px-3 py-2 text-sm text-[var(--cf-text-subtle)] data-[state=active]:border-[var(--cf-accent)] data-[state=active]:bg-[#1b140c] data-[state=active]:text-[var(--cf-accent-text)]">Studio map</TabsTrigger>
          <TabsTrigger value="rules" className="rounded-none border-b-2 border-transparent px-3 py-2 text-sm text-[var(--cf-text-subtle)] data-[state=active]:border-[var(--cf-accent)] data-[state=active]:bg-[#1b140c] data-[state=active]:text-[var(--cf-accent-text)]">Pipeline rules</TabsTrigger>
        </TabsList>
        <TabsContent value="studio-map" className="mt-0">
          <OwnerStudioRoutingPanel />
        </TabsContent>
        <TabsContent value="rules" className="mt-0">
          {configurationStatus ? <p role="status" className="text-sm">{configurationStatus}</p> : null}
          <fieldset disabled={isSaving}>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_0.9fr]">
        <div className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-serif text-xl text-[var(--cf-text-strong)]">Monthly Contributor contract</h3>
            <FieldHelp text="These controls define who can participate, how often Contributors can upload, and the monthly contribution expectation." />
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <NumberField label="Max Contributors" help="Total active Contributor slots in the curated program." value={settings.maxActiveContributors} onChange={(value) => setSettings({ ...settings, maxActiveContributors: value })} />
            <NumberField label="Submission allowance" help="Maximum site-submitted assets one Contributor can upload each calendar month. Submissions left is calculated from this." value={settings.monthlySubmissionLimit} onChange={(value) => setSettings({ ...settings, monthlySubmissionLimit: value })} />
            <NumberField label="Source file ceiling (MB)" help="Maximum size of one Forge Review media or font upload. Large files upload directly to managed storage; local browser projects are not affected." value={settings.maxSubmissionFileSizeMb} onChange={(value) => setSettings({ ...settings, maxSubmissionFileSizeMb: value })} />
            <NumberField label="Required published" help="Minimum published assets expected from each active Contributor per calendar month." value={settings.monthlyPublishedRequirement} onChange={(value) => setSettings({ ...settings, monthlyPublishedRequirement: value })} />
          </div>
        </div>

        <div className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-serif text-xl text-[var(--cf-text-strong)]">Voting impact</h3>
            <FieldHelp text="One vote threshold starts automatic ranking. Starter and Creator Pass percentages then decide the tier, while capacity decides whether the asset is live or waiting." />
          </div>
          <div className="mt-4 border border-[#342719] bg-[var(--cf-surface)] p-3">
            <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[var(--cf-text-subtle)]">
              <Users className="h-3.5 w-3.5 text-[var(--cf-accent)]" />
              Voting presets
            </div>
            <p className="mt-2 text-xs leading-5 text-[var(--cf-text-muted)]">
              Start with solo review while you are the only Contributor, then raise vote gates as the roster grows.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {(['solo', 'currentRoster', 'launchRoster', 'fullCouncil'] as PipelineVotingPreset[]).map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="justify-start rounded-none border-[var(--cf-border)] bg-transparent text-[var(--cf-accent-text)] hover:border-[var(--cf-accent)] hover:bg-[var(--cf-surface-hover)]"
                  onClick={() => applyVotingPreset(preset)}
                >
                  {getPipelineVotingPresetLabel(preset, program.activeContributorCount)}
                </Button>
              ))}
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <NumberField label="Reviewers to decide" help="Distinct Contributors required before a revision can reach a final automatic decision." value={settings.minimumVotesForGrading} onChange={(value) => setSettings({ ...settings, minimumVotesForGrading: value })} />
            <NumberField label="Starter %" help="Minimum positive vote percentage for automatic Starter placement." value={settings.freeAssetMinimumPositiveVotePercent} onChange={(value) => setSettings({ ...settings, freeAssetMinimumPositiveVotePercent: value })} />
            <NumberField label="Creator Pass %" help="Minimum positive vote percentage for automatic Creator Pass placement." value={settings.paidAssetMinimumPositiveVotePercent} onChange={(value) => setSettings({ ...settings, paidAssetMinimumPositiveVotePercent: value })} />
            <NumberField label="Minimum review days" help="A revision may be recommended immediately, but automatic publication or decline waits this many days." value={settings.reviewMinimumAgeDays} onChange={(value) => setSettings({ ...settings, reviewMinimumAgeDays: value })} />
            <NumberField label="Inactive review days" help="Unresolved unpublished work moves to recoverable Trash after this many inactive days." value={settings.reviewInactivityDays} onChange={(value) => setSettings({ ...settings, reviewInactivityDays: value })} />
            <NumberField label="Trash recovery days" help="Never-published work remains recoverable for this many days before permanent cleanup is allowed." value={settings.trashRetentionDays} onChange={(value) => setSettings({ ...settings, trashRetentionDays: value })} />
          </div>
        </div>
      </div>

      <div className="mt-6 border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="font-serif text-xl text-[var(--cf-text-strong)]">Asset type caps</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--cf-text-muted)]">
              Set Starter and Creator Pass capacity in one row per accepted asset type. Publish Total is computed from both tiers.
            </p>
          </div>
          <FieldHelp text="Publish Total is Starter cap plus Creator Pass cap, which prevents conflicting live-library limits." />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--cf-border)] text-left text-xs uppercase tracking-[0.14em] text-[var(--cf-text-subtle)]">
                <th className="py-3 pr-3 font-medium">Asset family</th>
                <th className="px-3 py-3 font-medium">Starter cap</th>
                <th className="px-3 py-3 font-medium">Creator Pass cap</th>
                <th className="px-3 py-3 font-medium">Publish Total</th>
              </tr>
            </thead>
            <tbody>
              {PIPELINE_TYPES.map((type) => (
                <tr key={type} className="border-b border-[#342719] last:border-b-0">
                  <td className="py-3 pr-3 text-[var(--cf-accent-text)]">{getPipelineTypeLabel(type)}</td>
                  <td className="px-3 py-3">
                    <CompactNumberField
                      ariaLabel={`${getPipelineTypeLabel(type)} starter cap`}
                      value={settings.tierCapsByType[type].free}
                      onChange={(value) => setSettings({
                        ...settings,
                        publishCapsByType: {
                          ...settings.publishCapsByType,
                          [type]: value + settings.tierCapsByType[type].paid,
                        },
                        tierCapsByType: {
                          ...settings.tierCapsByType,
                          [type]: { ...settings.tierCapsByType[type], free: value },
                        },
                      })}
                    />
                  </td>
                  <td className="px-3 py-3">
                    <CompactNumberField
                      ariaLabel={`${getPipelineTypeLabel(type)} creator pass cap`}
                      value={settings.tierCapsByType[type].paid}
                      onChange={(value) => setSettings({
                        ...settings,
                        publishCapsByType: {
                          ...settings.publishCapsByType,
                          [type]: settings.tierCapsByType[type].free + value,
                        },
                        tierCapsByType: {
                          ...settings.tierCapsByType,
                          [type]: { ...settings.tierCapsByType[type], paid: value },
                        },
                      })}
                    />
                  </td>
                  <td className="px-3 py-3">
                    <div className="grid h-10 min-w-24 place-items-center border border-[#3d3324] bg-[var(--cf-surface)] px-3 text-[var(--cf-accent-text)]">
                      {settings.tierCapsByType[type].free + settings.tierCapsByType[type].paid}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-5 grid gap-5">
        <div className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4">
          <h3 className="font-serif text-xl text-[var(--cf-text-strong)]">Live library cap pressure</h3>
          <p className="mt-2 text-sm leading-6 text-[var(--cf-text-muted)]">
            Caps control which free and paid assets can remain live in Studio libraries. Reducing a cap moves the lowest-signal live assets back into candidate review; failed assets move to archive.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[42rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--cf-border)] text-left text-xs uppercase tracking-[0.14em] text-[var(--cf-text-subtle)]">
                  <th className="py-3 pr-3 font-medium">Asset family</th>
                  <th className="px-3 py-3 font-medium">Live</th>
                  <th className="px-3 py-3 font-medium">Cap</th>
                  <th className="px-3 py-3 font-medium">Open</th>
                  <th className="px-3 py-3 font-medium">Candidates</th>
                  <th className="px-3 py-3 font-medium">Archive</th>
                </tr>
              </thead>
              <tbody>
                {program.assetTypeSummaries.map((summary) => (
                  <tr key={summary.assetType} className="border-b border-[#342719] last:border-b-0">
                    <td className="py-3 pr-3 text-[var(--cf-accent-text)]">{getPipelineTypeLabel(summary.assetType)}</td>
                    <td className="px-3 py-3 text-[var(--cf-text-muted)]">{summary.publishedCount} live / {summary.starterCount} starter / {summary.creatorPassCount} creator</td>
                    <td className="px-3 py-3 text-[var(--cf-text-muted)]">{summary.publishCap}</td>
                    <td className={`px-3 py-3 ${summary.overPublishCapBy > 0 ? 'text-[var(--cf-danger)]' : 'text-[var(--cf-success)]'}`}>
                      {summary.overPublishCapBy > 0 ? `${summary.overPublishCapBy} over` : `${summary.openPublishSlots} open`}
                    </td>
                    <td className="px-3 py-3 text-[var(--cf-text-muted)]">{summary.candidateCount}</td>
                    <td className="px-3 py-3 text-[var(--cf-text-muted)]">{summary.archiveCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-4">
        <DecisionCard label="Gathering signal" body={`Under ${settings.minimumVotesForGrading} votes stays in review.`} />
        <DecisionCard label="Automatic retire" body={`Below ${settings.freeAssetMinimumPositiveVotePercent}% positive retires until stronger recovery votes arrive.`} />
        <DecisionCard label="Automatic Starter" body={`${settings.freeAssetMinimumPositiveVotePercent}-${settings.paidAssetMinimumPositiveVotePercent - 1}% positive competes for Starter capacity.`} />
        <DecisionCard label="Automatic Creator Pass" body={`${settings.paidAssetMinimumPositiveVotePercent}%+ positive competes for Creator Pass capacity.`} />
      </div>

      <Button className="mt-5 bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:bg-[var(--cf-accent)]" disabled={isSaving} onClick={saveSettings}>
        <Save className="mr-2 h-4 w-4" />
        {isSaving ? 'Saving Contributor program...' : 'Save Contributor program'}
      </Button>
          </fieldset>
        </TabsContent>
      </Tabs>

    </section>
    </TooltipProvider>
  );
}
