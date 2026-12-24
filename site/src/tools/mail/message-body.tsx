import type { MailMessage } from '@odt/mail/model';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button, Icon } from '../../ui';
import { FRAME_SANDBOX, STYLE_ATTRIBUTE, assembleBody } from './body/body-document';
import type { BodyDocument } from './body/body-document';
import { parseDeclarationText } from './body/css';
import { linkAreas } from './body/link-areas';
import type { LinkArea } from './body/link-areas';
import { purifyHtml } from './body/purify';
import { LINK_ADDRESS_ATTRIBUTE } from './body/urls';
import type { MailStore } from './store';

/** Picture types a message's own pictures are shown as. Anything else stays an attachment to save. */
const BITMAP_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif']);

/** A body wider than its pane is shown smaller, down to this share of its size; beyond that it scrolls sideways. */
const SMALLEST_SCALE = 0.6;

function bitmapType(contentType: string): string | null {
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (type === 'image/jpg' || type === 'image/pjpeg') return 'image/jpeg';
  return BITMAP_TYPES.has(type) ? type : null;
}

/**
 * Addresses for the pictures a message carries and its HTML shows, by content id. Each is a blob:
 * address of this page, which the frame's policy lets a picture load from. `release` gives them
 * back to the browser.
 */
async function inlineImages(message: MailMessage, store: MailStore): Promise<{ images: Map<string, string>; release: () => void }> {
  const images = new Map<string, string>();
  for (const attachment of message.attachments) {
    const type = bitmapType(attachment.contentType);
    if (!attachment.inline || attachment.contentId === null || type === null) continue;
    try {
      const data = await store.attachment(message.id, attachment.id);
      images.set(attachment.contentId, URL.createObjectURL(new Blob([data], { type })));
    } catch {
      // A picture that cannot be read is shown as missing; the message is still readable.
    }
  }
  return {
    images,
    release: () => {
      for (const url of images.values()) URL.revokeObjectURL(url);
    },
  };
}

/**
 * Gives the frame's document its styles. The document's own policy lets no style in, so every
 * style arrives here, through the CSSOM: a sheet of defaults taken from the page around the
 * frame, the message's cleaned sheets, and each element's cleaned style.
 */
function dress(frame: HTMLIFrameElement, sheets: readonly string[]): void {
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  if (doc === null || view === null) return;

  for (const element of doc.querySelectorAll<HTMLElement>(`[${STYLE_ATTRIBUTE}]`)) {
    for (const { name, value, important } of parseDeclarationText(element.getAttribute(STYLE_ATTRIBUTE) ?? '')) {
      element.style.setProperty(name, value, important ? 'important' : '');
    }
  }

  const page = getComputedStyle(frame);
  const defaults =
    `html { color: ${page.color}; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; ` +
    `font-size: ${page.fontSize}; line-height: 1.5; overflow-wrap: break-word } ` +
    `body { margin: 0; padding: ${page.getPropertyValue('--space-4')} } ` +
    // A link has no href here, so it is given the look of one. ":where" lets any rule of the message win.
    `:where(a[${LINK_ADDRESS_ATTRIBUTE}]) { color: ${page.getPropertyValue('--accent-ink')}; text-decoration: underline } ` +
    `blockquote { margin-inline: 0; padding-inline-start: ${page.getPropertyValue('--space-3')}; ` +
    `border-inline-start: 2px solid ${page.getPropertyValue('--line-strong')} }`;
  try {
    // A sheet belongs to the document whose window made it.
    const FrameSheet = (view as Window & typeof globalThis).CSSStyleSheet;
    doc.adoptedStyleSheets = [defaults, ...sheets].map((css) => {
      const sheet = new FrameSheet();
      sheet.replaceSync(css);
      return sheet;
    });
  } catch {
    // Safari before 16.4 cannot make a style sheet this way. The message is then shown with the
    // styles its elements carry and without its sheets: plainer, and as safe.
  }
}

/** The name of the place in the message that a link such as "#notes" points at. */
function placeName(address: string): string {
  try {
    return decodeURIComponent(address.slice(1));
  } catch {
    // Not a percent-encoding: the name as written is all there is.
    return address.slice(1);
  }
}

/** Brings the place in the message that a link such as "#notes" points at into view. */
function showPlace(doc: Document, address: string): void {
  const name = placeName(address);
  const target = doc.getElementById(name) ?? doc.getElementsByName(name)[0];
  target?.scrollIntoView({ block: 'start' });
}

/**
 * Sizes the frame, by way of the element it fills, to the document inside it, so that the pane
 * around it scrolls and the frame never does. A document wider than the box (mail is often laid
 * out 600 pixels wide) is drawn at its own width and scaled down to fit.
 */
function fit(box: HTMLElement, scaled: HTMLElement, doc: Document): void {
  const root = doc.documentElement;
  const available = box.clientWidth;
  if (available === 0) return;
  scaled.style.transform = '';
  scaled.style.width = `${available}px`;
  // Measured against a frame of no height, or a document that fills its window would never shrink.
  scaled.style.height = '0px';
  const natural = Math.max(root.scrollWidth, available);
  scaled.style.width = `${natural}px`;
  const height = root.scrollHeight;
  const scale = Math.max(SMALLEST_SCALE, available / natural);
  scaled.style.height = `${height}px`;
  scaled.style.transform = scale < 1 ? `scale(${scale})` : '';
  box.style.height = `${Math.ceil(height * Math.min(scale, 1))}px`;
}

interface LinkBarProps {
  address: string;
  onClose: () => void;
}

