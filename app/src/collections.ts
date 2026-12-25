/**
 * Groups of pieces with a name. Each piece knows its own collections, so they
 * survive if the list of collections is lost. The list is for empty ones, and
 * for the order of the pieces.
 */
import { allPieces, changePiece, inOrder, type Piece, plain, usePieces } from './library';
import { storage } from './storage';
import { createStore } from './store';

interface Listed {
    name: string;
    /** The ids of the pieces as the user has arranged them. Without this, they go from A to Z. */
    order?: string[];
}

const FILE = 'collections.json';
const listed = createStore<Listed[]>([]);

export async function loadCollections(): Promise<void> {
    try {
        const data = await storage.read(FILE);
        const found: unknown = data && JSON.parse(new TextDecoder().decode(data));
        // At first the list had only names.
        if (Array.isArray(found)) listed.set(found.map(c => (typeof c === 'string' ? { name: c } : c)).filter(c => typeof c?.name === 'string'));
    } catch {
        // Damaged. Collections with pieces are still there.
    }
}

function list(next: Listed[]) {
    storage.write(FILE, JSON.stringify(next));
    listed.set(next);
}

const orderOf = (name: string) => listed.get().find(c => c.name === name)?.order;

export const allNames = () => [...new Set([...listed.get().map(c => c.name), ...allPieces().flatMap(p => p.collections)])];

export function useCollections(): { name: string; count: number }[] {
    listed.use();
    const pieces = usePieces() ?? [];
    return allNames()
        .map(name => ({ name, count: pieces.filter(p => p.collections.includes(name)).length }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

export function piecesIn(name: string): Piece[] {
    const pieces = inOrder(allPieces().filter(p => p.collections.includes(name)));
    const order = orderOf(name);
    if (!order) return pieces;
    // Pieces that are not in the order yet come last.
    const place = (p: Piece) => (order.includes(p.id) ? order.indexOf(p.id) : order.length);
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

/** In an arranged collection, a new piece comes last. */
export function putInCollection(id: string, name: string, isIn: boolean) {
    const others = allPieces().find(p => p.id === id)?.collections.filter(n => n !== name) ?? [];
    changePiece(id, { collections: isIn ? [...others, name] : others });
    const order = orderOf(name)?.filter(other => other !== id);
    if (order) arrange(name, isIn ? [...order, id] : order);
}

/** Returns the new name. If there is a collection with that name already, the two become one, in the order of that one. */
export function renameCollection(name: string, wanted: string): string {
    const same = plain(wanted.trim()) === plain(name);
    const next = same ? wanted.trim() : addCollection(wanted);
    if (next === name) return name;
    const order = orderOf(next) ?? (piecesIn(next).length ? undefined : orderOf(name));
    for (const { id, collections } of allPieces()) {
        if (collections.includes(name)) changePiece(id, { collections: [...new Set(collections.map(n => (n === name ? next : n)))] });
    }
    list([...listed.get().filter(c => c.name !== name && c.name !== next), { name: next, order }]);
    return next;
}

/** The pieces stay in the library. */
export function removeCollection(name: string) {
    for (const { id, collections } of allPieces()) if (collections.includes(name)) changePiece(id, { collections: collections.filter(n => n !== name) });
    list(listed.get().filter(c => c.name !== name));
}
