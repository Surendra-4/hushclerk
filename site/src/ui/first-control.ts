/**
 * The first button or link in `area` that can take the focus. One that is not drawn is passed over,
 * such as a button for visitors who pay in the other currency.
 */
export function firstControl(area: Element | null): HTMLElement | undefined {
  const controls = area?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') ?? [];
  return [...controls].find((control) => control.getClientRects().length > 0);
}
