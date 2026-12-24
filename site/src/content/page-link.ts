import { toolPageAt } from '../config/tools';
import type { PageLink } from './types';

/** A link to another tool page. Throws while the site is built if `path` is not a route in config/tools.ts. */
export function pageLink(path: string, text: string): PageLink {
  return { path: toolPageAt(path).path, text };
}
