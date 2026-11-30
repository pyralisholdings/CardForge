"use client";

import {
  ArrowLeft,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  Home,
  Info,
  Layers,
  MoreHorizontal,
  Pencil,
  Printer,
  Save,
  Trash2,
  WandSparkles,
  X,
} from 'lucide-react';

import { useEffect, useRef } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { CardFace } from '@/domain/cards';
import { isActionAvailable, type ActionDescriptor } from '@/features/app-shell/client/environment';
import { useArtifactFace } from '@/features/card-rendering/client';
import { LinkedFolderSave } from '@/features/project/client/locations';
import type { DeskCamera } from '../hooks/useDeskCamera';
import styles from './Desk.module.css';

interface DeskContextRailProps {
  depth: 'desk' | 'work' | 'set' | 'artifact' | 'tool';
  workId?: string;
  workActions?: readonly ActionDescriptor[];
  onWorkAction?: (action: ActionDescriptor) => void;
  setName?: string;
  artifactName?: string;
  artifactId?: string;
  toolName?: string;
  toolDirty?: boolean;
  localSet: boolean;
  linkedFolderSetId?: string;
  onFolderSaved?: () => void;
  workingLocationStatus?: {
    phase: string;
    message: string;
    needsAttention: boolean;
    onSave?: () => void;
    canSave?: boolean;
    onRepair?: () => void;
    onReconcile?: () => void;
  } | null;
  renaming: boolean;
  renameDraft: string;
  selectedDeskCount: number;
  selectedArtifactCount: number;
  /** Kept for compatibility with older callers; open-project count now lives in the bottom status rail. */
  openWorkCount: number;
  /** Kept for caller compatibility; Desk camera controls live in the overview action rail. */
  camera: DeskCamera;
  onBack: () => void;
  onReturnToDesk: () => void;
  onCloseTool: () => void;
  onOpenSelectedSet: () => void;
  onClearDeskSelection: () => void;
  onNudgeDeskSelection: (delta: { x: number; y: number }) => void;
  onRenameDraftChange: (value: string) => void;
  onCommitRename: () => void;
  onToggleRenaming: () => void;
  onOpenWork: () => void;
  onOpenDesign: (face?: CardFace) => void;
  onOpenGenerate: () => void;
  onOpenLocation: () => void;
  onDownloadSet: () => void;
  onDuplicateWork: () => void;
  onOpenOutput: () => void;
  onInspect: () => void;
  onDeleteWork: () => void;
  onEditArtifact: () => void;
  /** Compatibility callback while Artifact-origin design is migrated to Save-time forking. */
  onDesignArtifactCopy: (face: CardFace) => void;
  onReviseSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
}

const compactMenuItemClassName = 'min-h-12';