/** Where a link in the message leads, shown before anything is opened. Only the visitor opens it. */
function LinkBar({ address, onClose }: LinkBarProps) {
  const [copied, setCopied] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const web = /^https?:/i.test(address);

  useEffect(() => {
    setCopied(false);
    bar.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [address]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      // The browser refused the clipboard. The address is on screen and can be selected by hand.
    }
  };

  return (
    <div ref={bar} class="mail-link" role="group" aria-label="Link in this message">
      <p class="mail-link-text">
        This link goes to <span class="mail-link-address">{address}</span>
      </p>
      <div class="toolbar">
        {web && (
          <Button size="sm" icon="external" href={address} target="_blank" rel="noopener noreferrer">
            Open in a new tab
          </Button>
        )}
        <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy address'}
        </Button>
        <Button size="sm" variant="ghost" iconOnly icon="x" aria-label="Close" onClick={onClose} />
      </div>
    </div>
  );
}

interface LinkCoverProps {
  area: LinkArea;
  onFollow: (address: string) => void;
}

/** Lies over one rectangle of a link in the frame and takes its clicks. The first of a link takes the keyboard too. */
function LinkCover({ area, onFollow }: LinkCoverProps) {
  const { address, label, left, top, width, height } = area;
  const style = { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
  const onClick = (): void => onFollow(address);
  if (label === null) return <span class="mail-link-cover" style={style} aria-hidden="true" onClick={onClick} />;
  return <button type="button" class="mail-link-cover" style={style} aria-label={label} onClick={onClick} />;
}

interface HtmlBodyProps {
  message: MailMessage;
  html: string;
  store: MailStore;
}

/**
 * An HTML body. Mail is written by strangers, so it is cleaned, rebuilt from what is recognised,
 * and shown in a frame that can run nothing and load nothing but the pictures the message
 * brought with it.
 */
function HtmlBody({ message, html, store }: HtmlBodyProps) {
  const [body, setBody] = useState<BodyDocument | 'unsafe' | null>(null);
  const [dressed, setDressed] = useState(false);
  const [links, setLinks] = useState<LinkArea[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // As wide as the box, and of no height whatever the message.
  const ruler = useRef<HTMLDivElement>(null);
  // Holds the frame and the covers over its links, so that they are sized and scaled as one.
  const scaled = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let wanted = true;
    let release = (): void => {};
    void inlineImages(message, store)
      .then((inline) => {
        release = inline.release;
        if (!wanted) {
          release();
          return;
        }
        const purified = purifyHtml(html);
        setBody(purified === null ? 'unsafe' : assembleBody({ ...purified, inlineImages: inline.images }));
      })
      .catch(() => {
        // Whatever went wrong while the markup was cleaned, what is not known to be clean is not shown.
        if (wanted) setBody('unsafe');
      });
    return () => {
      wanted = false;
      release();
    };
  }, [message, html, store]);

  // The frame's document changes size with the pane, never by itself: nothing in it can run.
  useLayoutEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!dressed || box.current === null || ruler.current === null || scaled.current === null || !doc) return;
    const [outer, inner] = [box.current, scaled.current];
    // Sized before it is observed: its height can bring the pane a scroll bar, which takes from the width.
    fit(outer, inner, doc);
    // Called once at the start, and then for every new width.
    const observer = new ResizeObserver(() => {
      fit(outer, inner, doc);
      setLinks(linkAreas(doc));
    });
    // Not the box itself: `fit` changes its height, which a browser reports as an error when the box is observed.
    observer.observe(ruler.current);
    return () => observer.disconnect();
  }, [dressed]);

  if (body === null) return <div class="mail-body-wait skeleton" aria-hidden="true" />;
  if (body === 'unsafe') {
    const text = message.text ?? '';
    return (
      <>
        <p class="mail-body-note">
          {text.trim() === ''
            ? 'The layout of this message could not be made safe to show, and it has no plain text to show in its place.'
            : 'The layout of this message could not be made safe to show. This is its plain text.'}
        </p>
        {text.trim() !== '' && <pre class="mail-text">{text}</pre>}
      </>
    );
  }

  const follow = (address: string): void => {
    const doc = frame.current?.contentDocument;
    if (!address.startsWith('#')) setLink(address);
    else if (doc) showPlace(doc, address);
  };

  return (
    <>
      {body.remoteImages > 0 && (
        <p class="mail-body-note">
          <Icon name="wifi-off" size={16} />
          Images from the internet are not loaded.
        </p>
      )}
      {link !== null && <LinkBar address={link} onClose={() => setLink(null)} />}
      <div ref={box} class="mail-frame-box" data-ready={dressed ? '' : undefined}>
        <div ref={ruler} />
        <div ref={scaled} class="mail-frame-scaled">
          <iframe
            ref={frame}
            class="mail-frame"
            title="Message body"
            sandbox={FRAME_SANDBOX}
            referrerpolicy="no-referrer"
            srcdoc={body.srcdoc}
            onLoad={(event) => {
              try {
                dress(event.currentTarget, body.styleSheets);
              } finally {
                // Shown however the styling went: the markup in the frame is clean with or without it.
                setDressed(true);
              }
            }}
          />
          {links.length > 0 && (
            <div role="group" aria-label="Links in this message">
              {links.map((area, index) => (
                <LinkCover key={index} area={area} onFollow={follow} />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export interface MessageBodyProps {
  message: MailMessage;
  store: MailStore;
}

/** The body of a message: its HTML when it has any, otherwise its text with the line breaks it was written with. */
export function MessageBody({ message, store }: MessageBodyProps) {
  if (message.html !== null && message.html.trim() !== '') {
    return <HtmlBody key={message.id} message={message} html={message.html} store={store} />;
  }
  if (message.text !== null && message.text.trim() !== '') return <pre class="mail-text">{message.text}</pre>;
  return <p class="mail-body-note">This message has no text.</p>;
}
