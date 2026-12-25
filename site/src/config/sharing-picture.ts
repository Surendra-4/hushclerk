/** The size of a sharing picture, in pixels: the one that messengers and social networks ask for. */
export const pictureSize = { width: 1200, height: 630 } as const;

/**
 * Where the picture is that stands for the page at `path` when someone shares a link to it:
 * "/og/home.png", "/og/batch-replace.png". `npm run og -w site` draws them.
 */
export function sharingPicture(path: string): string {
  return `/og/${path.split('/').filter(Boolean).join('-') || 'home'}.png`;
}
