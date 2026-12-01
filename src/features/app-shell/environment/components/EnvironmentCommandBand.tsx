'use client';

import Image from 'next/image';
import Link from 'next/link';
import { UNSAFE_PortalProvider } from '@clerk/shared/react';
import { useCallback, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { CircleUserRound } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

import { isActionAvailable, type ActionDescriptor, type ZoneId } from '../model';
import styles from './EnvironmentFoundation.module.css';
import { EnvironmentRail } from './EnvironmentRail';

interface EnvironmentCommandBandProps {
  zone: { id: ZoneId; label: string };
  brand?: { src: string; alt: string };
  primaryAction: ActionDescriptor | null;
  primaryDisabledReason?: string;
  search?: ReactNode;
  accountControl?: ReactNode;
  accountControlLabel?: string;
  context?: ReactNode;
  onAction: (action: ActionDescriptor) => void;
}

export function EnvironmentCommandBand({ zone, brand, primaryAction, primaryDisabledReason, search, accountControl, accountControlLabel = 'Account', context, onAction }: EnvironmentCommandBandProps) {
  const compactAccountPanelRef = useRef<HTMLDivElement>(null);
  const getCompactAccountContainer = useCallback(() => compactAccountPanelRef.current, []);
  const compact = useSyncExternalStore(
    (callback) => { const media = window.matchMedia('(max-width: 767px)'); media.addEventListener('change', callback); return () => media.removeEventListener('change', callback); },
    () => window.matchMedia('(max-width: 767px)').matches,
    () => false,
  );
  const disabledReason = primaryAction?.availability.kind === 'disabled'
    ? primaryAction.availability.reason
    : primaryDisabledReason;
  const primaryControl = primaryAction ? (
    <button type="button" className={styles.primaryButton} data-environment-action={primaryAction.id} disabled={!isActionAvailable(primaryAction) || Boolean(disabledReason)} title={disabledReason ?? primaryAction.label} onClick={() => { if (isActionAvailable(primaryAction) && !disabledReason) onAction(primaryAction); }}>
      <span>{primaryAction.label}</span>
    </button>
  ) : null;
  return (
    <EnvironmentRail slot="top" aria-label="Top controls" className={styles.commandBand} data-context={Boolean(context)} data-has-search={Boolean(search)} data-has-account-control={Boolean(accountControl)}>
      {context ? <div className={styles.contextBand}>{context}</div> : <div className={styles.commandIdentity}>
        {brand ? <Link href="/" prefetch={false} className={styles.mobileBrand} aria-label="Open the CardForge public site" title="CardForge public site"><Image src={brand.src} alt="" width={26} height={26} priority /></Link> : null}
        <strong>{zone.label}</strong>
        {compact ? primaryControl : null}
      </div>}
      <div className="min-w-0">{search}</div>
      <div className={styles.commandActions}>
        {!compact || context ? primaryControl : null}
        {accountControl && compact ? <Popover>
          <PopoverTrigger asChild><button type="button" className={styles.compactAccountTrigger} aria-label={accountControlLabel} title={accountControlLabel}><CircleUserRound aria-hidden="true" /></button></PopoverTrigger>
          <PopoverContent ref={compactAccountPanelRef} align="end" className="flex w-auto min-w-44 flex-wrap items-center gap-2">
            {/* Clerk's floating account panel must remain inside the owning Radix layer. */}
            <UNSAFE_PortalProvider getContainer={getCompactAccountContainer}>{accountControl}</UNSAFE_PortalProvider>
          </PopoverContent>
        </Popover> : accountControl}
      </div>
    </EnvironmentRail>
  );
}
