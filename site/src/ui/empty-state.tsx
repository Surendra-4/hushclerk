import type { ComponentChildren } from 'preact';
import { Icon } from './icon';
import type { IconName } from './icons';

export interface EmptyStateProps {
  icon?: IconName;
  title: string;
  /** Why there is nothing here, and what would put something here. */
  text?: string;
  /** A button for the next step, where there is one. */
  children?: ComponentChildren;
}

/** What an area shows while it has nothing to show. */
export function EmptyState({ icon, title, text, children }: EmptyStateProps) {
  return (
    <div class="empty">
      {icon !== undefined && <Icon name={icon} size={32} />}
      <h3>{title}</h3>
      {text !== undefined && <p>{text}</p>}
      {children}
    </div>
  );
}
