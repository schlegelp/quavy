/** Finding and making XML elements. */

/** The first child with this name. A plain loop, because this runs thousands of times after each correction. */
export function child(el: Element, name: string): Element | null {
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.tagName === name) return c;
    return null;
}
export const children = (el: Element, name: string) => [...el.children].filter(c => c.tagName === name);
/** All elements with this name, at any depth. */
export const all = (el: Element, name: string) => [...el.getElementsByTagName(name)];
export const textOf = (el: Element, name: string) => child(el, name)?.textContent?.trim() ?? '';

export function make(parent: Element, name: string, text = ''): Element {
    const el = parent.ownerDocument.createElementNS(null, name);
    if (text) el.textContent = text;
    return el;
}
