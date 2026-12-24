import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from './button';
import { focusWithRing } from './focus-with-ring';

export interface DialogProps {
  open: boolean;
  /** The visitor closed the dialog: with its close button, the Escape key, or a click outside it. */
  onClose: () => void;
  title: string;
  /** Drawn only while the dialog is open, so it starts afresh each time. */
  children: ComponentChildren;
  /** Buttons for the foot of the dialog. */
  footer?: ComponentChildren;
}

/**
 * The browser's own modal dialog, for a short confirmation or the licence key and nothing else.
 * The browser keeps the focus inside it while it is open and afterwards returns the focus to
 * whatever opened it. The first control inside that has `autofocus` is where the focus starts.
 */
export function Dialog({ open, onClose, title, children, footer }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const escaped = useRef(false);
  const titleId = useId();

  useLayoutEffect(() => {
    if (dialog.current === null || dialog.current.open === open) return;
    if (open) dialog.current.showModal();
    else dialog.current.close();
  }, [open]);

  // Every way of closing goes through the element, whose `close` event then tells the owner once.
  const close = (): void => dialog.current?.close();

  // The backdrop belongs to the dialog element, so a click on it is a click on the element that
  // falls outside its box.
  const onBackdrop = (event: MouseEvent): boolean => {
    if (dialog.current === null || event.target !== dialog.current) return false;
    const box = dialog.current.getBoundingClientRect();
    return (
      event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
    );
  };

  return (
    <dialog
      ref={dialog}
      class="dialog"
      aria-labelledby={titleId}
      onCancel={() => {
        escaped.current = true;
      }}
      onClose={() => {
        // The focus is back on what opened the dialog by now. After the Escape key it shows its ring.
        if (escaped.current) focusWithRing(document.activeElement);
        escaped.current = false;
        onClose();
      }}
      // The press has to start on the backdrop too: selecting text with a drag that ends outside
      // the dialog must not close it.
      onPointerDown={(event) => {
        pressedOutside.current = onBackdrop(event);
      }}
      onClick={(event) => {
        if (pressedOutside.current && onBackdrop(event)) close();
      }}
    >
      {open && (
        <>
          <div class="dialog-head">
            <h2 id={titleId}>{title}</h2>
            <Button variant="ghost" size="sm" iconOnly icon="x" aria-label="Close" onClick={close} />
          </div>
          <div class="dialog-body">{children}</div>
          {footer !== undefined && <div class="dialog-foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}
