/**
 * The admin page. It asks its own two functions, and GitHub, and writes what they answer onto the page that
 * index.html already holds, so that a refresh changes figures and nothing moves.
 *
 * "Live now" and the last hour are asked for every minute, the rest of the figures every ten, the health of the
 * site every five (timing.js). Nothing is asked while the tab is hidden, once the window has been without focus
 * for a minute, or after ten minutes without a sign of the owner; while it can be seen and is paused, the page
 * says so and calls nothing live. The one exception is a single question for the figures, which goes out as soon
 * as the tab can be seen, once a page load, whatever it brings. Figures are called live only while the last question
 * for them was answered, and lately (LIVE_FOR in timing.js): after a failed question, an answer that is late, or a
 * stretch without asking that left them a minute old or more, they are shown as the old ones until an answer comes.
 *
 * Where there is a token and no live answer, the function sends the last snapshot with the reason. A page that
 * has no live figures yet shows that snapshot and says why; a page that has them keeps them, which are newer,
 * and says that they could not be refreshed.
 */
import { isAnswer } from './answer.js';
import { chart } from './chart.js';
import { github, showHealth } from './checks.js';
import { byId, el, say } from './dom.js';
import { change, clock, clockToTheSecond, country, day, dayAndClock, device, fullMoment, number, percent, plural, stampTime, weekday, zoneName } from './format.js';
import { ranked } from './lists.js';
import { BLURRED_AFTER, HEALTH_EVERY, IDLE_AFTER, LIVE_EVERY, LIVE_FOR, MINUTE, WHOLE_EVERY } from './timing.js';
import { reasonOf, SCOPE_STEP } from './token.js';

/** @typedef {import('../lib/shape.js').Stats} Stats */
/** @typedef {import('../lib/shape.js').LiveStats} LiveStats */

/** How many countries stand in the list before the rest are folded away. */
const COUNTRIES = 12;

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';

/** The last whole answer, and the last answer for the two parts that change by the half minute. */
/** @type {Stats | undefined} */
let whole;
/** @type {LiveStats | Stats | undefined} */
let live;
/** @type {'days' | 'hours' | 'minutes'} */
let range = 'days';
/**
 * What went wrong with the last ask for each part, and when. The whole answer has the live parts in it, so that a
 * failed ask for the whole is one for them too, until they come.
 */
/** @type {Partial<Record<'whole' | 'live', { at: string, message: string, elsewhere: boolean }>>} */
const failed = {};

/** When somebody last did something here, and since when the window has been without focus (0: it has it). */
let lastSign = Date.now();
let blurredAt = document.hasFocus() ? 0 : Date.now();
/** Whether the asking stopped for want of a sign: it stays so until there is one. */
let idle = false;
/** Why nothing is being asked, as the page shows it: '' while something is. */
let pause = /** @type {'' | 'idle' | 'focus'} */ ('');
/** Whether the first question for the figures has gone out. */
let opened = false;
/** When the live parts last came, by this browser's clock. */
let answeredAt = 0;
/**
 * Whether the figures were as old as the time between two questions or older when the page took up asking again
 * after a stretch without (a pause, or the tab out of sight): they are then the old ones until an answer comes.
 */
let behind = false;

const traffic = chart(byId('chart'), byId('chart-said'));
say(byId('scope-step'), SCOPE_STEP);
/** @param {number} ms */
const every = (ms) => (ms === MINUTE ? 'every minute' : `every ${ms / MINUTE} minutes`);
say(
  byId('how-often'),
  `While this page is in use, “live now” and the last hour are asked for ${every(LIVE_EVERY)}, the other figures ${every(WHOLE_EVERY)} and the site’s health ${every(HEALTH_EVERY)}. Nothing is asked while the tab is hidden, after ${BLURRED_AFTER === MINUTE ? 'a minute' : `${BLURRED_AFTER / MINUTE} minutes`} without focus or after ${IDLE_AFTER / MINUTE} minutes without a sign of you, but for one question for the figures when the page is first seen.`,
);

/** @param {string} name */
const stamp = (name) => /** @type {HTMLElement} */ (document.querySelector(`[data-stamp="${name}"]`));
/** @param {string} name */
const tile = (name) => /** @type {HTMLElement} */ (document.querySelector(`[data-tile="${name}"]`));

