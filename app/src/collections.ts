/**
 * Groups of pieces with a name. Each piece knows its own collections, so they
 * survive if the list of collections is lost. The list is for empty ones, and
 * for the order of the pieces.
 */
import { allPieces, byTitle, changePiece, findPiece, type Piece, plain, usePieces } from './library';
import { storage } from './storage';
import { createStore } from './store';

interface Listed {
    name: string;
    /** The ids of the pieces as the user has arranged them. Without this, they go from A to Z. */
    order?: string[];
}

const FILE = 'collections.json';
const listed = createStore<Listed[]>([]);
/** False if there is a list that could not be read. */
let isLoaded = false;

export async function loadCollections(): Promise<void> {
    try {
        const data = await storage.read(FILE);
        const found: unknown = data && JSON.parse(new TextDecoder().decode(data));
        // At first the list had only names.
        if (Array.isArray(found)) listed.set(found.map(c => (typeof c === 'string' ? { name: c } : c)).filter(c => typeof c?.name === 'string'));
        isLoaded = true;
    } catch {
        // Damaged. Collections with pieces are still there.
    }
}

/** Adds the collections of another library. Those named in "own" keep their order, which is from A to Z if there is none. */
export function addLists(found: unknown, own: Set<string>) {
    if (!Array.isArray(found)) return;
    const next = [...listed.get()];
    for (const entry of found) {
        const { name, order } = typeof entry === 'string' ? { name: entry, order: undefined } : (entry ?? {});
        if (typeof name !== 'string' || !name.trim()) continue;
        const ids = Array.isArray(order) && !own.has(name) ? order.filter(id => typeof id === 'string') : undefined;
        const known = next.findIndex(c => c.name === name);
        if (known < 0) next.push({ name, order: ids });
        else next[known] = { name, order: next[known].order ?? ids };
    }
    list(next);
}

function list(next: Listed[]) {
    storage.write(FILE, JSON.stringify(next));
    listed.set(next);
}

const orderOf = (name: string) => listed.get().find(c => c.name === name)?.order;

export const allNames = () => [...new Set([...listed.get().map(c => c.name), ...allPieces().flatMap(p => p.collections)])];

/** Also lists the names that only pieces know, such as old tags. Otherwise such a collection would go with its last piece. */
export function listAll() {
    // Perhaps it can be read next time, so don't write over it.
    if (!isLoaded) return;
    const known = listed.get().map(c => c.name);
    const missing = allNames().filter(name => !known.includes(name));
    if (!missing.length) return;
    try {
        list([...listed.get(), ...missing.map(name => ({ name }))]);
    } catch {
        // The phone is full. There is another chance at the next start.
    }
}

export function useCollections(): { name: string; count: number }[] {
    listed.use();
    const pieces = usePieces() ?? [];
    return allNames()
        .map(name => ({ name, count: pieces.filter(p => p.collections.includes(name)).length }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

export function piecesIn(name: string): Piece[] {
    const pieces = allPieces().filter(p => p.collections.includes(name)).sort(byTitle);
    const order = orderOf(name);
    if (!order) return pieces;
    const places = new Map(order.map((id, i) => [id, i]));
    // Pieces that are not in the order yet come last.
    const place = (p: Piece) => places.get(p.id) ?? order.length;
    return pieces.sort((a, b) => place(a) - place(b));
}

export function useCollection(name: string): { pieces: Piece[]; isArranged: boolean } {
    listed.use();
    usePieces();
    return { pieces: piecesIn(name), isArranged: !!orderOf(name) };
}

/** Keeps the pieces in this order, or from A to Z if there is none. */
export function arrange(name: string, order?: string[]) {
    list([...listed.get().filter(c => c.name !== name), { name, order }]);
}

/** Returns the name to use, which is an existing one if they differ only in capitals, accents or spaces. */
export function addCollection(wanted: string): string {
    const name = wanted.trim().replace(/\s+/g, ' ');
    const known = allNames().find(n => plain(n) === plain(name));
    if (known) return known;
    list([...listed.get(), { name }]);
    return name;
}

/** The order is left alone: a new piece comes last by itself, and one that comes back finds its old place. */
export function putInCollection(id: string, name: string, isIn: boolean) {
    const others = findPiece(id)?.collections.filter(n => n !== name) ?? [];
    changePiece(id, { collections: isIn ? [...others, name] : others });
}

/** For a scan that was made again: the new piece gets the place of the old one. */
export function replaceInOrders(id: string, by: string) {
    if (!listed.get().some(c => c.order?.includes(id))) return;
    list(listed.get().map(c => ({ ...c, order: c.order?.map(other => (other === id ? by : other)) })));
}

/** Returns the new name. If there is a collection with that name already, the two become one, in the order of that one. */
export function renameCollection(name: string, wanted: string): string {
    const same = plain(wanted.trim()) === plain(name);
    const next = same ? wanted.trim() : addCollection(wanted);
    if (next === name) return name;
    const order = orderOf(next) ?? (piecesIn(next).length ? undefined : orderOf(name));
    // First, so that nothing is lost if a full phone stops this halfway.
    list([...listed.get().filter(c => c.name !== next), { name: next, order }]);
    for (const { id, collections } of piecesIn(name)) changePiece(id, { collections: [...new Set(collections.map(n => (n === name ? next : n)))] });
    list(listed.get().filter(c => c.name !== name));
    return next;
}

/** The pieces stay in the library. */
export function removeCollection(name: string) {
    for (const { id, collections } of piecesIn(name)) changePiece(id, { collections: collections.filter(n => n !== name) });
    list(listed.get().filter(c => c.name !== name));
}
