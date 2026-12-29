/** The order of the pieces in the library, and the groups they are in. */
import { compare, isNew, type Piece, plain } from './library';
import { storage } from './storage';
import { createStore } from './store';

export type Sorting = 'title' | 'composer';

const file = 'sorting';
const choice = createStore<Sorting>(storage.readTextNow(file) === 'composer' ? 'composer' : 'title');

export const useSorting = () => choice.use();

export function chooseSorting(sorting: Sorting) {
    storage.write(file, sorting);
    choice.set(sorting);
}

/** Pieces that belong together in the list, such as all under one letter. */
export interface Group {
    name: string;
    pieces: Piece[];
}

/** The name to sort by: "J. S. Bach" and "Bach, Johann Sebastian" are both under "Bach". Of several people, the first one counts. */
export function surnameOf(composer: string): string {
    const [first] = composer
        .replace(/\(.*?\)/g, ' ')
        .replace(/^.*\bby\b/i, '')
        .split(/[,;&/\n]|\s(?:and|und|et|y)\s/i)
        .map(name => name.trim())
        .filter(Boolean);
    const words = (first ?? '').split(/[\s.]+/).filter(Boolean);
    while (words.length > 1 && /^(jr|sr|[ivx]+|[\d–-]+)$/i.test(words.at(-1)!)) words.pop();
    return words.at(-1) ?? '';
}

/** The first letter without its accent, or "#" for numbers. */
const letterOf = (text: string) => /^\p{L}/u.exec(plain(text))?.[0].toUpperCase() ?? '#';

/** First come the scans without a score and new pieces, the newest first, so that they are easy to find. Then it goes from A to Z, and pieces without a composer come last. */
export function groupPieces(pieces: readonly Piece[], sorting: Sorting): Group[] {
    const sorted = pieces
        .map(piece => {
            const isFresh = !!piece.unread || isNew(piece);
            // Quotation marks and the like at the start don't count.
            const name = isFresh ? '' : (sorting === 'title' ? piece.title : surnameOf(piece.composer)).replace(/^[^\p{L}\p{N}]+/u, '');
            const isUnknown = !isFresh && sorting === 'composer' && !name;
            return {
                piece,
                name,
                place: piece.unread ? 0 : isFresh ? 1 : isUnknown ? 3 : 2,
                group: isFresh ? 'New' : isUnknown ? 'No composer' : letterOf(name)
            };
        })
        .sort(
            (a, b) =>
                a.place - b.place ||
                (a.place < 2 ? compare(b.piece.added, a.piece.added) : 0) ||
                compare(a.group, b.group) ||
                compare(a.name, b.name) ||
                compare(a.piece.title, b.piece.title)
        );
    const groups: Group[] = [];
    for (const { piece, group } of sorted) {
        if (groups.at(-1)?.name !== group) groups.push({ name: group, pieces: [] });
        groups.at(-1)!.pieces.push(piece);
    }
    return groups;
}