for (const item of document.querySelectorAll('.tile')) {
  item.append(
    el('p', { class: 'value' }, el('span', { class: 'big' }, '–'), ' ', el('span', { class: 'unit' }, 'visitors')),
    el('p', { class: 'views' }),
    el('p', { class: 'change' }),
  );
}

/* What the page says. */

/**
 * @param {string} name
 * @param {{ visitors: number, views: number }} counts
 * @param {string} [difference]
 */
function figure(name, { visitors, views }, difference = '') {
  const item = tile(name);
  say(/** @type {Element} */ (item.querySelector('.big')), number(visitors));
  say(/** @type {Element} */ (item.querySelector('.unit')), visitors === 1 ? 'visitor' : 'visitors');
  say(/** @type {Element} */ (item.querySelector('.views')), plural(views, 'page view'));
  say(/** @type {Element} */ (item.querySelector('.change')), difference);
}

/** The first tile's wordings: for live figures, for figures that are not, and for none while nothing is asked. */
const NOW = ['Live now', 'Visitors in the last 30 minutes'];
const BEFORE = ['Half hour before', 'Visitors before the last answer'];
const NONE_YET = ['Last half hour', 'No figures yet'];

/**
 * How current the live parts on the page are: 'paused' while nothing is asked, 'failed' while the last question for
 * them brought nothing, 'old' once they are older than this page calls live (an answer is late, or nothing was asked
 * for a while), and 'live' only otherwise.
 * @returns {'paused' | 'failed' | 'old' | 'live'}
 */
function freshness() {
  if (pause) return 'paused';
  if (failed.live) return 'failed';
  // The next answer is given a few seconds to come (LIVE_FOR), unless the figures were already behind.
  return !behind && Date.now() - answeredAt < LIVE_FOR ? 'live' : 'old';
}

/**
 * The tiles of a snapshot are about the moment it was taken, and say so. Of live figures, the one for this moment is
 * called "now" only while they are live.
 */
function nameTiles() {
  const names = !whole
    ? { live: pause ? NONE_YET : NOW }
    : whole.mode === 'snapshot'
    ? {
        live: ['Half hour before', 'Visitors in the 30 minutes before the figures were taken'],
        today: ['That day', 'From midnight until the figures were taken'],
        week: ['7 days to then', 'That day and the 6 days before'],
        month: ['30 days to then', 'That day and the 29 days before'],
      }
    : {
        live: freshness() === 'live' ? NOW : BEFORE,
        today: ['Today', 'Since midnight'],
        week: ['Last 7 days', 'Today and the 6 days before'],
        month: ['Last 30 days', 'Today and the 29 days before'],
      };
  for (const [name, [title, scope]] of Object.entries(names)) {
    say(/** @type {Element} */ (tile(name).querySelector('h3')), title);
    say(/** @type {Element} */ (tile(name).querySelector('.scope')), scope);
  }
  // The first tile keeps room for its other wording too, which stands unseen in the same place (styles.css), so that
  // at any width the tiles keep their height as the page pauses or comes back.
  const other = whole?.mode === 'snapshot' ? [] : names.live === NOW ? (whole ? BEFORE : NONE_YET) : NOW;
  const { dataset } = tile('live');
  for (const [key, text] of /** @type {const} */ ([['otherTitle', other[0]], ['otherScope', other[1]]])) {
    if (text === undefined) delete dataset[key];
    else if (dataset[key] !== text) dataset[key] = text;
  }
}

/**
 * What the badge says of the figures on the page: "Live" only while they are being asked for, the last questions for
 * them were answered, and the live parts came lately.
 */
function showBadge() {
  const badge = byId('mode');
  if (!whole) {
    say(badge, pause ? 'Paused' : failed.whole ? 'No figures' : 'Loading');
    return;
  }
  const fresh = freshness();
  const state = whole.mode === 'snapshot' ? 'snapshot' : fresh !== 'paused' && failed.whole ? 'failed' : fresh;
  say(badge, { snapshot: 'Snapshot', paused: 'Paused', old: 'Loading', failed: 'Not refreshed', live: 'Live' }[state]);
  // Only the two kinds of figures have a look of their own. (".paused" is the bar at the bottom.)
  badge.className = state === 'snapshot' || state === 'live' ? `badge ${state}` : 'badge';
}

