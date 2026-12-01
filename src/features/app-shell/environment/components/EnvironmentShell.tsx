"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';

import { isActionApplicable, type ActionDescriptor, type EnvironmentPresentation, type EnvironmentViewer, type ZoneDefinition, type ZoneId, type ZoneViewportPolicy } from '../model';
import type { EnvironmentDetailRecord } from '../presentation';
import { EnvironmentCommandBand } from './EnvironmentCommandBand';
import { EnvironmentRail } from './EnvironmentRail';
import { EnvironmentDesktopInspector, EnvironmentMobileSheet } from './EnvironmentDetail';
import { EnvironmentNavigation } from './EnvironmentNavigation';
import { EnvironmentQuickActions } from './EnvironmentQuickActions';
import { QuickActionsContext, type QuickActionsContribution } from './quickActionsContext';
import { hasBlockingKeyboardLayer, isEditableKeyboardTarget } from '../keyboard';
import styles from './EnvironmentFoundation.module.css';

interface EnvironmentShellProps {
  zones: readonly ZoneDefinition[];
  activeZone: ZoneId;
  viewportPolicy: ZoneViewportPolicy;
  ariaLabel: string;
  brand: { src: string; alt: string };
  viewer: EnvironmentViewer;
  detail: EnvironmentDetailRecord | null;
  actionContext?: Pick<EnvironmentDetailRecord, 'kind' | 'actionSources'> | null;
  detailVisual?: ReactNode;
  detailContent?: ReactNode;
  actions: readonly ActionDescriptor[];
  focusReturnId?: string;
  primaryDisabledReason?: string;
  primaryAction?: ActionDescriptor;
  showPrimaryAction?: boolean;
  search?: ReactNode;
  accountControl?: ReactNode;
  accountControlLabel?: string;
  contextBand?: ReactNode;
  presentation: EnvironmentPresentation;
  statusContent: ReactNode;
  quickActionsContent?: ReactNode;
  footerContent: ReactNode;
  surfaceRef?: MutableRefObject<HTMLElement | null>;
  primaryScroll?: 'page' | 'contained';
  children?: ReactNode;
  onCommand: () => void;
  onAction: (action: ActionDescriptor) => void;
  onCloseDetail: () => void;
  onActiveZoneNavigate?: () => void;
  onNavigateAway?: (href: string) => void;
}

