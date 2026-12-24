/** A quoted sheet name, which is passed over, or a string literal, whose content is captured. */
const QUOTED = /'(?:[^']|'')*'|"((?:[^"]|"")*)"/g;

/**
 * Adds the text of every string literal in a formula to `literals`: `IF(A1="Acme","our ""own""",B1)`
 * holds `Acme` and `our "own"`. A sheet name in apostrophes is a reference, not a literal.
 */
export function collectStringLiterals(formula: string, literals: Set<string>): void {
  if (!formula.includes('"')) return;
  for (const [, literal] of formula.matchAll(QUOTED)) {
    if (literal !== undefined && literal !== '') literals.add(literal.replaceAll('""', '"'));
  }
}
