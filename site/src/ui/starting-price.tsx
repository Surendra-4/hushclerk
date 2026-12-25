import { currencies, formatPrice, startingOffer } from '../content/pricing';

/**
 * The lowest price of the paid plan: "From $7 for 7 days". Like every price on the site it is
 * written in both currencies, of which the visitor sees and hears one: config/currency.ts says which.
 * The second starts with a space, for whoever reads the text of the page without its styles. It is
 * inside the part, so that the visitor who is shown the first has none before what follows.
 */
export function StartingPrice() {
  return (
    <>
      {currencies.map((currency, index) => (
        <span key={currency} data-currency={currency}>
          {index === 0 ? 'From ' : ' From '}
          <strong>{formatPrice(startingOffer.prices[currency])}</strong> for {startingOffer.length}
        </span>
      ))}
    </>
  );
}