/** Which of the two notices a snapshot carries: that there is no token yet, or why the token brought nothing. */
/** @param {Stats} stats */
function showMode({ mode, generatedAt, timeZone, notLive }) {
  const snapshot = mode === 'snapshot';
  byId('setup').hidden = !snapshot || notLive !== undefined;
  byId('not-live').hidden = !snapshot || notLive === undefined;
  if (snapshot) {
    const taken = `${fullMoment(generatedAt, timeZone)} (${zoneName(timeZone)})`;
    say(byId('taken'), `They were taken on ${taken}.`);
    if (notLive) say(byId('not-live-text'), `${reasonOf(notLive)} These are the figures of ${taken}.`);
  }
}

/** What stands where nothing has come yet: nothing is loading while nothing is being asked. */
const waiting = () => (pause ? 'Paused' : 'Loading');

/** When the figures of a section are from, or that they could not be brought up to date. */
/** @param {string} name @param {'whole' | 'live'} of @param {string} [asOf] */
function mark(name, of, asOf) {
  const failure = failed[of];
  const element = stamp(name);
  const text = failure ? `Not refreshed at ${stampTime(failure.at, clock)}. ${failure.message}${asOf ? ` ${asOf}` : ''}` : (asOf ?? waiting());
  say(element, text);
  element.classList.toggle('bad', Boolean(failure));
}

function showStamps() {
  const snapshot = whole?.mode === 'snapshot';
  const taken = whole && `Figures of ${dayAndClock(whole.generatedAt, whole.timeZone)}.`;
  const asOf = whole && `As of ${stampTime(whole.generatedAt, clock)}`;
  const asOfLive = live && `As of ${stampTime(live.generatedAt, clockToTheSecond)}`;
  const fresh = freshness();
  const headline =
    whole && live
      ? `${fresh === 'paused' ? 'Paused. The last half hour' : fresh === 'live' ? 'Live now' : 'The last half hour'} as of ${stampTime(live.generatedAt, clockToTheSecond)}, the rest as of ${stampTime(whole.generatedAt, clock)}`
      : undefined;
  mark('headline', failed.whole ? 'whole' : 'live', snapshot ? taken : headline);
  const lastHour = range === 'minutes';
  mark('chart', lastHour && !failed.whole ? 'live' : 'whole', snapshot ? taken : lastHour ? asOfLive : asOf);
  for (const name of ['pages', 'sources', 'countries', 'machines']) mark(name, 'whole', snapshot ? taken : asOf);
  // The health check writes its own stamp, once it has been asked.
  const health = stamp('health');
  if (health.textContent === 'Loading' || health.textContent === 'Paused') say(health, waiting());
}

/** Everything that says how current the figures are. */
function showState() {
  showBadge();
  nameTiles();
  showStamps();
}

function showHeadline() {
  if (live) figure('live', live.totals.live);
  if (!whole) return;
  const { today, week, month } = whole.totals;
  const snapshot = whole.mode === 'snapshot';
  figure('today', today, today.before ? change(today.visitors, today.before.visitors, snapshot ? 'the day before by that time' : 'yesterday by this time') : '');
  figure('week', week, week.before ? change(week.visitors, week.before.visitors, 'the 7 days before') : '');
  // What the host hands out. It may keep them for longer, as the site's privacy page says.
  figure('month', month, 'No earlier figures: the host hands out 31 days');
}

/** How the three views of the chart name what they show. */
const RANGES = {
  days: {
    column: 'Day',
    name: weekday,
    tick: day,
    about: 'Visitors and page views by day, the last 30 days.',
    note: (/** @type {string} */ z) => `Days are days in ${z}.`,
  },
  hours: {
    column: 'Hour',
    name: dayAndClock,
    tick: clock,
    about: 'Visitors and page views by hour, the last 24 hours.',
    note: (/** @type {string} */ z) => `One column is an hour; times are in ${z}.`,
  },
  minutes: {
    column: 'Minute',
    name: clock,
    tick: clock,
    about: 'Visitors and page views by minute, the last hour.',
    note: (/** @type {string} */ z) => `One column is a minute; times are in ${z}.`,
  },
};

