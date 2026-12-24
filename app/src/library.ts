/**
 * The user's pieces. Each one is a folder with score.mxl (the master copy) and
 * details.json. All details are kept in memory, which is fast enough for a
 * personal library, so there is no database to keep in step with the folders.
 */
import type { PlaySettings } from '@clefcatch/score-view/messages';
import { readHeader, readMusicXml, writeMxl } from '@clefcatch/score-view/musicxml';
import { useSyncExternalStore } from 'react';
import { storage } from './storage';

export interface Details {
    title: string;
    composer: string;
    tags: string[];
    added: string;
    lastOpened?: string;
    settings?: PlaySettings;
    /** For pieces read from photos. */
    scan?: {
        photos: number;
        seconds: number;
        peakMemoryMb: number;
        /** Quarter turns that make each photo upright. Missing in scans from before corrections were possible. */
        turns?: number[];
    };
    /** True once the user has corrected the score. The first version is then kept next to it. */
    corrected?: boolean;
}

export interface Piece extends Details {
    id: string;
}

/** Null until the library has been read. */
let pieces: Piece[] | null = null;
const listeners = new Set<() => void>();

function set(next: Piece[]) {
    pieces = next;
    for (const listener of listeners) listener();
}

export function usePieces(): Piece[] | null {
    return useSyncExternalStore(
        listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => pieces,
        () => pieces
    );
}

export const usePiece = (id: string) => usePieces()?.find(p => p.id === id);

export const hasPieces = () => !!pieces?.length;

const folder = (id: string) => `library/${id}`;
const text = (data: Uint8Array) => new TextDecoder().decode(data);

function save({ id, ...details }: Piece) {
    storage.write(`${folder(id)}/details.json`, JSON.stringify(details, null, 2));
}

let loading: Promise<void> | null = null;

export function loadLibrary(): Promise<void> {
    loading ??= Promise.all(storage.folders('library').map(readPiece)).then(found => {
        set([...(pieces ?? []), ...found.filter(p => p !== null)]);
    });
    return loading;
}

async function readPiece(id: string): Promise<Piece | null> {
    try {
        const data = await storage.read(`${folder(id)}/details.json`);
        const details = data && JSON.parse(text(data));
        if (typeof details?.title === 'string') return { composer: '', tags: [], added: '', ...details, id };
    } catch {
        // Fall through: the score itself still has the title and composer.
    }
    try {
        const corrected = !!(await storage.read(`${folder(id)}/original.mxl`));
        const piece: Piece = { id, ...describe(await readScore(id), 'Untitled'), tags: [], added: new Date().toISOString(), corrected };
        save(piece);
        return piece;
    } catch {
        return null;
    }
}

function describe(xml: string, fallback: string) {
    const { title, composer } = readHeader(xml);
    return { title: title || fallback, composer };
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function create(id: string, xml: string, details: Omit<Details, 'added'>): Piece {
    const piece: Piece = { id, ...details, added: new Date().toISOString() };
    storage.write(`${folder(id)}/score.mxl`, writeMxl(xml));
    save(piece);
    set([...(pieces ?? []), piece]);
    return piece;
}

/** Adds a MusicXML file of any kind. Throws a readable error if it is not a score. */
export function addPiece(data: Uint8Array, fileName: string, tags: string[] = []): Piece {
    const xml = readMusicXml(data);
    const name = fileName.replace(/\.(mxl|musicxml|xml)$/i, '').replace(/_+/g, ' ').trim();
    return create(newId(), xml, { ...describe(xml, name || 'Untitled'), tags });
}

/** Adds a piece that was read from photos, and keeps the photos with it. */
export async function addScan(xml: string, title: string, photos: string[], scan: Details['scan']): Promise<Piece> {
    const id = newId();
    try {
        for (const [i, uri] of photos.entries()) await storage.copyIn(uri, `${folder(id)}/photo-${i + 1}.jpg`);
        return create(id, xml, { title, composer: '', tags: [], scan });
    } catch (error) {
        storage.removeFolder(folder(id));
        throw error;
    }
}

export function changePiece(id: string, changes: Partial<Details>) {
    const piece = pieces?.find(p => p.id === id);
    if (!piece) return;
    const changed = { ...piece, ...changes };
    save(changed);
    set(pieces!.map(p => (p.id === id ? changed : p)));
}

export function removePiece(id: string) {
    storage.removeFolder(folder(id));
    set((pieces ?? []).filter(p => p.id !== id));
}

async function readFile(id: string): Promise<Uint8Array> {
    const data = await storage.read(`${folder(id)}/score.mxl`);
    if (!data) throw new Error('The score file is missing.');
    return data;
}

/** The compressed file, as it is shared. */
export const readScoreFile = (id: string) => inTurn(() => readFile(id));

export const readScore = async (id: string) => readMusicXml(await readScoreFile(id));

/** Saving and reading scores happens one after the other, so that nobody sees or keeps an outdated one. */
let last: Promise<unknown> = Promise.resolve();

function inTurn<T>(action: () => Promise<T>): Promise<T> {
    const result = last.then(action);
    last = result.catch(() => {});
    return result;
}

/** Saves a corrected score. The first time, the uncorrected one is kept as original.mxl. */
export const saveScore = (id: string, xml: string) =>
    inTurn(async () => {
        const piece = pieces?.find(p => p.id === id);
        if (!piece) return;
        if (!piece.corrected) {
            const original = `${folder(id)}/original.mxl`;
            if (!(await storage.read(original))) storage.write(original, await readFile(id));
            changePiece(id, { corrected: true });
        }
        storage.write(`${folder(id)}/score.mxl`, writeMxl(xml));
    });

/** Goes back to the score as it was before any corrections. */
export const restoreOriginal = (id: string) =>
    inTurn(async () => {
        const original = await storage.read(`${folder(id)}/original.mxl`);
        if (!original) throw new Error('The original version is missing.');
        storage.write(`${folder(id)}/score.mxl`, original);
        changePiece(id, { corrected: false });
    });

/** A photo of a scanned piece as a data URL, counted from 1. Null if it is missing. */
export async function readPhoto(id: string, page: number): Promise<string | null> {
    const data = await storage.readBase64(`${folder(id)}/photo-${page}.jpg`);
    // Photos keep whatever format the phone made. The view finds out by itself.
    return data && `data:image/jpeg;base64,${data}`;
}

const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Pieces that contain every word of the search, most recently used first. */
export function search(all: Piece[], query: string): Piece[] {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const recent = (p: Piece) => p.lastOpened ?? p.added;
    return all
        .filter(p => {
            const content = plain([p.title, p.composer, ...p.tags].join(' '));
            return words.every(word => content.includes(word));
        })
        .sort((a, b) => recent(b).localeCompare(recent(a)) || a.title.localeCompare(b.title));
}

/** A file name that every system accepts. */
export function fileNameFor(title: string): string {
    const safe = title.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80).trim();
    return `${safe || 'Score'}.mxl`;
}
