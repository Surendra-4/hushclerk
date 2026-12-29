/**
 * What the page says about the access token: with which scope one has to be made, and why one was refused.
 * The scope is said here and nowhere else in the page's code, so that it is one edit to change; README.md says
 * it too, and a test holds the two together.
 */

/**
 * The scope, in the words of Vercel's form: a team, then its projects. One project is not enough: Vercel's metrics
 * API refuses a token that is limited to one, so the token reaches all of the team's.
 */
export const SCOPE_STEP =
  'Under Scope choose “Surendra’s projects” (not “Full Account”), and then “All Projects”.';

/** Vercel knows the token and will not let it read: as it does with a token made for one project. */
export const SCOPE_REFUSED =
  'The token is valid but Vercel does not let it read these figures. A token made for one project is refused: it has to be made with the scope “Surendra’s projects” and then “All Projects”.';

export const UNKNOWN_TOKEN = 'Vercel does not know this token (it was mistyped, deleted or has expired).';

/**
 * Why live figures did not come, in the page's words, from what /api/stats says of it.
 * @param {{ code?: string, message: string, upstream?: { invalidToken?: boolean } }} failure
 */
export function reasonOf({ code, message, upstream }) {
  if (code !== 'token_refused' || !upstream) return message;
  return `${message} ${upstream.invalidToken === true ? UNKNOWN_TOKEN : SCOPE_REFUSED}`;
}
