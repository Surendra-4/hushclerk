// Whether the public site's pages answer: see ../lib/health.js. Every method goes through the same guard.
import { healthHandler } from '../lib/health.js';

const answer = healthHandler();

export { answer as DELETE, answer as GET, answer as HEAD, answer as OPTIONS, answer as PATCH, answer as POST, answer as PUT };
