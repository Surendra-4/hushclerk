import { currencies, formatPrice, startingOffer } from '../content/pricing';

/**
 * The lowest price of the paid plan: "From $7 for 7 days". Like every price on the site it is
 * written in both currencies, of which the visitor sees and hears one: config/currency.ts says which.
 */
export function StartingPrice() {
  return (
    <>
      {currencies.map((currency) => (
        <span key={currency} data-currency={currency}>
          From <strong>{formatPrice(startingOffer.prices[currency])}</strong> for {startingOffer.length}
        </span>
      ))}
    </>
  );
}
