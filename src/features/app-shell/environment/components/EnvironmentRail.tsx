"use client";

import type { FocusEvent, HTMLAttributes, KeyboardEvent } from 'react';
import styles from './EnvironmentFoundation.module.css';

/** Shared horizontal reach and focus behavior for the shell's two control rails. */
export function EnvironmentRail({ slot, className = '', children, ...props }: HTMLAttributes<HTMLElement> & { slot: 'top' | 'bottom' }) {
  const Tag = slot === 'top' ? 'header' : 'div';
  const onFocusCapture = (event: FocusEvent<HTMLElement>) => {
    const rail = event.currentTarget;
    const target = event.target;
    if (!(target instanceof HTMLElement) || target === rail) return;
    const bounds = rail.getBoundingClientRect();
    const focused = target.getBoundingClientRect();
    if (focused.left < bounds.left) rail.scrollBy({ left: focused.left - bounds.left });
    else if (focused.right > bounds.right) rail.scrollBy({ left: focused.right - bounds.right });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.scrollBy({ left: event.key === 'ArrowLeft' ? -120 : 120 });
  };
  return <Tag {...props} className={`${styles.environmentRail} ${className}`} data-environment-rail={slot} tabIndex={0} onFocusCapture={onFocusCapture} onKeyDown={onKeyDown}>{children}</Tag>;
}
