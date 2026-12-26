import { expect, it } from 'vitest';
import { isPdf, MOST_PAGES, pagesIn } from '../src/pdf';

it('reads which pages of a PDF are wanted', () => {
    expect(pagesIn('12-14', 100)).toEqual([12, 13, 14]);
    expect(pagesIn(' 3 – 4, 9;1  2 ', 100)).toEqual([3, 4, 9, 1, 2]);
    // Each page only once.
    expect(pagesIn('5, 4-6', 6)).toEqual([5, 4, 6]);
    expect(pagesIn(`1-${MOST_PAGES}`, 100)).toHaveLength(MOST_PAGES);
});

it('refuses pages that are not there, and anything else', () => {
    for (const text of ['', ' , ', '0', '7', '5-7', '4-2', '1-', '-3', '1-2-3', 'all', '1.5']) expect(pagesIn(text, 6), text).toBeNull();
    expect(pagesIn(`1-${MOST_PAGES + 1}`, 100)).toBeNull();
    expect(pagesIn('1-99999999999', 100)).toBeNull();
});

it('knows a PDF by its type or its name', () => {
    expect(isPdf({ name: 'Minuet', mimeType: 'application/pdf' })).toBe(true);
    expect(isPdf({ name: 'Minuet.PDF', mimeType: 'application/octet-stream' })).toBe(true);
    expect(isPdf({ name: 'pdf.mxl' })).toBe(false);
});
