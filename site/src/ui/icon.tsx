import { icons } from './icons';
import type { IconName } from './icons';

export interface IconProps {
  name: IconName;
  /** Width and height in pixels. */
  size?: 16 | 20 | 24 | 32;
}

/** One of the site's line icons. It is decoration: the text or the label beside it carries the meaning. */
export function Icon({ name, size = 20 }: IconProps) {
  return (
    <svg
      class="icon"
      data-size={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: icons[name] }}
    />
  );
}
