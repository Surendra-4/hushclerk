/**
 * Shows rupee prices to a visitor whose clock is on Indian time. Nothing is looked up: the browser
 * already knows its own time zone.
 */
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

if (zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta') {
  document.documentElement.dataset.region = 'in';
}
