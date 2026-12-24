import { refreshCurrency, switchCurrency } from '../config/currency';

for (const button of document.querySelectorAll('[data-currency-switch]')) {
  button.addEventListener('click', switchCurrency);
}

// A tool sends its visitor to the pricing page in a new tab, and the choice made there holds here too.
window.addEventListener('storage', refreshCurrency);

// So does one made on a page that the visitor comes back from, when the browser kept this one as it was.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) refreshCurrency();
});