function showChart() {
  const source = range === 'minutes' ? live : whole;
  if (!source) return;
  const columns = range === 'minutes' ? source.series.minutes : /** @type {Stats} */ (source).series[range];
  const timeZone = source.timeZone;
  const { column, name, tick, about, note } = RANGES[range];
  const named = (/** @type {string} */ at) => name(at, timeZone);
  traffic.show({ columns, name: named, tick: (/** @type {string} */ at) => tick(at, timeZone), about, empty: 'No page views in this period.' });
  say(byId('chart-note'), note(zoneName(timeZone)));
  byId('chart-table').replaceChildren(
    el('caption', {}, `${about.slice(0, -1)}, newest first`),
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, column), el('th', { scope: 'col', class: 'figure' }, 'Visitors'), el('th', { scope: 'col', class: 'figure' }, 'Page views'))),
    el(
      'tbody',
      {},
      ...columns.toReversed().map(({ at, visitors, views }) =>
        el('tr', {}, el('th', { scope: 'row' }, named(at)), el('td', { class: 'figure' }, number(visitors)), el('td', { class: 'figure' }, number(views))),
      ),
    ),
  );
}

/** @param {string} text */
const span = (text, className = 'name') => el('span', { class: className }, text);

function showPages() {
  if (!whole) return;
  const groups = /** @type {const} */ ({ tools: 'tool', guides: 'guide', other: 'other page' });
  // One scale for the three lists, so that their bars can be compared.
  const most = Math.max(1, ...whole.pages.rows.map(({ visitors }) => visitors));
  for (const [group, one] of Object.entries(groups)) {
    ranked(byId(`pages-${group}`), {
      rows: whole.pages.rows.filter((row) => row.group === group),
      heading: 'Page',
      name: ({ name, path }) => (name === null ? [span(path)] : [span(name), span(path, 'path')]),
      empty: `No page views of ${group === 'other' ? 'another page' : `a ${one}`} in the last 30 days.`,
      most,
    });
  }
  byId('pages-more').hidden = !whole.pages.more;
}

function showSources() {
  if (!whole) return;
  ranked(byId('referrers'), {
    rows: whole.sources.rows,
    heading: 'Site',
    name: ({ value }) => [span(value ?? 'Direct (no referring site)')],
    empty: 'No page views in the last 30 days.',
    more: whole.sources.more,
  });
  const tagged = whole.campaigns.rows.some(({ value }) => value !== null);
  byId('campaigns').hidden = !tagged;
  byId('campaigns-note').hidden = tagged;
  if (tagged) {
    ranked(byId('campaigns'), {
      rows: whole.campaigns.rows,
      heading: 'Campaign (utm_source)',
      name: ({ value }) => [span(value ?? 'No campaign tag')],
      empty: '',
      more: whole.campaigns.more,
    });
  }
}

function showCountries() {
  if (!whole) return;
  const { rows } = whole.countries;
  const home = rows.find(({ value }) => value === 'IN') ?? { visitors: 0, views: 0 };
  const away = rows
    .filter(({ value }) => value !== 'IN')
    .reduce((all, row) => ({ visitors: all.visitors + row.visitors, views: all.views + row.views }), { visitors: 0, views: 0 });
  const everyone = home.visitors + away.visitors;
  const told = (/** @type {{ visitors: number, views: number }} */ { visitors, views }) =>
    `${plural(visitors, 'visitor')} (${percent(visitors, everyone)}), ${plural(views, 'page view')}`;
  say(byId('india'), told(home));
  say(byId('elsewhere'), told(away));
  [home, away].forEach(({ visitors }, i) => {
    const part = /** @type {HTMLElement} */ (byId('split').children[i]);
    part.style.flexGrow = String(visitors);
    // A share too small to see still shows that it is there.
    part.style.minWidth = visitors > 0 ? '2px' : '0';
  });

  const most = Math.max(1, ...rows.map(({ visitors }) => visitors));
  const list = (/** @type {HTMLElement} */ table, /** @type {typeof rows} */ some, cut = false) =>
    ranked(table, { rows: some, heading: 'Country', name: ({ value }) => [span(country(value))], empty: 'No page views in the last 30 days.', most, more: cut });
  list(byId('countries'), rows.slice(0, COUNTRIES));
  const rest = rows.slice(COUNTRIES);
  const more = byId('more-countries');
  more.hidden = rest.length === 0;
  say(/** @type {Element} */ (more.querySelector('summary')), `${plural(rest.length, 'more country', 'more countries')}`);
  list(/** @type {HTMLElement} */ (more.querySelector('table')), rest, whole.countries.more);
}

