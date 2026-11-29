"use client";
import { getPipelineTrashState } from '../lib/pipelineTrash';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Archive, Check, Eye, Save, Sparkles, X } from 'lucide-react';

import { MediaPresentationPreview } from './MediaPresentationRevision';
import { Button } from '@/components/ui/button';
import { ControlledTaxonomySelect } from '@/features/pipeline/components/ControlledTaxonomySelect';
import { ContentQualityGuidance } from '@/features/pipeline/components/ContentQualityGuidance';
import {
  AppearanceSurface,
  appearanceToStyle,
  CardPreview,
  shapeClipPath,
  TemplateThumbnail,
} from '@/features/card-rendering/client';
import {
  canRenderImagePreview,
  getContributorLabel,
  getReviewProgressLabel,
  getReviewProgressPercent,
  getSubmissionNextStep,
  buildPipelineTemplateSpecimen,
  getPipelineSubmissionTemplate,
  getTemplatePreviewId,
  type PipelineTemplateSpecimen,
  type PipelinePublishedTemplatePreview,
  type PipelineTemplateSpecimenSource,
  tierClasses,
  type PipelineSubmission,
} from '@/features/pipeline/components/PipelineContributionModel';
import {
  getPipelineStudioDestinationLabel,
  getPipelineDecisionReasonLabel,
  getPipelineStatusDescription,
  getPipelineStatusLabel,
  getPipelineTierDescription,
  getPipelineTierLabel,
  getPipelineTypeLabel,
} from '@/features/pipeline/lib/pipelineAssetTaxonomy';
import {
  CARDFORGE_COMPATIBILITY_OPTIONS,
  CARDFORGE_SPECIALTY_OPTIONS,
  CARDFORGE_USE_CASE_OPTIONS,
  CARDFORGE_VARIANT_KIND_OPTIONS,
  formatContentTaxonomyTag,
  getSemanticRoleOptions,
  hasRequiredPipelineClassification,
  type PipelineSemanticRole,
  type PipelineVariantKind,
} from '@/features/pipeline/lib/contentTaxonomy';
import type { PipelineProgramView } from '@/features/pipeline/lib/pipelineProgram';
import { isRepositoryStyle } from '@/features/pipeline/lib/registryContentValidation';
import type { AppearanceStylePreset, TCGCardTemplate } from '@/domain/templates';

const getFontPreviewFormat = (url: string, mimeType?: string | null): string => {
  if (mimeType === 'font/woff2') return 'woff2';
  if (mimeType === 'font/woff' || mimeType === 'application/font-woff') return 'woff';
  if (mimeType === 'font/ttf' || mimeType === 'application/x-font-ttf') return 'truetype';
  const extension = /[?&]format=(woff2?|ttf|otf)(?:&|$)/u.exec(url)?.[1] ?? url.split('?')[0]?.split('.').pop()?.toLowerCase();
  if (extension === 'woff2') return 'woff2';
  if (extension === 'woff') return 'woff';
  if (extension === 'ttf') return 'truetype';
  return 'opentype';
};

const parseTaxonomySelection = (value: string): string[] => [...new Set(
  value.split(',').map((tag) => tag.trim()).filter(Boolean),
)];

