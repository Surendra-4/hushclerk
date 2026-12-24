import type { ComponentChildren } from 'preact';

export interface BadgeProps {
  /** 'neutral', the grey badge, unless given. */
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  children: ComponentChildren;
}

/** A short status or a count beside the thing it describes. */
export function Badge({ tone = 'neutral', children }: BadgeProps) {
  return (
    <span class="badge" data-tone={tone === 'neutral' ? undefined : tone}>
      {children}
    </span>
  );
}
