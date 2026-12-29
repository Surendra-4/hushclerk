// What the page shows about visitors: see ../lib/stats.js. Every method goes through the same guard, so that
// an address that is not the admin page's answers the same to all of them.
import { statsHandler } from '../lib/stats.js';

const answer = statsHandler();

export { answer as DELETE, answer as GET, answer as HEAD, answer as OPTIONS, answer as PATCH, answer as POST, answer as PUT };
