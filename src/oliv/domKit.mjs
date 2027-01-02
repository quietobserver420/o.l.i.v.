/**
 * Shared pure-JS DOM factory for isolated O.L.I.V. HUD overlays (`src/oliv/`).
 *
 * Keeps O.L.I.V.'s vanilla ES Module UI controls (boot watchdog, crest menu,
 * mobile HUD triggers, GPS/Field Pins drawer) consistent and free of external
 * font-glyph dependencies while staying strictly inside `src/oliv/`.
 */

export const OLIV_ICON_SVGS = Object.freeze({
  search:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>',
  sparkle:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"></path><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"></path></svg>',
  tools:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a1.6 1.6 0 0 0 2.3 2.3l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.1 2.1-2.3-2.3z"></path></svg>',
  info: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="16" x2="12" y2="12"></line><circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none"></circle></svg>',
});

/**
 * Create a DOM element in `doc` with optional property/attribute assignment.
 *
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, unknown>} [props]
 * @returns {HTMLElement}
 */
export function createOlivNode(doc, tag, props = null, children = null) {
  const el = doc.createElement(tag);
  if (props && typeof props === 'object') {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null) continue;
      if (key === 'className') {
        el.className = String(val);
      } else if (key === 'textContent') {
        el.textContent = String(val);
      } else if (key === 'htmlFor') {
        el.setAttribute('for', String(val));
      } else if (key === 'id' || key === 'type' || key === 'value') {
        el[key] = val;
      } else {
        el.setAttribute(key, String(val));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        el.appendChild(doc.createTextNode(String(child)));
      } else {
        el.appendChild(child);
      }
    }
  }
  return el;
}

/**
 * Create an accessible inline SVG icon container without external Material font
 * ligature dependencies.
 *
 * @param {Document} doc
 * @param {'search'|'sparkle'|'tools'} iconKey
 * @param {string} [className]
 * @returns {HTMLSpanElement}
 */
export function createOlivIconSpan(doc, iconKey, className = 'oliv-svg-icon') {
  const span = doc.createElement('span');
  span.className = className;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = OLIV_ICON_SVGS[iconKey] || '';
  return span;
}
