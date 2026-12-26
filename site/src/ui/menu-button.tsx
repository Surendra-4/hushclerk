import type { TargetedKeyboardEvent, TargetedToggleEvent } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Button } from './button';
import type { ButtonSize, ButtonVariant } from './button';
import { focusWithRing } from './focus-with-ring';
import { Icon } from './icon';
import type { IconName } from './icons';

/** Space between the button and its menu, in pixels. */
const GAP = 4;

/** The closest a menu comes to the side of the window, in pixels. */
const EDGE = 8;

/** Moves a menu that is too wide for where it was placed back inside the window. */
function keepInWindow(menu: HTMLElement): void {
  const box = menu.getBoundingClientRect();
  if (box.right > document.documentElement.clientWidth - EDGE) {
    menu.style.left = 'auto';
    menu.style.right = `${EDGE}px`;
  } else if (box.left < EDGE) {
    menu.style.left = `${EDGE}px`;
    menu.style.right = 'auto';
  }
}

export interface MenuItem {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  onSelect: () => void;
}

export interface MenuButtonProps {
  /** The button's text. With `iconOnly` it is not shown and names the button for screen readers. */
  label: string;
  icon?: IconName;
  iconOnly?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  items: readonly MenuItem[];
}

/**
 * A button that opens a short menu of actions. The menu is a popover: the browser closes it on
 * Escape or a click elsewhere and returns the focus to the button.
 */
export function MenuButton({ label, icon, iconOnly = false, variant, size, items }: MenuButtonProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  // A popover is fixed to the window, so it would stay behind when the page moves under it.
  useEffect(() => {
    if (!open) return;
    const close = (event: Event): void => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      menu.current?.hidePopover();
    };
    addEventListener('scroll', close, true);
    addEventListener('resize', close);
    return () => {
      removeEventListener('scroll', close, true);
      removeEventListener('resize', close);
    };
  }, [open]);

  // Placed before it is shown, from where the button is: below it, or above when the button sits
  // low in the window, and lined up with whichever of its sides is nearer the window's edge.
  const place = (event: TargetedToggleEvent<HTMLDivElement>): void => {
    if (event.newState !== 'open' || button.current === null) return;
    const box = button.current.getBoundingClientRect();
    const above = box.bottom > innerHeight * 0.6;
    const fromEnd = box.left + box.width / 2 > innerWidth / 2;
    const popover = event.currentTarget;
    popover.style.top = above ? 'auto' : `${box.bottom + GAP}px`;
    popover.style.bottom = above ? `${innerHeight - box.top + GAP}px` : 'auto';
    popover.style.left = fromEnd ? 'auto' : `${box.left}px`;
    popover.style.right = fromEnd ? `${document.documentElement.clientWidth - box.right}px` : 'auto';
    // Its width is known only once it is shown, which is before the next frame is drawn.
    requestAnimationFrame(() => keepInWindow(popover));
  };

  const enabledItems = (): HTMLElement[] => [
    ...(menu.current?.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)') ?? []),
  ];

  const onToggle = (event: TargetedToggleEvent<HTMLDivElement>): void => {
    setOpen(event.newState === 'open');
    if (event.newState === 'open') enabledItems()[0]?.focus();
  };

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>): void => {
    const all = enabledItems();
    const current = all.findIndex((item) => item === document.activeElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = current === all.length - 1 ? 0 : current + 1;
        break;
      case 'ArrowUp':
        next = current <= 0 ? all.length - 1 : current - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = all.length - 1;
        break;
      case 'Escape':
        // The browser would close the menu and return the focus by itself, but not everywhere with a ring.
        event.preventDefault();
        focusWithRing(button.current);
        menu.current?.hidePopover();
        return;
      case 'Tab':
        // The menu is left. Closing it gives the focus back to the button, and the key goes on from there.
        menu.current?.hidePopover();
        return;
      default:
        return;
    }
    event.preventDefault();
    all[next]?.focus();
  };

  const trigger = { ref: button, variant, size, popovertarget: id, 'aria-haspopup': 'menu' as const };

  return (
    <>
      {iconOnly ? (
        <Button {...trigger} iconOnly icon={icon ?? 'more'} aria-label={label} />
      ) : (
        <Button {...trigger} icon={icon}>
          {label}
          <Icon name="chevron-down" size={16} />
        </Button>
      )}
      <div
        ref={menu}
        id={id}
        class="menu"
        popover="auto"
        role="menu"
        aria-label={label}
        onBeforeToggle={place}
        onToggle={onToggle}
        onKeyDown={onKeyDown}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            class="menu-item"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              menu.current?.hidePopover();
              item.onSelect();
            }}
          >
            {item.icon !== undefined && <Icon name={item.icon} size={16} />}
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}
