import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button, focusWithRing, LiveArea } from '../../ui';

/** A link in a message that the visitor has clicked. */
export interface FollowedLink {
  address: string;
  /** Returns the focus to the link. */
  focusBack: () => void;
}

/** How long after the bar has come a click on "Open in a new tab" is not taken for one, in milliseconds. */
const TOO_SOON = 500;

export interface LinkBarProps {
  link: FollowedLink;
  onClose: () => void;
}

/**
 * Where a link in the message leads, shown before anything is opened. Only the visitor opens it.
 *
 * The bar comes at the foot of the message without moving it, so the second click of a double click
 * meets the link again. A link at the foot itself has the bar come over it: for that case "Open in a
 * new tab" waits a moment before it can be pressed.
 */
export function LinkBar({ link, onClose }: LinkBarProps) {
  const { address } = link;
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLSpanElement>(null);
  const since = useRef(0);
  const words = useId();
  const web = /^https?:/i.test(address);

  useLayoutEffect(() => {
    setCopied(null);
    since.current = performance.now();
    // The bar takes the focus and not a control in it, or a key held down would press that control.
    focusWithRing(bar.current);
  }, [link]);

  const unlessTooSoon = (event: Event): void => {
    if (performance.now() - since.current < TOO_SOON) event.preventDefault();
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied('yes');
    } catch {
      // The browser refused the clipboard. The address is selected, for the visitor to copy.
      setCopied('refused');
      if (shown.current !== null) getSelection()?.selectAllChildren(shown.current);
    }
  };

  return (
    <div
      ref={bar}
      class="mail-link"
      role="group"
      tabIndex={-1}
      aria-label="Link in this message"
      aria-describedby={words}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <p id={words} class="mail-link-text">
        This link goes to{' '}
        <span ref={shown} class="mail-link-address">
          {address}
        </span>
      </p>
      <div class="toolbar">
        {web && (
          <Button
            size="sm"
            icon="external"
            href={address}
            target="_blank"
            rel="noopener noreferrer"
            onClick={unlessTooSoon}
            // The middle button of the mouse opens a link too, with an event of its own.
            onAuxClick={unlessTooSoon}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.repeat) event.preventDefault();
            }}
          >
            Open in a new tab
          </Button>
        )}
        <Button size="sm" icon={copied === 'yes' ? 'check' : 'copy'} onClick={() => void copy()}>
          {copied === 'yes' ? 'Copied' : 'Copy address'}
        </Button>
        <LiveArea class="sr-only">{copied === 'yes' && 'The address was copied.'}</LiveArea>
      </div>
      <LiveArea class="mail-link-refused">
        {copied === 'refused' && 'Your browser did not allow that. The address is selected now, so you can copy it yourself.'}
      </LiveArea>
      <Button size="sm" variant="ghost" iconOnly icon="x" aria-label="Close" class="mail-link-close" onClick={onClose} />
    </div>
  );
}