export function DeskContextRail(props: DeskContextRailProps) {
  const [artifactFace] = useArtifactFace(props.artifactId ?? '');
  const focused = props.depth !== 'desk';
  const artifactFocused = props.depth === 'artifact';
  const toolFocused = props.depth === 'tool';
  const backLabel = artifactFocused ? 'Back to Set' : 'Back to Desk';
  const renameInputRef = useRef<HTMLInputElement>(null);
  const setActionsRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!props.renaming || !props.localSet || props.depth !== 'set') return;
    const frame = requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [props.depth, props.localSet, props.renaming]);
  const cancelRename = () => {
    props.onRenameDraftChange(props.setName ?? '');
    props.onToggleRenaming();
    requestAnimationFrame(() => setActionsRef.current?.focus());
  };
  const selectMenuAction = (action: () => void) => () => {
    window.setTimeout(action, 0);
  };
  const workingLocationStatus = props.workingLocationStatus;

  if (props.depth === 'desk') return null;

  return (
    <div className={styles.contextRail} data-depth={props.depth} data-desk-context-rail>
      <nav className={styles.contextPath} aria-label="Creative context">
        {focused && !toolFocused ? <Button type="button" size="sm" variant="outline" className={styles.contextReturn} title={backLabel} onClick={artifactFocused ? props.onBack : props.onReturnToDesk}>
          <ArrowLeft aria-hidden="true" /><span>{backLabel}</span>
        </Button> : null}
        {artifactFocused ? <Button type="button" size="sm" variant="ghost" className={styles.contextReturn} onClick={props.onReturnToDesk} aria-label="Return to Desk" title="Return to Desk">
          <Home aria-hidden="true" /><span>Desk</span>
        </Button> : null}
        <div className={styles.contextIdentity}>
          <div className={styles.contextBreadcrumbs}>
            {props.setName ? <><ChevronRight aria-hidden="true" /><strong title={props.setName}>{props.setName}</strong></> : null}
            {props.artifactName ? <><ChevronRight aria-hidden="true" /><strong title={props.artifactName}>{props.artifactName}</strong></> : null}
            {props.toolName ? <><ChevronRight aria-hidden="true" /><strong title={props.toolName}>{props.toolName}</strong></> : null}
          </div>
          {props.toolDirty ? <span className={styles.contextDirty}>Unsaved changes</span> : null}
          {workingLocationStatus ? <span
            data-drive-working-state={workingLocationStatus.phase}
            role={workingLocationStatus.needsAttention ? 'status' : undefined}
            aria-live={workingLocationStatus.needsAttention ? 'polite' : undefined}
            className={`flex min-w-0 items-center gap-1 text-[0.66rem] ${workingLocationStatus.needsAttention ? 'text-[var(--cf-warning)]' : 'text-[var(--cf-text-muted)]'}`}
          >
            <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="max-w-[22rem] truncate" title={workingLocationStatus.message}>{workingLocationStatus.message}</span>
            {workingLocationStatus.onRepair ? <Button type="button" size="sm" variant="ghost" className="h-7 min-h-7 px-2 text-[0.66rem]" onClick={workingLocationStatus.onRepair}>Repair link</Button> : null}
            {workingLocationStatus.onReconcile ? <Button type="button" size="sm" variant="ghost" className="h-7 min-h-7 px-2 text-[0.66rem]" onClick={workingLocationStatus.onReconcile}>Check Drive</Button> : null}
          </span> : null}
        </div>
      </nav>

      <div className={styles.contextActions}>
        {props.depth === 'work' && props.workActions ? <DropdownMenu><DropdownMenuTrigger asChild><Button id={`set-info-${props.workId}`} type="button" size="icon" variant="ghost" aria-label={`Actions for ${props.setName ?? 'this work'}`}><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
          {props.workActions.filter(action => action.availability.kind !== 'hidden').map(action => <DropdownMenuItem key={action.id} className={compactMenuItemClassName} disabled={!isActionAvailable(action)} title={action.availability.kind === 'disabled' ? action.availability.reason : undefined} onSelect={selectMenuAction(() => { if (isActionAvailable(action)) { document.getElementById(`set-info-${props.workId}`)?.focus({ preventScroll: true }); props.onWorkAction?.(action); } })}>{action.label}</DropdownMenuItem>)}
        </DropdownMenuContent></DropdownMenu> : null}
        {props.depth === 'set' ? <>
          {props.renaming && props.localSet ? <form className={styles.contextRename}
            onSubmit={(event) => { event.preventDefault(); props.onCommitRename(); requestAnimationFrame(() => setActionsRef.current?.focus()); }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              cancelRename();
            }}
          >
            <Input id="set-name" ref={renameInputRef} value={props.renameDraft} onChange={(event) => props.onRenameDraftChange(event.target.value)} aria-label="Set name" />
            <Button type="submit" size="sm">Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={cancelRename} aria-label="Cancel rename">Cancel</Button>
          </form> : <>
          {!props.localSet ? <Button type="button" size="sm" title="Open work" onClick={props.onOpenWork}><Pencil className="h-4 w-4" aria-hidden="true" /><span>Open work</span></Button> : null}
          {props.localSet ? <Button type="button" size="sm" variant="outline" title="Design Template" onClick={() => props.onOpenDesign()}><Layers className="h-4 w-4" aria-hidden="true" /><span className="max-[899px]:sr-only">Design</span></Button> : null}
          {props.localSet ? <Button type="button" size="sm" variant="outline" className="max-[899px]:hidden" title="Generate" onClick={props.onOpenGenerate}><WandSparkles className="h-4 w-4" aria-hidden="true" /><span>Generate</span></Button> : null}
          {props.localSet ? <Button type="button" size="sm" variant="outline" className="max-[899px]:hidden" title="Output" onClick={props.onOpenOutput}><Printer className="h-4 w-4" aria-hidden="true" /><span>Output</span></Button> : null}
          {workingLocationStatus?.onSave ? <Button type="button" size="sm" variant="outline" className="max-[899px]:hidden" aria-label="Save to Google Drive" title="Save to Google Drive" disabled={!workingLocationStatus.canSave} onClick={workingLocationStatus.onSave}><Save aria-hidden="true" /><span>Save to Drive</span></Button> : null}
          {props.linkedFolderSetId ? <LinkedFolderSave key={props.linkedFolderSetId} setId={props.linkedFolderSetId} compact onChanged={props.onFolderSaved} /> : null}
          <Button type="button" size="sm" variant="ghost" className={styles.desktopSaveAction} title="Save & move" onClick={props.onOpenLocation}><Save className="h-4 w-4" aria-hidden="true" /><span>Save &amp; move</span></Button>
          <DropdownMenu><DropdownMenuTrigger asChild><Button ref={setActionsRef} type="button" size="icon" variant="ghost" aria-label="More Set actions" title="More Set actions"><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
            {workingLocationStatus?.onSave ? <DropdownMenuItem className={`${compactMenuItemClassName} min-[900px]:hidden`} disabled={!workingLocationStatus.canSave} onSelect={selectMenuAction(workingLocationStatus.onSave)}><Save aria-hidden="true" />Save to Google Drive</DropdownMenuItem> : null}
            {props.localSet ? <DropdownMenuItem className={`${compactMenuItemClassName} min-[900px]:hidden`} onSelect={selectMenuAction(props.onOpenGenerate)}><WandSparkles aria-hidden="true" />Generate</DropdownMenuItem> : null}
            {props.localSet ? <DropdownMenuItem className={`${compactMenuItemClassName} min-[900px]:hidden`} onSelect={selectMenuAction(props.onOpenOutput)}><Printer aria-hidden="true" />Output</DropdownMenuItem> : null}
            <DropdownMenuItem className={`${compactMenuItemClassName} min-[900px]:hidden`} onSelect={selectMenuAction(props.onOpenLocation)}><Save aria-hidden="true" />Save &amp; move</DropdownMenuItem>
            {props.localSet ? <DropdownMenuItem className={compactMenuItemClassName} onSelect={selectMenuAction(props.onDownloadSet)}><Download aria-hidden="true" />Download Set</DropdownMenuItem> : null}
            {props.localSet ? <DropdownMenuItem className={compactMenuItemClassName} onSelect={selectMenuAction(props.onToggleRenaming)}><Pencil aria-hidden="true" />Rename</DropdownMenuItem> : null}
            {props.localSet ? <DropdownMenuItem className={compactMenuItemClassName} onSelect={selectMenuAction(props.onDuplicateWork)}><Copy aria-hidden="true" />Duplicate</DropdownMenuItem> : null}
            <DropdownMenuItem className={compactMenuItemClassName} onSelect={selectMenuAction(props.onInspect)}><Info aria-hidden="true" />Details</DropdownMenuItem>
            {props.localSet ? <><DropdownMenuSeparator /><DropdownMenuItem className={`${compactMenuItemClassName} text-destructive focus:text-destructive`} onSelect={selectMenuAction(props.onDeleteWork)}><Trash2 aria-hidden="true" />Trash</DropdownMenuItem></> : null}
          </DropdownMenuContent></DropdownMenu>
          </>}
        </> : null}

        {props.depth === 'artifact' ? <>
          {props.selectedArtifactCount > 1 ? <span className={styles.contextStatus}>{props.selectedArtifactCount} selected</span> : null}
          <Button type="button" size="sm" title={props.selectedArtifactCount > 1 ? 'Edit selected Artifact content' : 'Edit card content'} onClick={props.selectedArtifactCount > 1 ? props.onReviseSelected : props.onEditArtifact}><Pencil className="h-4 w-4" aria-hidden="true" /><span>{props.selectedArtifactCount > 1 ? 'Edit selected' : 'Edit'}</span></Button>
          <Button type="button" size="sm" variant="outline" className="max-[899px]:hidden" title="Design Template" onClick={() => props.onOpenDesign(artifactFace)}><Layers className="h-4 w-4" aria-hidden="true" /><span>Design</span></Button>
          <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" aria-label="More Artifact actions" title="More Artifact actions"><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
            <DropdownMenuItem className={`${compactMenuItemClassName} min-[900px]:hidden`} onSelect={selectMenuAction(() => props.onOpenDesign(artifactFace))}><Layers aria-hidden="true" />Design Template</DropdownMenuItem>
            <DropdownMenuItem className={compactMenuItemClassName} onSelect={props.onDuplicateSelected}><Copy aria-hidden="true" />Duplicate{props.selectedArtifactCount > 1 ? ' selected' : ''}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className={`${compactMenuItemClassName} text-destructive focus:text-destructive`} onSelect={selectMenuAction(props.onDeleteSelected)}><Trash2 aria-hidden="true" />Remove{props.selectedArtifactCount > 1 ? ' selected' : ''} from Set</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>
        </> : null}

        {props.depth === 'tool' ? <Button type="button" size="sm" variant="outline" data-tool-close title={props.toolDirty ? 'Review & close' : 'Done'} onClick={props.onCloseTool}><X className="h-4 w-4" aria-hidden="true" /><span>{props.toolDirty ? 'Review & close' : 'Done'}</span></Button> : null}
      </div>
    </div>
  );
}
