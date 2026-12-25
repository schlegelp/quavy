import { expect, it } from 'vitest';
import { looks } from '../src/looks';

/** How well a colour stands out from another one, from 1 to 21, as defined by the WCAG. */
function contrast(a: string, b: string) {
    const light = (hex: string) => {
        const [r, g, blue] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
    };
    const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
}

it.each(Object.entries(looks))('%s is easy to read', (_, c) => {
    for (const behind of [c.paper, c.panel, c.card]) {
        expect(contrast(c.text, behind)).toBeGreaterThan(7);
        for (const colour of [c.quiet, c.accent, c.danger]) expect(contrast(colour, behind), `${colour} on ${behind}`).toBeGreaterThan(4.5);
    }
    expect(contrast(c.onTint, c.tint)).toBeGreaterThan(4.5);
    // The text on this one is large and bold.
    expect(contrast(c.onFill, c.fill)).toBeGreaterThan(4);
    // Staff lines, and the note that alphaTab asks to keep visible.
    expect(contrast(c.staffLine, c.paper)).toBeGreaterThan(2.3);
});
