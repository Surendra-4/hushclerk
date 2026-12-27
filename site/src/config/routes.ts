import { guides } from './guides';
import { tools } from './tools';

/** Every route the site serves. */
export const routes: readonly string[] = [
  '/',
  ...tools.flatMap((tool) => [tool.path, ...tool.companions.map((companion) => companion.path)]),
  ...guides.map((guide) => guide.path),
  '/pricing/',
  '/privacy/',
  '/about/',
  '/terms/',
];
