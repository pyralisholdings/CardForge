"use client";

import { useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Search, X, ArrowLeft } from 'lucide-react';
import { Input } from '@/components/ui/input';
import styles from './EnvironmentSearch.module.css';

const compactQuery = '(max-width: 639px)';
const subscribeCompact = (callback: () => void) => {
  const media = window.matchMedia(compactQuery);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
};
const isCompact = () => window.matchMedia(compactQuery).matches;
const isServer = () => false;

export function EnvironmentSearch({ id, label, value, onChange, inputRef, disabled = false }: {
  id?: string; label: string; value: string; onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement>; disabled?: boolean;
}) {
  const localRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const ref = inputRef ?? localRef;
  const [open, setOpen] = useState(false);
  const compact = useSyncExternalStore(subscribeCompact, isCompact, isServer);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };
  return <div className={styles.search} data-environment-search data-open={open} onKeyDown={event => { if (event.key === 'Escape' && compact && open) { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <button ref={triggerRef} type="button" className={styles.openButton} aria-label={label} aria-expanded={open} title={value ? `${label} (filter active)` : label} data-has-value={Boolean(value)} disabled={disabled} onClick={() => { setOpen(true); requestAnimationFrame(() => ref.current?.focus()); }}><Search aria-hidden="true" size={20} /></button>
    <div className={styles.inputWrap}>
      <Search aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--cf-text-subtle)]" />
      <Input id={id} ref={ref} type="search" aria-label={label} placeholder={label} disabled={disabled} tabIndex={compact && !open ? -1 : undefined} aria-hidden={compact && !open ? true : undefined} value={value} onFocus={() => setOpen(true)} onChange={event => onChange(event.target.value)} className="h-11 min-w-0 w-full pl-8 pr-11 [&::-webkit-search-cancel-button]:appearance-none" />
      {value ? <button type="button" aria-label={`Clear ${label.toLowerCase()}`} disabled={disabled} onClick={() => { onChange(''); ref.current?.focus(); }} className={`${styles.clearButton} absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-[var(--cf-text-muted)]`}><X aria-hidden="true" size={16} /></button> : null}
    </div>
    <button type="button" className={styles.closeButton} aria-label="Close search" onClick={close}><ArrowLeft aria-hidden="true" size={20} /></button>
  </div>;
}
