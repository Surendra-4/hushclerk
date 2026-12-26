import { COUNTRY_KEPT, learnCountry, refreshCurrency, STORAGE_KEY, switchCurrency } from '../config/currency';

/**
 * Hides what is in the other currency by the markup too. The stylesheet does it before the first
 * paint, but a browser's reader view takes the page without the stylesheet, and would show every
 * price twice. A page without a mark shows dollars, here as in the stylesheet. What stands in an
 * island is left alone: Preact draws that, and not this script.
 */
function hideOther(): void {
  const currency = document.documentElement.dataset.currency === 'INR' ? 'INR' : 'USD';
  for (const part of document.querySelectorAll<HTMLElement>('body [data-currency]:not(astro-island *)')) {
    part.hidden = part.dataset.currency !== currency;
  }
}

function refresh(): void {
  refreshCurrency();
  hideOther();
}

for (const button of document.querySelectorAll('[data-currency-switch]')) {
  button.addEventListener('click', () => {
    switchCurrency();
    hideOther();
  });
}

// A tool sends its visitor to the pricing page in a new tab, and the choice made there holds here too.
// Without a key the event says that the whole storage was emptied.
window.addEventListener('storage', ({ key }) => {
  if (key === null || key === STORAGE_KEY) refresh();
});

// So does one made on a page that the visitor comes back from, when the browser kept this one as it was.
window.addEventListener('pageshow', ({ persisted }) => {
  if (persisted) refresh();
});

hideOther();
void learnCountry().then(() => {
  hideOther();
  window.dispatchEvent(new Event(COUNTRY_KEPT));
});
