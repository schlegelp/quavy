/**
 * Groups of pieces with a name. Each piece knows its own collections, so they
 * survive if the list of names is lost. The list is only for empty ones.
 */
import { allPieces, changePiece, plain, usePieces } from './library';
import { storage } from './storage';
import { createStore } from './store';

const FILE = 'collections.json';
const listed = createStore<string[]>([]);

export async function loadCollections(): Promise<void> {
    try {
        const data = await storage.read(FILE);
        const names = data && JSON.parse(new TextDecoder().decode(data));
        if (Array.isArray(names)) listed.set(names.filter(name => typeof name === 'string'));
    } catch {
        // Damaged. Collections with pieces are still there.
    }
}

function list(names: string[]) {
    storage.write(FILE, JSON.stringify(names));
    listed.set(names);
}

export const allNames = () => [...new Set([...listed.get(), ...allPieces().flatMap(p => p.collections)])];

export function useCollections(): { name: string; count: number }[] {
    listed.use();
    const pieces = usePieces() ?? [];
    return allNames()
        .map(name => ({ name, count: pieces.filter(p => p.collections.includes(name)).length }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/** Returns the name to use, which is an existing one if they differ only in capitals, accents or spaces. */
export function addCollection(wanted: string): string {
    const name = wanted.trim().replace(/\s+/g, ' ');
    const known = allNames().find(n => plain(n) === plain(name));
    if (known) return known;
    list([...listed.get(), name]);
    return name;
}

export function putInCollection(id: string, name: string, isIn: boolean) {
    const others = allPieces().find(p => p.id === id)?.collections.filter(n => n !== name) ?? [];
    changePiece(id, { collections: isIn ? [...others, name] : others });
}

/** Returns the new name. If there is a collection with that name already, the two become one. */
export function renameCollection(name: string, wanted: string): string {
    const same = plain(wanted.trim()) === plain(name);
    const next = same ? wanted.trim() : addCollection(wanted);
    if (next === name) return name;
    for (const { id, collections } of allPieces()) {
        if (collections.includes(name)) changePiece(id, { collections: [...new Set(collections.map(n => (n === name ? next : n)))] });
    }
    list([...new Set(listed.get().map(n => (n === name ? next : n)))]);
    return next;
}

/** The pieces stay in the library. */
export function removeCollection(name: string) {
    for (const { id, collections } of allPieces()) if (collections.includes(name)) putInCollection(id, name, false);
    list(listed.get().filter(n => n !== name));
}
