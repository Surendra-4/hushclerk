import type { ButtonHTMLAttributes, ComponentChildren, PartialAnchorHTMLAttributes } from 'preact';
import { Icon } from './icon';
import type { IconName } from './icons';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'inverse' | 'inverse-outline';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

interface Look {
  /** 'secondary', the outlined button, unless given. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Drawn before the label. */
  icon?: IconName;
  /** Work is under way: a spinner takes the icon's place and a press does nothing. */
  busy?: boolean;
  /** As wide as its container. */
  block?: boolean;
  class?: string;
  children?: ComponentChildren;
}

/** A button that shows only its icon must be named for those who cannot see it. */
type Named = { iconOnly: true; icon: IconName; 'aria-label': string } | { iconOnly?: false };

type AsButton = { href?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Look>;
type AsLink = { href: string } & Omit<PartialAnchorHTMLAttributes<HTMLAnchorElement>, keyof Look | 'role'>;

export type ButtonProps = Look & Named & (AsButton | AsLink);

function unlessBusy<E extends Event>(busy: boolean, handler: ((event: E) => void) | undefined): (event: E) => void {
  return (event) => {
    if (busy) event.preventDefault();
    else handler?.(event);
  };
}

/**
 * The site's button. With `href` it is a link that looks like one. Every other attribute goes to
 * the element as given.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  busy = false,
  block = false,
  iconOnly = false,
  class: extra,
  children,
  ...rest
}: ButtonProps) {
  const look = {
    class: extra === undefined ? 'btn' : `btn ${extra}`,
    'data-variant': variant === 'secondary' ? undefined : variant,
    'data-size': size === 'md' ? undefined : size,
    'data-icon-only': iconOnly ? '' : undefined,
    'data-block': block ? '' : undefined,
    'aria-busy': busy ? ('true' as const) : undefined,
  };
  const mark = busy ? (
    <span class="spinner" aria-hidden="true" />
  ) : (
    icon !== undefined && <Icon name={icon} size={iconOnly || size === 'xl' ? 20 : 16} />
  );

  if (rest.href !== undefined) {
    return (
      <a {...rest} {...look} onClick={unlessBusy(busy, rest.onClick)}>
        {mark}
        {children}
      </a>
    );
  }
  return (
    <button type="button" {...rest} {...look} onClick={unlessBusy(busy, rest.onClick)}>
      {mark}
      {children}
    </button>
  );
}
