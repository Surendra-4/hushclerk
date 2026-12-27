/**
 * Who runs the site, as the owner gave it, and the one place it is written. The pages about the site,
 * the terms, the privacy page and the structured data read it from here.
 */
export const owner = {
  name: 'Sai Surendra Patthigulla',
  /** Where the site is run from, and whose law its terms go by. No city or postal address has been given. */
  country: 'India',
  /** Shown on the pages as a mailto link, and left out of the structured data. */
  email: 'saisurendra.patthigulla@gmail.com',
  /** Listed on the page about the site, in this order. Another profile is one more line. */
  profiles: [
    { name: 'GitHub', url: 'https://github.com/Surendra-4' },
    { name: 'LinkedIn', url: 'https://www.linkedin.com/in/sai-surendra-ai/' },
    { name: 'X', url: 'https://x.com/initlayers' },
  ],
} as const;