function showMachines() {
  if (!whole) return;
  const lists = /** @type {const} */ ([
    ['devices', 'Device', device],
    ['browsers', 'Browser', (/** @type {string | null} */ v) => v ?? 'Not known'],
    ['systems', 'System', (/** @type {string | null} */ v) => v ?? 'Not known'],
  ]);
  for (const [id, heading, called] of lists) {
    const { rows, more } = whole[id];
    ranked(byId(id), { rows, heading, name: ({ value }) => [span(called(value))], empty: 'No page views in the last 30 days.', more });
  }
}

/* What the page asks. */

class Refused extends Error {
  /**
   * @param {string} message
   * @param {number} [retryAfter] seconds
   * @param {boolean} [elsewhere] whether this address is one that no figures are served at
   */
  constructor(message, retryAfter, elsewhere = false) {
    super(message);
    this.retryAfter = retryAfter;
    this.elsewhere = elsewhere;
  }
}

/** @param {string} url */
async function ask(url) {
  let response;
  try {
    // A visitor whose sign-in ran out is sent to Vercel's: not followed, but told apart from a lost connection.
    response = await fetch(url, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(45_000) });
  } catch {
    throw new Refused('The server could not be reached.');
  }
  if (response.type === 'opaqueredirect' || response.status === 401) {
    throw new Refused('You have been signed out of Vercel. Reload the page to sign in again.');
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body !== null) return body;
  if (body?.error?.message) throw new Refused(reasonOf(body.error), Number(body.error.retryAfterSeconds) || undefined);
  // The functions answer so under every name but the project's own long ones, the short one too.
  const elsewhere = response.status === 404;
  throw new Refused(elsewhere ? 'No figures are served at this address.' : `The server answered ${response.status}.`, undefined, elsewhere);
}

const query = (/** @type {'all' | 'live'} */ part) => `/api/stats?${new URLSearchParams({ tz: zone, ...(part === 'live' && { part }) })}`;

/** The figures of one part, whole: anything less is a failed ask. */
/** @param {'all' | 'live'} part */
async function figuresOf(part) {
  const answer = await ask(query(part));
  if (!isAnswer(answer, part)) throw new Refused('The page could not show the answer.');
  return answer;
}

/** @param {unknown} error */
const failureOf = (error) => ({
  at: new Date().toISOString(),
  message: error instanceof Refused ? error.message : 'The page could not show the answer.',
  elsewhere: error instanceof Refused && error.elsewhere,
});

/**
 * With nothing to show at all, the page says why once, at the top, and leaves out the parts that hold figures:
 * what it can still show is the site's health, the checks and the links.
 */
function showProblem() {
  const nothing = !whole && failed.whole !== undefined;
  byId('problem').hidden = !nothing;
  for (const section of document.querySelectorAll('[data-figures]')) /** @type {HTMLElement} */ (section).hidden = nothing;
  if (!nothing) return;
  const { message, elsewhere } = /** @type {NonNullable<typeof failed.whole>} */ (failed.whole);
  say(byId('problem-text'), message);
  // The address to use instead stands in index.html: nothing of this request goes into it.
  byId('problem-elsewhere').hidden = !elsewhere;
}

/** A snapshot that comes because live figures did not, to a page that already has live ones, is a failed ask. */
/** @param {Stats | LiveStats} answer */
function refuseOlder(answer) {
  if (answer.notLive && whole?.mode === 'live') throw new Refused(reasonOf(answer.notLive), answer.notLive.retryAfterSeconds);
}