export function EnvironmentShell({ ariaLabel, brand, viewer, zones, activeZone, viewportPolicy, detail, actionContext = null, detailVisual, detailContent, actions, focusReturnId, primaryDisabledReason, primaryAction: requestedPrimaryAction, showPrimaryAction = true, search, accountControl, accountControlLabel, contextBand, presentation, statusContent, quickActionsContent, footerContent, surfaceRef, primaryScroll = 'page', children, onCommand, onAction, onCloseDetail, onActiveZoneNavigate, onNavigateAway }: EnvironmentShellProps) {
  const [mobileDetail, setMobileDetail] = useState(false);
  const [contribution, setContribution] = useState<{ ref: MutableRefObject<QuickActionsContribution> } | null>(null);
  const registerQuickActions = useCallback((ref: MutableRefObject<QuickActionsContribution>) => {
    setContribution({ ref });
    return () => setContribution((current) => current?.ref === ref ? null : current);
  }, []);
  const ownedSurfaceRef = useRef<HTMLElement | null>(null);
  const resolvedSurfaceRef = surfaceRef ?? ownedSurfaceRef;
  const containedMobileNavigation = viewportPolicy === 'desk';
  const activeDefinition = zones.find((zone) => zone.id === activeZone) ?? zones[0];
  const applicableContext = detail ?? actionContext;
  const visibleActions = actions.filter((action) => isActionApplicable(action, {
    objectKind: applicableContext?.kind ?? null,
    sources: applicableContext?.actionSources ?? [],
    viewer,
  }));

  useEffect(() => {
    if (primaryScroll !== 'contained') return;
    resolvedSurfaceRef.current?.scrollTo({ left: 0, top: 0, behavior: 'auto' });
  }, [primaryScroll, resolvedSurfaceRef]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setMobileDetail(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || presentation.focusDepth === 'tool' || isEditableKeyboardTarget(event.target) || hasBlockingKeyboardLayer()) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === 'k') {
        event.preventDefault();
        onCommand();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCommand, presentation.focusDepth]);
  if (!activeDefinition) return null;
  const primaryAction = showPrimaryAction
    ? requestedPrimaryAction
      ? isActionApplicable(requestedPrimaryAction, { objectKind: applicableContext?.kind ?? null, sources: applicableContext?.actionSources ?? [], viewer }) ? requestedPrimaryAction : null
      : visibleActions.find((action) => action.hierarchy === 'primary' && action.availability.kind !== 'hidden') ?? null
    : null;
  return (
    <QuickActionsContext.Provider value={registerQuickActions}><section className={styles.lab} data-primary-scroll={primaryScroll} aria-label={ariaLabel}>
      <div
        className={`${styles.shell} ${containedMobileNavigation ? 'max-md:!pb-[calc(4.25rem+env(safe-area-inset-bottom))]' : ''}`}
        data-detail-open={Boolean(detail)}
        data-viewport={viewportPolicy}
        data-focus-depth={presentation.focusDepth}
        data-presentation-mode={presentation.mode}
        data-has-persistent-status
      >
        <EnvironmentNavigation zones={zones} activeZone={activeZone} brand={brand} onActiveZoneNavigate={onActiveZoneNavigate} onNavigateAway={onNavigateAway} mobilePersistent />
        <div className={styles.commandStack}>
          <EnvironmentCommandBand zone={activeDefinition} brand={brand} primaryAction={primaryAction} primaryDisabledReason={primaryDisabledReason} search={search} accountControl={accountControl} accountControlLabel={accountControlLabel} context={contextBand} onAction={onAction} />
        </div>
        <main ref={resolvedSurfaceRef} className={styles.primarySurface} data-scene-viewport data-scroll={primaryScroll}>{children}</main>
        {detail && !mobileDetail ? <EnvironmentDesktopInspector record={detail} visual={detailVisual} content={detailContent} actions={visibleActions} onClose={onCloseDetail} onAction={onAction} /> : null}
        <footer className={`${styles.statusBar} max-md:!flex max-md:!min-h-10 max-md:!gap-2 max-md:!overflow-hidden max-md:!px-2 max-md:!py-1`} aria-label="Environment status">
          <EnvironmentRail slot="bottom" aria-label="Bottom controls" data-environment-status-items className={`${styles.statusItems} max-md:!gap-2 max-md:flex-1 max-md:whitespace-nowrap`}>
            <EnvironmentQuickActions contribution={presentation.focusDepth === 'tool' ? contribution?.ref.current ?? null : quickActionsContent ? null : {
              title: `${activeDefinition.label} actions`,
              actions: [...(search ? [{ id: 'search', label: 'Search', description: 'Search this surface (Ctrl/Cmd+K)', onSelect: onCommand }] : []), ...visibleActions.filter((action) => action.availability.kind === 'available').map((action) => ({ id: action.id, label: action.label, onSelect: () => onAction(action) }))],
              shortcuts: search ? ['Ctrl/Cmd+K · Search'] : [],
            }} fallback={presentation.focusDepth === 'tool' ? undefined : quickActionsContent} title={presentation.focusDepth === 'tool' ? 'Tool actions' : 'Spatial quick actions'} />
            {statusContent}
          </EnvironmentRail>
          <div className={`${styles.selectionDock} max-md:hidden`}>{footerContent}</div>
        </footer>
      </div>
      {detail && mobileDetail ? <EnvironmentMobileSheet open focusReturnId={focusReturnId} record={detail} visual={detailVisual} content={detailContent} actions={visibleActions} onClose={onCloseDetail} onAction={onAction} /> : null}
    </section></QuickActionsContext.Provider>
  );
}
