import type { ComponentChildren } from 'preact';
import { Icon } from './icon';
import type { IconName } from './icons';
import { useInLiveArea } from './live-area';

export type NoticeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const toneIcons: Record<NoticeTone, IconName> = {
  neutral: 'info',
  info: 'info',
  success: 'circle-check',
  warning: 'alert',
  danger: 'alert',
};

export interface NoticeProps {
  /** 'neutral' unless given. */
  tone?: NoticeTone;
  title?: string;
  /** Not read out: the same is said somewhere else on the page as it happens. */
  quiet?: boolean;
  /** What happened and what to do next. */
  children?: ComponentChildren;
}

/**
 * A message that stays in the page beside what it is about. One that appears after the page has
 * loaded is read out: at once when it reports a failure, otherwise when the screen reader is free.
 * A failure is an alert, heard wherever it appears, and so stands in no LiveArea: there it would be
 * said twice. Of the others only one in a LiveArea is sure to be heard.
 */
export function Notice({ tone = 'neutral', title, quiet = false, children }: NoticeProps) {
  const inLiveArea = useInLiveArea();
  return (
    <div
      class="notice"
      data-tone={tone === 'neutral' ? undefined : tone}
      role={quiet ? undefined : tone === 'danger' ? 'alert' : inLiveArea ? undefined : 'status'}
    >
      <Icon name={toneIcons[tone]} />
      <div class="notice-body">
        {title !== undefined && <p class="notice-title">{title}</p>}
        {children}
      </div>
    </div>
  );
}