export function EditSubmissionForm({
  assetType,
  name,
  description,
  previewUrl,
  sourceNotes,
  specialtyTags,
  useCaseTags,
  semanticRole,
  visualFamily,
  variantKind,
  variantLabel,
  compatibilityTags,
  requestedStudioDestination,
  destinationOptions,
  isDraft,
  isSaving,
  onNameChange,
  onDescriptionChange,
  onPreviewUrlChange,
  onSourceNotesChange,
  onSpecialtyTagsChange,
  onUseCaseTagsChange,
  onSemanticRoleChange,
  onVisualFamilyChange,
  onVariantKindChange,
  onVariantLabelChange,
  onCompatibilityTagsChange,
  onRequestedStudioDestinationChange,
  onCancel,
  onSave,
  onSubmit,
}: {
  assetType: PipelineSubmission['assetType'];
  name: string;
  description: string;
  previewUrl: string;
  sourceNotes: string;
  specialtyTags: string;
  useCaseTags: string;
  semanticRole: PipelineSemanticRole;
  visualFamily: string;
  variantKind: PipelineVariantKind;
  variantLabel: string;
  compatibilityTags: string;
  requestedStudioDestination: string;
  destinationOptions: Array<{ value: string; label: string }>;
  isDraft: boolean;
  isSaving: boolean;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onPreviewUrlChange: (value: string) => void;
  onSourceNotesChange: (value: string) => void;
  onSpecialtyTagsChange: (value: string) => void;
  onUseCaseTagsChange: (value: string) => void;
  onSemanticRoleChange: (value: PipelineSemanticRole) => void;
  onVisualFamilyChange: (value: string) => void;
  onVariantKindChange: (value: PipelineVariantKind) => void;
  onVariantLabelChange: (value: string) => void;
  onCompatibilityTagsChange: (value: string) => void;
  onRequestedStudioDestinationChange: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="mt-3 grid gap-3 border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3">
      <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
        Name
        <input className="border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" value={name} onChange={(event) => onNameChange(event.target.value)} />
      </label>
      <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
        Preview URL
        <input className="border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" value={previewUrl} onChange={(event) => onPreviewUrlChange(event.target.value)} />
      </label>
      <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
        Description
        <textarea className="min-h-24 border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" value={description} onChange={(event) => onDescriptionChange(event.target.value)} />
      </label>
      <div className="grid gap-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-canvas)] p-3">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">Content identity</p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
            Semantic role
            <select className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" value={semanticRole} onChange={(event) => onSemanticRoleChange(event.target.value as PipelineSemanticRole)}>
              {getSemanticRoleOptions(assetType).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
            Visual family / pack
            <input className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" maxLength={80} value={visualFamily} onChange={(event) => onVisualFamilyChange(event.target.value)} />
          </label>
          <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
            Family relationship
            <select className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" value={variantKind} onChange={(event) => onVariantKindChange(event.target.value as PipelineVariantKind)}>
              {CARDFORGE_VARIANT_KIND_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
            Variant label
            <input className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]" maxLength={80} value={variantLabel} onChange={(event) => onVariantLabelChange(event.target.value)} />
          </label>
        </div>
        <ControlledTaxonomySelect
          label="Compatibility"
          selectedIds={parseTaxonomySelection(compatibilityTags)}
          options={CARDFORGE_COMPATIBILITY_OPTIONS}
          onChange={(value) => onCompatibilityTagsChange(value.join(','))}
          emptyLabel="Optional compositional traits."
        />
      </div>
      <ContentQualityGuidance role={semanticRole} />
      <div className="grid gap-3 md:grid-cols-2">
        <ControlledTaxonomySelect
          label="Specialties"
          selectedIds={parseTaxonomySelection(specialtyTags)}
          options={CARDFORGE_SPECIALTY_OPTIONS}
          onChange={(value) => onSpecialtyTagsChange(value.join(','))}
        />
        <ControlledTaxonomySelect
          label="Use cases"
          selectedIds={parseTaxonomySelection(useCaseTags)}
          options={CARDFORGE_USE_CASE_OPTIONS}
          onChange={(value) => onUseCaseTagsChange(value.join(','))}
          emptyLabel={hasRequiredPipelineClassification(assetType, parseTaxonomySelection(specialtyTags), []) ? 'Optional for a General reusable resource.' : 'Choose at least one use case.'}
        />
      </div>
      <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
        Studio placement
        <select
          className="border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]"
          value={requestedStudioDestination}
          onChange={(event) => onRequestedStudioDestinationChange(event.target.value)}
        >
          <option value="">Choose placement</option>
          {destinationOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">
        Source and rights notes
        <textarea
          className="min-h-24 border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-sm normal-case tracking-normal text-[var(--cf-accent-text)]"
          placeholder="State sources, licensing, AI assistance (used/none) and the non-sensitive AI process if used."
          value={sourceNotes}
          onChange={(event) => onSourceNotesChange(event.target.value)}
        />
      </label>
      <p className="text-xs leading-5 text-[var(--cf-text-subtle)]">
        Studio placement controls where creators find it. Keep the rights and AI disclosures attached to this exact revision; Owner quality review depends on this evidence.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button className="bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:bg-[var(--cf-accent)]" disabled={isSaving} onClick={onSave}>
          <Save className="mr-2 h-4 w-4" />
          {isSaving ? 'Saving...' : isDraft ? 'Save Pipeline draft' : 'Save'}
        </Button>
        {isDraft ? (
          <Button className="bg-[#8fbf75] text-[#0e170b] hover:bg-[#a8d98c]" disabled={isSaving} onClick={onSubmit}>
            {isSaving ? 'Submitting...' : 'Submit for owner review'}
          </Button>
        ) : null}
        <Button variant="outline" className="border-[var(--cf-border)] bg-transparent text-[var(--cf-accent-text)]" disabled={isSaving} onClick={onCancel}>
          <X className="mr-2 h-4 w-4" />
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function AssetRow({
  submission,
  program,
  templatePreviews,
  renderTemplateOutput,
  children,
  expanded = false,
  onToggleExpanded,
  editForm,
  compact = false,
}: {
  submission: PipelineSubmission;
  program: Pick<PipelineProgramView, 'settings'>;
  templatePreviews: Record<string, PipelinePublishedTemplatePreview>;
  renderTemplateOutput?: (specimen: PipelineTemplateSpecimen) => ReactNode;
  children?: ReactNode;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  editForm?: ReactNode;
  compact?: boolean;
}) {
  const progressPercent = getReviewProgressPercent(
    submission,
    program.settings.minimumVotesForGrading
  );
  const automaticProgressLabel = getReviewProgressLabel(
    submission,
    program.settings.minimumVotesForGrading
  );
  const progressLabel = submission.ownerStatusOverride
    ? `Automatic signal: ${automaticProgressLabel}`
    : automaticProgressLabel;

  return (
    <div className="border border-[var(--cf-border-subtle)] bg-[var(--cf-canvas)] p-3">
      <div className={compact ? "grid gap-3" : "grid gap-3 sm:grid-cols-[4rem_1fr_auto] sm:items-center"}>
        <div className="grid h-16 w-16 place-items-center overflow-hidden border border-[var(--cf-border)] bg-[var(--cf-surface)] bg-[linear-gradient(45deg,rgba(255,255,255,0.04)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.04)_75%),linear-gradient(45deg,rgba(255,255,255,0.04)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.04)_75%)] bg-[length:16px_16px] bg-[position:0_0,8px_8px]">
          <AssetPreview submission={submission} templatePreviews={templatePreviews} renderTemplateOutput={renderTemplateOutput} />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-[var(--cf-accent-text)]">{submission.name}</p>
            <span className="border border-[var(--cf-border)] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-accent)]">
              Status: {getPipelineTrashState(submission).trashed ? 'Trash' : getPipelineStatusLabel(submission.status)}
            </span>
            <span className="border border-[#35445a] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#b9d5ff]">
              By: {getContributorLabel(submission)}
            </span>
            <span className={`border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${tierClasses[submission.calculatedAccessTier]}`}>
              Tier: {getPipelineTierLabel(submission.calculatedAccessTier)}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--cf-text-muted)]">
            {getPipelineTypeLabel(submission.assetType, { plural: false })} - +{submission.positiveVotes} / -{submission.negativeVotes} - {submission.positiveVotes + submission.negativeVotes > 0 ? `vote approval ${submission.qualityScore}%` : 'not yet rated'}
          </p>
          <div className="mt-2 grid gap-1">
            <div className="h-1.5 overflow-hidden bg-[#2b2116]" aria-hidden="true">
              <div className="h-full bg-[var(--cf-accent)]" style={{ width: `${progressPercent}%` }} />
            </div>
            <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">{progressLabel}</p>
          </div>
          <p className="mt-1 text-xs text-[var(--cf-text-subtle)]">
            {getPipelineDecisionReasonLabel(submission.tierDecisionReason ?? submission.decisionReason)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onToggleExpanded ? (
            <Button
              size="sm"
              variant="outline"
              className="border-[var(--cf-border)] bg-transparent text-[var(--cf-accent-text)]"
              onClick={onToggleExpanded}
              aria-label={`${expanded ? 'Hide' : 'Show'} ${submission.name} preview`}
            >
              <Eye className="h-4 w-4" />
            </Button>
          ) : null}
          {children ?? (submission.status === 'published' ? <Check className="h-5 w-5 text-[#8be0a4]" /> : null)}
        </div>
      </div>
      {expanded ? (
        <div className={`mt-3 grid gap-3 border-t border-[var(--cf-border-subtle)] pt-3 ${compact ? "" : "lg:grid-cols-[minmax(14rem,22rem)_1fr]"}`}>
          <div className="grid min-h-48 min-w-0 place-items-center overflow-hidden border border-[var(--cf-border)] bg-[var(--cf-surface)] bg-[linear-gradient(45deg,rgba(255,255,255,0.04)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.04)_75%),linear-gradient(45deg,rgba(255,255,255,0.04)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.04)_75%)] bg-[length:18px_18px] bg-[position:0_0,9px_9px]">
            <AssetPreview submission={submission} templatePreviews={templatePreviews} renderTemplateOutput={renderTemplateOutput} expanded />
          </div>
          <div className="text-sm leading-6 text-[var(--cf-text-muted)]">
            <p>{submission.description || 'No notes were provided for this asset.'}</p>
            <div className={compact ? "mt-3 grid gap-3" : "mt-3 grid gap-3 md:grid-cols-3"}>
              <div className="border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3">
                <p className="text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">Status meaning</p>
                <p className="mt-1 text-xs leading-5 text-[var(--cf-text-muted)]">{submission.status === 'published' ? 'This submission has been published. Its status does not identify the current catalog revision.' : getPipelineStatusDescription(submission.status)}</p>
              </div>
              <div className="border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3">
                <p className="text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">Tier meaning</p>
                <p className="mt-1 text-xs leading-5 text-[var(--cf-text-muted)]">{getPipelineTierDescription(submission.calculatedAccessTier)}</p>
              </div>
              <div className="border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3">
                <p className="text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">Next step</p>
                <p className="mt-1 text-xs leading-5 text-[var(--cf-text-muted)]">{getSubmissionNextStep(submission, program)}</p>
              </div>
            </div>
            <dl className="mt-3 grid gap-2 text-xs text-[var(--cf-text-subtle)] sm:grid-cols-2">
              <div><dt className="uppercase tracking-[0.12em]">Contributor</dt><dd className="break-all text-[var(--cf-text-muted)]">{getContributorLabel(submission)}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Automatic result</dt><dd className="break-all text-[var(--cf-text-muted)]">{getPipelineStatusLabel(submission.automatedStatus)} / {getPipelineTierLabel(submission.automatedAccessTier)}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Owner override</dt><dd className="break-all text-[var(--cf-text-muted)]">{submission.ownerStatusOverride || submission.ownerAccessTierOverride ? [submission.ownerStatusOverride, submission.ownerAccessTierOverride].filter(Boolean).join(' / ') : 'None - automatic'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Live catalog id</dt><dd className="break-all text-[var(--cf-text-muted)]">{submission.registryAssetId ?? 'Not published'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Studio placement</dt><dd className="text-[var(--cf-text-muted)]">{submission.requestedStudioDestination ? getPipelineStudioDestinationLabel(submission.requestedStudioDestination) : 'Not confirmed'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Semantic role</dt><dd className="text-[var(--cf-text-muted)]">{formatContentTaxonomyTag(submission.semanticRole)}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Visual family</dt><dd className="text-[var(--cf-text-muted)]">{submission.visualFamily ?? 'Independent object'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Family variant</dt><dd className="text-[var(--cf-text-muted)]">{formatContentTaxonomyTag(submission.variantKind)}{submission.variantLabel ? ` · ${submission.variantLabel}` : ''}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Compatibility</dt><dd className="text-[var(--cf-text-muted)]">{submission.compatibilityTags.length ? submission.compatibilityTags.map(formatContentTaxonomyTag).join(', ') : 'Not specified'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Specialties</dt><dd className="text-[var(--cf-text-muted)]">{submission.specialtyTags.length ? submission.specialtyTags.map(formatContentTaxonomyTag).join(', ') : 'Not confirmed'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Use cases</dt><dd className="text-[var(--cf-text-muted)]">{submission.useCaseTags.length ? submission.useCaseTags.map(formatContentTaxonomyTag).join(', ') : hasRequiredPipelineClassification(submission.assetType, submission.specialtyTags, []) ? 'General reusable resource' : 'Not confirmed'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Source and rights</dt><dd className="text-[var(--cf-text-muted)]">{submission.sourceNotes || 'Not confirmed'}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">{submission.status === 'draft' ? 'Draft created' : 'Submitted'}</dt><dd className="text-[var(--cf-text-muted)]">{new Date(submission.submittedAt).toLocaleDateString()}</dd></div>
              <div><dt className="uppercase tracking-[0.12em]">Updated</dt><dd className="text-[var(--cf-text-muted)]">{submission.updatedAt ? new Date(submission.updatedAt).toLocaleDateString() : 'Not updated'}</dd></div>
            </dl>
            {editForm}
          </div>
        </div>
      ) : editForm}
    </div>
  );
}

function AssetPreview({
  submission,
  templatePreviews,
  renderTemplateOutput,
  expanded = false,
}: {
  submission: PipelineSubmission;
  templatePreviews: Record<string, PipelinePublishedTemplatePreview>;
  renderTemplateOutput?: (specimen: PipelineTemplateSpecimen) => ReactNode;
  expanded?: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const templateId = getTemplatePreviewId(submission);
  const publication = templateId ? templatePreviews[templateId] : undefined;
  const matchingPublication = publication?.lineageId === submission.lineageId ? publication : undefined;
  const selectedIsCurrent = matchingPublication?.submissionId === submission.id;
  const pending = ['draft', 'submitted', 'voting', 'publish_candidate'].includes(submission.status);
  // Current catalog bytes may compare a pending candidate, but must never
  // stand in for an unavailable historical submission.
  const livePreview = pending || selectedIsCurrent ? matchingPublication : undefined;
  const template = livePreview?.template;
  const pipelineRecipe = isRepositoryStyle(submission.sourcePayload)
    ? submission.sourcePayload
    : null;
  const proposedTemplate = getPipelineSubmissionTemplate(submission);

  useEffect(() => {
    setImageFailed(false);
  }, [submission.previewUrl]);

  if (pipelineRecipe) {
    return <PipelineRecipePreview recipe={pipelineRecipe} expanded={expanded} />;
  }

  if (proposedTemplate || template) {
    const primaryTemplate = selectedIsCurrent ? template! : proposedTemplate ?? template!;
    if (!expanded) return <TemplateThumbnail template={primaryTemplate} />;
    if (pending && proposedTemplate && template) {
      return (
        <div className="grid min-w-0 gap-3 overflow-x-auto p-4">
          <p className="text-xs leading-5 text-[var(--cf-text-subtle)]">
            Exact candidate submission <span className="font-mono">{submission.id}</span>
            {' · '}lineage <span className="font-mono">{submission.lineageId ?? 'unknown'}</span>
            {' · '}revision {submission.revisionNumber ?? 'unknown'}
            {' · '}pinned base revision {submission.baseRevisionNumber ?? 'unknown'}
            {submission.targetRegistryAssetId ? <> {' · '}registry asset <span className="font-mono">{submission.targetRegistryAssetId}</span></> : null}
          </p>
          <div className="flex min-w-0 w-full flex-wrap items-start gap-4">
            <TemplateComparisonPreview label="Current live" submission={submission} source="live" livePreview={livePreview} template={template} id={`live-${submission.id}`} renderTemplateOutput={renderTemplateOutput} />
            <TemplateComparisonPreview label={`Proposed revision ${submission.revisionNumber ?? ''}`.trim()} submission={submission} source="candidate" template={proposedTemplate} id={`proposed-${submission.id}`} renderTemplateOutput={renderTemplateOutput} />
          </div>
        </div>
      );
    }
    const source: PipelineTemplateSpecimenSource = selectedIsCurrent ? 'live' : pending ? 'candidate' : 'submission';
    const specimen = buildPipelineTemplateSpecimen(submission, source, livePreview);
    if (specimen) {
      return (
        <div className="max-h-[30rem] w-full overflow-auto p-4">
          <TemplateComparisonPreview
            label={source === 'live' ? 'Current live' : source === 'candidate' ? `Proposed revision ${submission.revisionNumber ?? 'unassigned'}` : `Selected historical revision ${submission.revisionNumber ?? 'unassigned'}`}
            submission={submission}
            source={source}
            livePreview={livePreview}
            template={primaryTemplate}
            id={`single-${submission.id}`}
            renderTemplateOutput={renderTemplateOutput}
          />
        </div>
      );
    }
    return (
      <div className="max-h-[26rem] w-full overflow-auto p-4">
        <CardPreview
          card={{ template: primaryTemplate, data: primaryTemplate.templatePreviewData ?? {}, uniqueId: `pipeline-preview-${submission.id}` }}
          targetWidthPx={260}
          isEditorPreview
        />
      </div>
    );
  }

  if (submission.assetType === 'templates') return <p>Exact selected Template source is unavailable; no current revision was substituted.</p>;

  if (submission.mediaPresentation) {
    return submission.sourceUrl
      ? <MediaPresentationPreview sourceUrl={submission.sourceUrl} presentation={submission.mediaPresentation} />
      : <p>Exact source preview requires Owner or original contributor access.</p>;
  }

  if (submission.assetType === 'fonts') {
    const fontFamily = `pipeline-preview-${submission.id}`;
    const fontUrl = submission.sourceUrl || submission.previewUrl;
    return (
      <div className={`grid h-full w-full place-items-center text-center ${expanded ? 'gap-4 p-6' : 'p-2'}`}>
        {fontUrl ? (
          <style>{[
            '@font-face {',
            `  font-family: "${fontFamily}";`,
            `  src: url("${fontUrl.replace(/"/g, '\\"')}") format("${getFontPreviewFormat(fontUrl, submission.sourceMimeType)}");`,
            '  font-weight: 100 900;',
            '  font-style: normal;',
            '  font-display: swap;',
            '}',
          ].join('\n')}</style>
        ) : null}
        <p
          className={expanded ? 'text-4xl leading-none text-[var(--cf-accent-text)]' : 'text-xl leading-none text-[var(--cf-accent-text)]'}
          style={{ fontFamily: fontUrl ? `"${fontFamily}", serif` : undefined }}
        >
          Aa
        </p>
        {expanded ? (
          <div className="space-y-2">
            <p className="text-sm text-[var(--cf-accent-text)]" style={{ fontFamily: fontUrl ? `"${fontFamily}", serif` : undefined }}>
              The quick forge preview
            </p>
            <p className="text-xs leading-5 text-[var(--cf-text-subtle)]">
              Review readability, license notes, and intended text role before voting.
            </p>
          </div>
        ) : null}
      </div>
    );
  }

  if (canRenderImagePreview(submission) && !imageFailed) {
    return (
      <img
        src={submission.previewUrl}
        alt=""
        className={expanded ? 'max-h-80 w-full object-contain p-3' : 'h-full w-full object-contain p-1'}
        onError={() => setImageFailed(true)}
      />
    );
  }

  const isStructured = submission.previewUrl.startsWith('/api/templates') || submission.previewUrl.startsWith('/api/styles');
  const message = imageFailed
    ? 'Preview image could not be loaded.'
    : isStructured
      ? 'This asset uses structured data instead of a direct image preview.'
      : 'No preview file has been attached yet.';

  return (
    <div className={`grid h-full w-full place-items-center text-center text-[var(--cf-text-muted)] ${expanded ? 'gap-2 p-6' : 'px-2'}`}>
      {expanded ? <Archive className="mx-auto h-8 w-8 text-[var(--cf-text-subtle)]" /> : null}
      <p className={`${expanded ? 'text-sm font-medium text-[var(--cf-accent-text)]' : 'text-[10px] uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]'}`}>
        {getPipelineTypeLabel(submission.assetType, { plural: false })}
      </p>
      {expanded ? <p className="text-xs leading-5 text-[var(--cf-text-subtle)]">{message}</p> : null}
    </div>
  );
}

export function PipelineRecipePreview({
  recipe,
  expanded,
}: {
  recipe: AppearanceStylePreset;
  expanded: boolean;
}) {
  const isDivider = recipe.kind === 'divider';
  const isIcon = recipe.kind === 'icon';
  const isTextSurface = recipe.kind === 'textFrame'
    || recipe.targets.includes('text')
    || recipe.targets.includes('element');
  const visualStyle = {
    ...appearanceToStyle(recipe.appearance),
    clipPath: shapeClipPath(recipe.updates?.shapeKind),
  };
  const visualClassName = isDivider
    ? expanded ? 'h-5 w-full max-w-sm rounded-full' : 'h-3 w-12 rounded-full'
    : isIcon
      ? expanded ? 'grid h-24 w-24 place-items-center rounded-full' : 'grid h-11 w-11 place-items-center rounded-full'
      : expanded ? 'grid h-28 w-full max-w-60 place-items-center' : 'grid h-11 w-12 place-items-center';
  const glyphColor = recipe.appearance.material?.textColor
    || recipe.appearance.material?.strokeColor
    || recipe.appearance.border?.secondaryColor
    || recipe.appearance.border?.color
    || 'var(--cf-accent-text)';

  return (
    <div
      className={`grid h-full w-full place-items-center ${expanded ? 'gap-4 p-5' : 'p-1'}`}
      role="img"
      aria-label={`${recipe.name} Pipeline recipe preview`}
    >
      <AppearanceSurface className={visualClassName} style={visualStyle}>
        {isIcon ? (
          <Sparkles className={expanded ? 'h-11 w-11' : 'h-5 w-5'} style={{ color: glyphColor }} aria-hidden="true" />
        ) : isTextSurface && !isDivider ? (
          <span className={expanded ? 'font-serif text-3xl font-semibold' : 'font-serif text-sm font-semibold'} style={{ color: glyphColor }} aria-hidden="true">
            Aa
          </span>
        ) : null}
      </AppearanceSurface>
      {expanded ? (
        <div className="text-center">
          <p className="font-serif text-lg text-[var(--cf-accent-text)]">{recipe.name}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.14em] text-[var(--cf-text-subtle)]">
            {getPipelineRecipeKindLabel(recipe.kind)} · {recipe.targets.join(', ')}
          </p>
        </div>
      ) : null}
    </div>
  );
}

const getPipelineRecipeKindLabel = (kind: AppearanceStylePreset['kind']): string => ({
  border: 'Border treatment',
  divider: 'Divider',
  frameKit: 'Frame kit',
  icon: 'Icon style',
  material: 'Material',
  shapeRole: 'Shape role',
  textFrame: 'Text frame',
  theme: 'Theme',
})[kind];

function TemplateComparisonPreview({
  label,
  submission,
  source,
  template,
  id,
  renderTemplateOutput,
  livePreview,
}: {
  label: string;
  submission: PipelineSubmission;
  source: PipelineTemplateSpecimenSource;
  livePreview?: PipelinePublishedTemplatePreview;
  template: TCGCardTemplate;
  id: string;
  renderTemplateOutput?: (specimen: PipelineTemplateSpecimen) => ReactNode;
}) {
  const specimen = buildPipelineTemplateSpecimen(submission, source, livePreview);
  const renderedTemplate = specimen?.card.template ?? template;

  return (
    <div className="mx-auto grid min-w-0 shrink-0 content-start justify-items-center gap-2">
      <p className="text-xs uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">{label}</p>
      <CardPreview
        card={specimen?.card ?? { template: renderedTemplate, data: renderedTemplate.templatePreviewData ?? {}, uniqueId: `pipeline-preview-${id}` }}
        face={specimen?.face}
        targetWidthPx={240}
        isEditorPreview
      />
      {specimen ? (
        <>
          <p className="max-w-[19rem] break-all text-center text-[10px] leading-4 text-[var(--cf-text-subtle)]">
            {source === 'live' ? 'Current live catalog payload' : 'Exact submitted payload'}
            {' · '}submission {specimen.submissionId}
          </p>
          {renderTemplateOutput?.(specimen)}
        </>
      ) : null}
    </div>
  );
}
