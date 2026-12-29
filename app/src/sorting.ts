/** The order of the pieces in the library, and the groups they are in. */
import { composersOf } from './heading';
import { byTitle, compare, isNew, type Piece, plain } from './library';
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
    pieces: readonly Piece[];
}

/** Working them out takes a while, and the same ones are needed each time the list is sorted. */
const surnames = new Map<string, string>();

/** What can follow a surname: "Strauss II", "Dowland ca. 1600" or "Buxtehude BuxWV 149". */
const AFTER_SURNAME = /^(jr|sr|jun|sen|junior|senior|sohn|vater|père|fils|[ivx]+|c|ca|circa|fl|\p{L}{0,3}wv|\d.*)$/iu;

/** The name to sort by: "J. S. Bach" and "Bach, Johann Sebastian" are both under "Bach". Of several people, the first one counts. */
export function surnameOf(composer: string): string {
    let surname = surnames.get(composer);
    if (surname === undefined) {
        const [first = ''] = composersOf(composer).split(/\s*[,;&/|\n]\s*|\s+(?:[-–—+]|and|und|et|y|e)\s+/i);
        const words = first.split(/[\s.]+/).filter(word => /[\p{L}\p{N}]/u.test(word));
        while (words.length > 1 && AFTER_SURNAME.test(words.at(-1)!)) words.pop();
        surname = words.at(-1) ?? '';
        surnames.set(composer, surname);
    }
    return surname;
}

/** The first letter without its accent, or "#" for numbers. */
const letterOf = (text: string) => /^\p{L}/u.exec(plain(text))?.[0].toUpperCase() ?? '#';

/** First come the scans without a score and new pieces, the newest first, so that they are easy to find. Then it goes from A to Z, and pieces without a composer come last. */
export function groupPieces(pieces: readonly Piece[], sorting: Sorting): Group[] {
    const sorted = pieces
        .map(piece => {
            // Quotation marks and the like at the start don't count.
            const name = (sorting === 'title' ? piece.title : surnameOf(piece.composer)).replace(/^[^\p{L}\p{N}]+/u, '');
            const place = piece.unread ? 0 : isNew(piece) ? 1 : sorting === 'composer' && !name ? 3 : 2;
            return { piece, place, name: place < 2 ? '' : name, group: place < 2 ? 'New' : place === 3 ? 'No composer' : letterOf(name) };
        })
        .sort(
            (a, b) =>
                a.place - b.place ||
                (a.place < 2 ? compare(b.piece.added, a.piece.added) : 0) ||
                // Comparing is slow, and many pieces share a letter or a composer.
                (a.group === b.group ? 0 : compare(a.group, b.group)) ||
                (a.name === b.name ? 0 : compare(a.name, b.name)) ||
                byTitle(a.piece, b.piece)
        );
    const groups: { name: string; pieces: Piece[] }[] = [];
    for (const { piece, group } of sorted) {
        if (groups.at(-1)?.name !== group) groups.push({ name: group, pieces: [] });
        groups.at(-1)!.pieces.push(piece);
    }
    return groups;
}

/** In the same order, but without the groups. */
export const sortPieces = (pieces: readonly Piece[], sorting: Sorting): Piece[] => groupPieces(pieces, sorting).flatMap(group => group.pieces);
