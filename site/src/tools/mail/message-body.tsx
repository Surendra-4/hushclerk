import type { MailMessage } from '@odt/mail/model';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../ui';
import { LINK_ADDRESS_ATTRIBUTE, STYLE_ATTRIBUTE } from './body/attributes';
import { FRAME_SANDBOX, assembleBody } from './body/body-document';
import type { BodyDocument } from './body/body-document';
import { parseDeclarationText } from './body/css';
import { LINKS, listenForLinks } from './body/frame-links';
import { openScrollAreas } from './body/link-areas';
import { purifyHtml } from './body/purify';
import type { FollowedLink } from './link-bar';
import { LinkCovers } from './link-covers';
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

  // The frame is made as tall as its document. One that took its height from the frame in turn, as mail
  // with "html, body { height: 100% }" does, would be cut short.
  for (const { style } of [doc.documentElement, doc.body]) {
    style.setProperty('height', 'auto', 'important');
    style.setProperty('min-height', '0', 'important');
    style.setProperty('max-height', 'none', 'important');
  }

  const page = getComputedStyle(frame);
  const defaults =
    `html { color: ${page.color}; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; ` +
    `font-size: ${page.fontSize}; line-height: 1.5; overflow-wrap: break-word } ` +
    `body { margin: 0; padding: ${page.getPropertyValue('--space-4')} } ` +
    // A link has no href here, so it is given the look of one. ":where" lets any rule of the message win.
    `:where(${LINKS}) { color: ${page.getPropertyValue('--accent-ink')}; text-decoration: underline; cursor: pointer } ` +
    // Where the focus is has to be seen whatever the message says.
    `${LINKS}:focus-visible { outline: 2px solid ${page.getPropertyValue('--accent')} !important; ` +
    `outline-offset: 2px !important; border-radius: ${page.getPropertyValue('--r-sm')} } ` +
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

interface HtmlBodyProps {
  message: MailMessage;
  html: string;
  store: MailStore;
  onFollow: (link: FollowedLink) => void;
}

/**
 * An HTML body. Mail is written by strangers, so it is cleaned, rebuilt from what is recognised,
 * and shown in a frame that can run nothing and load nothing but the pictures the message
 * brought with it.
 */
function HtmlBody({ message, html, store, onFollow }: HtmlBodyProps) {
  const [body, setBody] = useState<BodyDocument | 'unsafe' | null>(null);
  // How the links are answered, once the frame's document has its styles: in the text, or through covers over them.
  const [answered, setAnswered] = useState<'in-text' | 'through-covers' | null>(null);
  const [hasLinks, setHasLinks] = useState(false);
  const [width, setWidth] = useState(0);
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

  // The frame is fitted anew for every width of the pane. A message that a rule of its own makes
  // longer under the mouse is not followed: until the mouse leaves, it scrolls in the frame.
  useLayoutEffect(() => {
    const doc = frame.current?.contentDocument;
    if (answered === null || box.current === null || ruler.current === null || scaled.current === null || !doc) return;
    const [outer, inner] = [box.current, scaled.current];
    // Sized before it is observed: its height can bring the pane a scroll bar, which takes from the width.
    fit(outer, inner, doc);
    // Called once at the start, and then for every new width.
    const observer = new ResizeObserver(() => {
      fit(outer, inner, doc);
      setWidth(outer.clientWidth);
    });
    // Not the box itself: `fit` changes its height, which a browser reports as an error when the box is observed.
    observer.observe(ruler.current);
    return () => observer.disconnect();
  }, [answered]);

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

  const follow = (link: HTMLElement, focusBack: () => void): void => {
    const address = link.getAttribute(LINK_ADDRESS_ATTRIBUTE) ?? '';
    if (address.startsWith('#')) showPlace(link.ownerDocument, address);
    else onFollow({ address, focusBack });
  };

  const show = (loaded: HTMLIFrameElement): void => {
    const doc = loaded.contentDocument;
    if (doc === null) return;
    try {
      dress(loaded, body.styleSheets);
    } finally {
      // Shown however the styling went: the markup in the frame is clean with or without it.
      const heard = listenForLinks(doc, (link) => follow(link, () => link.focus({ preventScroll: true })));
      if (!heard) openScrollAreas(doc);
      setHasLinks(doc.querySelector(LINKS) !== null);
      setAnswered(heard ? 'in-text' : 'through-covers');
    }
  };

  return (
    <>
      {body.remoteImages > 0 && (
        <p class="mail-body-note">
          <Icon name="wifi-off" size={16} />
          Images from the internet are not loaded.
        </p>
      )}
      <div ref={box} class="mail-frame-box" data-ready={answered === null ? undefined : ''}>
        <div ref={ruler} />
        <div ref={scaled} class="mail-frame-scaled">
          <iframe
            ref={frame}
            class="mail-frame"
            title="Message body"
            // With nothing in it to focus, the frame would be a stop of the Tab key at which nothing happens.
            tabIndex={hasLinks && answered === 'in-text' ? undefined : -1}
            sandbox={FRAME_SANDBOX}
            referrerpolicy="no-referrer"
            srcdoc={body.srcdoc}
            onLoad={(event) => show(event.currentTarget)}
          />
          {answered === 'through-covers' && frame.current !== null && (
            <LinkCovers frame={frame.current} width={width} onFollow={follow} />
          )}
        </div>
      </div>
    </>
  );
}

export interface MessageBodyProps {
  message: MailMessage;
  store: MailStore;
  /** The visitor clicked a link that leads out of the message. */
  onFollow: (link: FollowedLink) => void;
}

/** The body of a message: its HTML when it has any, otherwise its text with the line breaks it was written with. */
export function MessageBody({ message, store, onFollow }: MessageBodyProps) {
  if (message.html !== null && message.html.trim() !== '') {
    return <HtmlBody key={message.id} message={message} html={message.html} store={store} onFollow={onFollow} />;
  }
  if (message.text !== null && message.text.trim() !== '') return <pre class="mail-text">{message.text}</pre>;
  return <p class="mail-body-note">This message has no text.</p>;
}
