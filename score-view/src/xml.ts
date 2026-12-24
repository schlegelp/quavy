/** Finding and making XML elements, and reading a MusicXML score. */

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

/** Reads a score as its parts, each with its bars. */
export function parseScore(source: string): { doc: Document; parts: Element[]; bars: Element[][] } {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (all(doc.documentElement, 'parsererror').length || doc.documentElement.tagName === 'parsererror') throw new Error('This file is not valid XML.');
    if (doc.documentElement.tagName !== 'score-partwise') throw new Error('This is not a MusicXML score (score-partwise).');
    const parts = children(doc.documentElement, 'part');
    const bars = parts.map(p => children(p, 'measure'));
    if (!bars[0]?.length) throw new Error('This score has no bars.');
    return { doc, parts, bars };
}
