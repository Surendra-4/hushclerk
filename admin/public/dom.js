/**
 * Makes elements. Much of what this page shows was written by strangers' browsers (the address a page view
 * names, the site it came from, a campaign tag), so a string given here as a child becomes a text node and
 * nothing else: there is no way through these functions for text to become markup.
 */

/**
 * @param {string} tag
 * @param {Record<string, string>} [attributes] names and values written in this code, never ones that came from outside
 * @param {...(Node | string)} children
 */
export function el(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

/**
 * @param {string} tag
 * @param {Record<string, string | number>} [attributes]
 */
export function svg(tag, attributes = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** @param {string} id */
export const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** Writes `text` only where something else stands there, so that a refresh with no news changes nothing. */
/** @param {Element} element @param {string} text */
export function say(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
