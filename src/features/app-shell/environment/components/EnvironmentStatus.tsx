import { AlertTriangle, CircleCheck, Clock3, ShieldCheck, type LucideIcon } from 'lucide-react';

import type { EnvironmentStatusTone } from '../presentation';
import styles from './EnvironmentFoundation.module.css';

export function EnvironmentStatus({
  label,
  tone = 'neutral',
  icon: Icon,
  onClick,
  title,
  compactLabel,
}: {
  label: string;
  tone?: EnvironmentStatusTone;
  icon?: LucideIcon;
  onClick?: () => void;
  title?: string;
  compactLabel?: string;
}) {
  const fallbackIcon = tone === 'success'
    ? <CircleCheck size={14} aria-hidden="true" />
    : tone === 'warning'
      ? <Clock3 size={14} aria-hidden="true" />
      : tone === 'danger'
        ? <AlertTriangle size={14} aria-hidden="true" />
        : <ShieldCheck size={14} aria-hidden="true" />;
  const compactAlreadySpoken = Boolean(compactLabel && label.toLocaleLowerCase().includes(compactLabel.toLocaleLowerCase()));
  const content = <>{Icon ? <Icon size={14} aria-hidden="true" /> : fallbackIcon}<span className={compactLabel ? 'max-md:sr-only' : undefined}>{label}</span>{compactLabel ? <span className="hidden max-md:inline" aria-hidden={compactAlreadySpoken || undefined}>{compactLabel}</span> : null}</>;
  return onClick
    ? <button type="button" className={`${styles.status} max-md:min-h-11 max-md:px-2 border-0 bg-transparent p-0 font-inherit cursor-pointer hover:text-[var(--cf-accent-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--cf-accent-strong)]`} data-tone={tone} onClick={onClick} title={title ?? label}>{content}</button>
    : <span className={styles.status} data-tone={tone}>{content}</span>;
}