/** When to ask next, where the answer asks for a longer wait than usual. */
/** @param {Stats | LiveStats} answer @param {number} every */
const nextAfter = ({ notLive }, every) =>
  notLive?.retryAfterSeconds ? Date.now() + Math.max(every, notLive.retryAfterSeconds * 1000) : undefined;

/** Whether everything has been asked for out of turn because a live part came, and the whole has not been live since. */
let hurried = false;

async function loadWhole() {
  try {
    const answer = /** @type {Stats} */ (await figuresOf('all'));
    refuseOlder(answer);
    whole = answer;
    live = answer;
    delete failed.whole;
    delete failed.live;
    if (answer.mode === 'live') hurried = false;
    answeredAt = Date.now();
    behind = false;
    showMode(answer);
    for (const show of [showHeadline, showChart, showPages, showSources, showCountries, showMachines]) show();
    return nextAfter(answer, WHOLE_EVERY);
  } catch (error) {
    // The live parts were asked for too.
    failed.whole = failed.live = failureOf(error);
    throw error;
  } finally {
    showState();
    showProblem();
  }
}

async function loadLive() {
  // Before the first whole answer there is nothing to bring up to date: that answer has these parts too.
  if (!whole) return;
  try {
    const answer = /** @type {LiveStats} */ (await figuresOf('live'));
    refuseOlder(answer);
    delete failed.live;
    if (answer.mode !== whole.mode) {
      // Live figures answer where the page shows a snapshot (a new deployment, or Vercel answering again), or the
      // other way round: everything is asked for at once. Once only, so that a whole that goes on failing while
      // this part succeeds is not asked for every half minute.
      if (!hurried) jobs.whole.due = 0;
      hurried = true;
      return;
    }
    live = answer;
    answeredAt = Date.now();
    behind = false;
    showHeadline();
    if (range === 'minutes') showChart();
    return nextAfter(answer, LIVE_EVERY);
  } catch (error) {
    failed.live = failureOf(error);
    throw error;
  } finally {
    showState();
  }
}

/** @type {boolean} */
let healthSeen = false;

async function loadHealth() {
  try {
    const health = await ask('/api/health');
    showHealth(health);
    healthSeen = true;
    say(stamp('health'), `Checked at ${clock(health.checkedAt)}`);
    stamp('health').classList.remove('bad');
  } catch (error) {
    const { at, message } = failureOf(error);
    say(stamp('health'), `Not checked at ${clock(at)}. ${message}`);
    stamp('health').classList.add('bad');
    if (!healthSeen) say(byId('health-summary'), 'Not known.');
    throw error;
  }
}

/** Each kind of ask, how long after one the next is due, and when that is. */
const jobs = {
  whole: { run: loadWhole, every: WHOLE_EVERY, due: 0, busy: false },
  live: { run: loadLive, every: LIVE_EVERY, due: Date.now() + LIVE_EVERY, busy: false },
  health: { run: loadHealth, every: HEALTH_EVERY, due: 0, busy: false },
  github: { run: github, every: HEALTH_EVERY, due: 0, busy: false },
};

const PAUSED = {
  idle: `Paused: nothing has moved here for ${IDLE_AFTER / MINUTE} minutes`,
  focus: `Paused: this window has not had the focus for ${BLURRED_AFTER === MINUTE ? 'a minute' : `${BLURRED_AFTER / MINUTE} minutes`}`,
};

/** Shows that nothing is being asked, and why, or that something is again. */
/** @param {typeof pause} why */
function showPause(why) {
  if (why === pause) return;
  pause = why;
  const box = byId('paused');
  // A button that goes away hands the focus on to what stands in its place.
  const held = box.contains(document.activeElement);
  if (why) {
    const button = el('button', { type: 'button' }, 'Resume');
    button.addEventListener('click', resume);
    box.replaceChildren(el('p', {}, PAUSED[why]), button);
    if (held) button.focus({ preventScroll: true });
  } else {
    box.replaceChildren();
    if (held) byId('figures').focus({ preventScroll: true });
    comeBack();
  }
  showState();
}

