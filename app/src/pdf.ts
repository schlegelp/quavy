/** Choosing the pages of a PDF. */

/** Up to this many are added without asking. More are probably a book with several pieces. */
export const FEW_PAGES = 8;
/** For one choice. Each page stays in memory while the piece is read. */
export const MOST_PAGES = 20;

export const isPdf = ({ name, mimeType }: { name: string; mimeType?: string }) => mimeType === 'application/pdf' || /\.pdf$/i.test(name);

/** The pages in a text such as "12-14, 20", in that order. Null if it means anything else, or pages that are not there. */
export function pagesIn(text: string, count: number): number[] | null {
    const pages = new Set<number>();
    // Phones may turn a hyphen into a dash.
    for (const range of text.replace(/\s*[-‐‑–—]\s*/g, '-').split(/[\s,;]+/).filter(Boolean)) {
        const [, first, last = first] = /^(\d+)(?:-(\d+))?$/.exec(range) ?? [];
        if (!first || Number(first) < 1 || Number(last) < Number(first) || Number(last) > count) return null;
        for (let page = Number(first); page <= Number(last); page++) pages.add(page);
    }
    return pages.size > 0 && pages.size <= MOST_PAGES ? [...pages] : null;
}
