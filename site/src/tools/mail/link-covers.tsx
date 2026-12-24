import type { TargetedPointerEvent } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LINK_ADDRESS_ATTRIBUTE } from './body/attributes';
import { linkAreas, linkAt } from './body/link-areas';
import type { LinkArea } from './body/link-areas';

/** How long the message has to keep its width before the covers are put in place again, in milliseconds. */
const SETTLED = 150;

export interface LinkCoversProps {
  frame: HTMLIFrameElement;
  /** The width the message was last laid out for: with another width its links are elsewhere. */
  width: number;
  /** `focusBack` returns the focus to what answers for the link. */
  onFollow: (link: HTMLElement, focusBack: () => void) => void;
}

/**
 * Covers over the links of a message, for a browser in which the page cannot listen inside the
 * frame. A cover only takes the click: which link was meant is asked of the frame, at the place
 * that was clicked. The first cover of a link takes the keyboard too, and says what the link says.
 */
export function LinkCovers({ frame, width, onFollow }: LinkCoversProps) {
  const [areas, setAreas] = useState<LinkArea[]>([]);
  const group = useRef<HTMLDivElement>(null);
  const delay = useRef(0);
  // For a bar that is closed after the links have been measured again.
  const latest = useRef(areas);
  latest.current = areas;

  useEffect(() => {
    const doc = frame.contentDocument;
    if (doc === null) return;
    const timer = setTimeout(() => setAreas(linkAreas(doc)), delay.current);
    delay.current = SETTLED;
    return () => clearTimeout(timer);
  }, [frame, width]);

  // A message can have a thousand links: they are drawn again when they have moved, and only then.
  const covers = useMemo(
    () =>
      areas.map((area) => {
        const { key, address, label, left, top, width, height, layer } = area;
        const cover = {
          class: 'mail-link-cover',
          title: address,
          style: { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, zIndex: layer },
          // The tooltip names what a click would follow, which can be another link that hides a part of this one.
          onPointerMove: (event: TargetedPointerEvent<HTMLElement>): void => {
            const link = linkAt(frame, event.clientX, event.clientY);
            event.currentTarget.title = link?.getAttribute(LINK_ADDRESS_ATTRIBUTE) ?? '';
          },
          onPointerLeave: (event: TargetedPointerEvent<HTMLElement>): void => {
            event.currentTarget.title = address;
          },
          onClick: (event: MouseEvent): void => {
            // A key has no place on the screen, and counts no clicks.
            const link = event.detail === 0 ? area.link : linkAt(frame, event.clientX, event.clientY);
            if (link === null) return;
            onFollow(link, () => {
              const first = latest.current.findIndex((other) => other.link === link);
              (group.current?.children[first] as HTMLElement | undefined)?.focus({ preventScroll: true });
            });
          },
        };
        return label === null ? (
          <span key={key} {...cover} aria-hidden="true" />
        ) : (
          <button key={key} {...cover} type="button" role="link" tabIndex={0} aria-label={label} />
        );
      }),
    [areas],
  );

  if (areas.length === 0) return null;
  return (
    <div ref={group} role="group" aria-label="Links in this message">
      {covers}
    </div>
  );
}