/**
 * The page takes up asking again after a stretch without. Whether its figures are behind is decided now: those as
 * old as the time between two questions or older are shown as the old ones until an answer comes. Younger ones are
 * as live as if the page had asked all along, so that a few seconds away change nothing.
 */
function comeBack() {
  if (whole && Date.now() - answeredAt >= LIVE_EVERY) behind = true;
}

/** Somebody is there. */
function sign() {
  lastSign = Date.now();
  if (!idle) return;
  idle = false;
  tick();
}

/** The notice's button is inside the window, so whoever presses it has the window. */
function resume() {
  blurredAt = 0;
  sign();
  tick();
}

/** Sends one kind of ask on its way, and notes when the next of its kind is due. */
/** @param {keyof typeof jobs} kind */
function send(kind) {
  const job = jobs[kind];
  if (kind === 'whole') opened = true;
  job.busy = true;
  job
    .run()
    .then(
      (next) => {
        // GitHub's job says itself when it may ask again.
        job.due = typeof next === 'number' ? next : Date.now() + job.every;
        // The live parts were in that answer: their next turn is a minute on, or as late as the answer asked.
        if (kind === 'whole') jobs.live.due = typeof next === 'number' ? next : Date.now() + LIVE_EVERY;
      },
      (error) => {
        // Where a wait was asked for, it is kept to. Otherwise a failed ask waits its usual turn, or, with no
        // figures on the page yet, a minute.
        const wait = error instanceof Refused && error.retryAfter ? error.retryAfter * 1000 : whole ? job.every : MINUTE;
        job.due = Date.now() + wait;
      },
    )
    .finally(() => {
      job.busy = false;
    });
}

function tick() {
  const now = Date.now();
  if (document.visibilityState !== 'visible') return;
  if (now - lastSign > IDLE_AFTER) idle = true;
  showPause(blurredAt && now - blurredAt > BLURRED_AFTER ? 'focus' : idle ? 'idle' : '');
  // The first question for the figures goes out as soon as the tab can be seen, with the focus or without, so that
  // a page opened beside other work shows them. Once a page load, whatever it brings: if it fails, the next goes a
  // minute later, once the page is in use, as every other question does.
  if (!opened) send('whole');
  // What the page says follows the clock: figures grow old while an answer is late, and a stamp gains its date when
  // the day turns.
  showState();
  if (pause) return;
  for (const [name, job] of Object.entries(jobs)) {
    const kind = /** @type {keyof typeof jobs} */ (name);
    if (job.busy || now < job.due) continue;
    // The whole answer has the live parts in it: the two are never asked for together.
    if (kind === 'live' && (jobs.whole.busy || now >= jobs.whole.due)) continue;
    send(kind);
  }
}

for (const button of document.querySelectorAll('button[data-range]')) {
  button.addEventListener('click', () => {
    range = /** @type {typeof range} */ (button.getAttribute('data-range'));
    for (const other of document.querySelectorAll('button[data-range]')) other.setAttribute('aria-pressed', String(other === button));
    showChart();
    showStamps();
  });
}

// The signs of somebody: a press of the pointer (on a scroll bar too), a key (which scrolls the page where nothing has
// the focus), the wheel and a finger (whose scroll glides on after it). A scroll alone is none: the browser scrolls by
// itself to keep the reader's place when the page grows or shrinks, and nothing tells such a scroll from another.
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(type, sign, { capture: true, passive: true });
// A pointer that rests is no sign, though a browser says that it moved when the page shifts under it, as WebKit does
// when a pause is announced: it counts where it is somewhere else than it was.
let pointer = '';
window.addEventListener(
  'pointermove',
  (event) => {
    const at = `${event.clientX},${event.clientY}`;
    if (at !== pointer) sign();
    pointer = at;
  },
  { capture: true, passive: true },
);
// Without capture these two are the window's own, and not those of the things on the page.
window.addEventListener('focus', () => {
  blurredAt = 0;
  sign();
  tick();
});
window.addEventListener('blur', () => {
  blurredAt = Date.now();
});
document.addEventListener('visibilitychange', () => {
  // Coming back to the tab is a sign too, and ends a stretch without asking.
  if (document.visibilityState === 'visible') {
    sign();
    comeBack();
  }
  tick();
});
setInterval(tick, 1000);
tick();
