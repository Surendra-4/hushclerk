import { formatBytes } from '@odt/app-kit';
import type { AttachmentInfo, MailAddress, MailMessage } from '@odt/mail/model';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button, counted, EmptyState, focusNext, LiveArea, Notice } from '../../ui';
import { LinkBar } from './link-bar';
import type { FollowedLink } from './link-bar';
import { MessageBody } from './message-body';
import type { MailStore, Reading } from './store';
import { addressText, fullDate } from './words';

/** Recipients shown before the rest are folded away. A message to a mailing list can name hundreds. */
const RECIPIENTS_SHOWN = 6;

interface AddressesProps {
  label: string;
  addresses: readonly MailAddress[];
}

/** One line of the header: who a message is from, or to. A long list starts folded. */
function Addresses({ label, addresses }: AddressesProps) {
  const [unfolded, setUnfolded] = useState(false);
  const list = useRef<HTMLElement>(null);
  if (addresses.length === 0) return null;
  const shown = unfolded ? addresses : addresses.slice(0, RECIPIENTS_SHOWN);
  const hidden = addresses.length - shown.length;
  return (
    <>
      <dt>{label}</dt>
      <dd ref={list} tabIndex={-1}>
        {shown.map(addressText).join(', ')}
        {hidden > 0 && (
          <>
            {' '}
            <button
              type="button"
              class="mail-more"
              onClick={() => {
                setUnfolded(true);
                focusNext(() => list.current);
              }}
            >
              and {counted(hidden, 'more', 'more')}
            </button>
          </>
        )}
      </dd>
    </>
  );
}

interface AttachmentsProps {
  store: MailStore;
  message: MailMessage;
}

/** The files a message carries, as a row of named items. A click saves one. */
function Attachments({ store, message }: AttachmentsProps) {
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState<AttachmentInfo | null>(null);
  if (message.attachments.length === 0) return null;

  const save = async (attachment: AttachmentInfo): Promise<void> => {
    setSaving(attachment.id);
    setFailed(null);
    try {
      await store.saveAttachment(message, attachment);
    } catch {
      setFailed(attachment);
    }
    setSaving(null);
  };

  return (
    <div class="mail-attachments">
      <ul aria-label={counted(message.attachments.length, 'attachment', 'attachments')}>
        {message.attachments.map((attachment) => (
          <li key={attachment.id}>
            <Button
              size="sm"
              icon="paperclip"
              class="mail-attachment"
              busy={saving === attachment.id}
              title={`Save ${attachment.fileName || 'this attachment'}`}
              onClick={() => void save(attachment)}
            >
              <span class="mail-attachment-name">{attachment.fileName || 'Unnamed attachment'}</span>
              {attachment.size !== null && <span class="mail-attachment-size">{formatBytes(attachment.size)}</span>}
            </Button>
          </li>
        ))}
      </ul>
      {failed !== null && (
        <p class="field-error" role="alert">
          {failed.fileName || 'The attachment'} could not be read from the file, so it was not saved.
        </p>
      )}
    </div>
  );
}

interface ShownProps {
  store: MailStore;
  message: MailMessage;
  onFollow: (link: FollowedLink) => void;
}

function Shown({ store, message, onFollow }: ShownProps) {
  return (
    <article class="mail-article">
      <header class="mail-head">
        {/* Where the message takes the place of the list, the focus comes here from it. */}
        <h3 class="mail-subject" tabIndex={-1}>
          {message.subject || '(no subject)'}
        </h3>
        <dl class="mail-fields">
          <Addresses label="From" addresses={message.from === null ? [] : [message.from]} />
          <Addresses label="To" addresses={message.to} />
          <Addresses label="Cc" addresses={message.cc} />
          <Addresses label="Bcc" addresses={message.bcc} />
          {message.date !== null && (
            <>
              <dt>Date</dt>
              <dd>{fullDate(message.date)}</dd>
            </>
          )}
        </dl>
        <Attachments store={store} message={message} />
      </header>
      <MessageBody message={message} store={store} onFollow={onFollow} />
    </article>
  );
}

export interface MessagePaneProps {
  store: MailStore;
  reading: Reading;
  /** The visitor asked for the list back, on a screen that shows the list and the message one at a time. */
  onBack: () => void;
}

/** The link bar, while it is open. */
interface OpenBar {
  link: FollowedLink;
  /** Whether the pane showed the whole message before the bar took room from it. */
  wasWhole: boolean;
}

/**
 * The reading pane: the open message with its subject as the heading, who it is from and to, its
 * attachments, and its body. A message that cannot be read says so here, in place of an empty one.
 */
export function MessagePane({ store, reading, onBack }: MessagePaneProps) {
  const pane = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<OpenBar | null>(null);
  const id = reading.kind === 'none' ? null : reading.kind === 'shown' ? reading.message.id : reading.summary.id;

  // Each message starts at its top and without a link, whatever was scrolled to or clicked in the one before.
  useLayoutEffect(() => {
    pane.current?.scrollTo({ top: 0 });
    setBar(null);
  }, [id]);

  const follow = (link: FollowedLink): void => {
    const isWhole = pane.current !== null && pane.current.scrollHeight <= pane.current.clientHeight;
    setBar((open) => ({ link, wasWhole: open?.wasWhole ?? isWhole }));
  };

  return (
    <div class="mail-reading" aria-label="Message" role="region">
      {/* The focus stays in the list, so it is said that there is something to read beside it. */}
      <LiveArea class="sr-only">{reading.kind === 'shown' && 'The message is open.'}</LiveArea>
      <div ref={pane} class="mail-message scroll" data-was-whole={bar?.wasWhole ? '' : undefined}>
        {reading.kind !== 'none' && (
          <div class="mail-back">
            <Button size="sm" variant="ghost" icon="arrow-left" onClick={onBack}>
              Back to the list
            </Button>
          </div>
        )}
        {reading.kind === 'none' && (
          <EmptyState icon="mail" title="No message open" text="Choose a message in the list to read it here." />
        )}
        {reading.kind === 'loading' && (
          <div class="mail-head" aria-busy="true">
            <h3 class="mail-subject">{reading.summary.subject || '(no subject)'}</h3>
            <div class="mail-body-wait skeleton" aria-hidden="true" />
          </div>
        )}
        {reading.kind === 'failed' && (
          <div class="mail-head">
            <h3 class="mail-subject">{reading.summary.subject || '(no subject)'}</h3>
            <Notice tone="danger" title={reading.problem.message}>
              <p>{reading.problem.advice}</p>
            </Notice>
          </div>
        )}
        {/* Keyed, so that a recipient list unfolded in one message starts folded in the next. */}
        {reading.kind === 'shown' && <Shown key={reading.message.id} store={store} message={reading.message} onFollow={follow} />}
      </div>
      {bar !== null && (
        <LinkBar
          link={bar.link}
          onClose={() => {
            setBar(null);
            bar.link.focusBack();
          }}
        />
      )}
    </div>
  );
}
