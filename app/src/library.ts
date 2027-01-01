/**
 * The user's pieces. Each one is a folder with details.json and score.mxl (the
 * master copy). Scans also have their photos, and get their score once it has
 * been read. All details are kept in memory, which is fast enough for a
 * personal library, so there is no database to keep in step with the folders.
 */
import { hasStrings, type Instrument, type PlaySettings, THUMBNAIL } from '@quavy/score-view/messages';
import { checkPages, nameStrums, readHeader, readInstrument, readMusicXml, writeMxl } from '@quavy/score-view/musicxml';
import type { Photo, Reading } from '../modules/quavy-engine';
import type { Names } from './heading';
import { storage } from './storage';
import { createStore } from './store';

export interface Details {
    title: string;
    composer: string;
    /** Those of the two that the app chose for a scan. Reading the photos again may change them, but never what the user has typed. */
    automatic?: (keyof Names)[];
    instrument: Instrument;
    /** Names of the collections that this piece is in. */
    collections: string[];
    favourite?: boolean;
    added: string;
    lastOpened?: string;
    settings?: PlaySettings;
    /** For pieces read from photos. */
    scan?: {
        photos: number;
        /** Missing until the music has been read. */
        seconds?: number;
        peakMemoryMb?: number;
        /** Quarter turns that make each photo upright. Missing in scans from before corrections were possible. */
        turns?: number[];
        /** How fast to play it, as printed above the first staff: "Andante". Empty if there is nothing, and missing in scans from before this was read. */
        mark?: string;
        /** How often an older scan was searched for it. */
        searches?: number;
        /** Pages that were hard to read, counted from 1. */
        unclear?: number[];
        /** Pages without notes, such as a cover. */
        empty?: number[];
    };
    /** Only while the music has not been read from the photos yet. There is no score then. */
    unread?: {
        /** How often reading was started. */
        tries: number;
        /** Why it failed. Without a problem, the piece is waiting or being read. */
        problem?: string;
    };
    /** For a scan that was made again with other photos: the piece that it takes the place of once it has been read. See keep(). */
    replaces?: string;
    /** How the piece begins, as a small picture for its card. Missing until it has been drawn. */
    thumbnail?: {
        /** A data URL, or empty if there are no notes. */
        picture: string;
        /** From THUMBNAIL. */
        drawing: number;
    };
    /** True once the user has corrected the score. The first version is then kept next to it. */
    corrected?: boolean;
}

export interface Piece extends Details {
    id: string;
}

const instruments: Instrument[] = ['piano', 'guitar', 'ukulele'];

/** Null until the library has been read. */
const pieces = createStore<Piece[] | null>(null);

export const usePieces = pieces.use;

export const usePiece = (id: string) => usePieces()?.find(p => p.id === id);

export const allPieces = (): readonly Piece[] => pieces.get() ?? [];

/** Whether better photos would help more than corrections. */
export const isUnclear = ({ scan, unread, corrected }: Piece) => !!scan?.unclear?.length && !unread && !corrected;

/** Whether the user should hear about pages without notes. Mostly these are covers, so this does not come up again after the first playing. */
export const hasEmptyPages = ({ scan, unread, corrected, lastOpened }: Piece) => !!scan?.empty?.length && !unread && !corrected && !lastOpened;

export const findPiece = (id: string) => allPieces().find(p => p.id === id);

const folder = (id: string) => `library/${id}`;
const photoPath = (id: string, page: number) => `${folder(id)}/photo-${page}.jpg`;
const text = (data: Uint8Array) => new TextDecoder().decode(data);

function save({ id, ...details }: Piece) {
    storage.write(`${folder(id)}/details.json`, JSON.stringify(details, null, 2));
}

const scorePath = (id: string) => `${folder(id)}/score.mxl`;
/** How often what a small picture shows has changed since the app started. */
const versions = new Map<string, number>();
export const versionOf = (id: string) => versions.get(id) ?? 0;
const newVersion = (id: string) => versions.set(id, versionOf(id) + 1);

/** Also drops the small picture, which shows the old score. */
function writeScore(id: string, mxl: Uint8Array) {
    newVersion(id);
    // First, so that the old one cannot stay if the phone is full.
    if (findPiece(id)?.thumbnail !== undefined) setThumbnail(id, undefined);
    storage.write(scorePath(id), mxl);
}

/** Not with changePiece(), because the user has not done anything with this piece. */
function setThumbnail(id: string, thumbnail: Details['thumbnail']) {
    const piece = findPiece(id)!;
    changeUntilClosed(id, { thumbnail });
    save({ ...piece, thumbnail });
}

let loading: Promise<void> | null = null;

export function loadLibrary(): Promise<void> {
    loading ??= Promise.all(storage.folders('library').map(readPiece)).then(found => {
        pieces.set([...allPieces(), ...found.filter(p => p !== null)]);
    });
    return loading;
}

async function readPiece(id: string): Promise<Piece | null> {
    try {
        const data = await storage.read(`${folder(id)}/details.json`);
        // Before there were collections, pieces had tags.
        const { tags = [], ...details } = data ? JSON.parse(text(data)) : {};
        if (details.thumbnail?.drawing !== THUMBNAIL.drawing) delete details.thumbnail;
        if (typeof details.title === 'string') return { composer: '', instrument: 'piano', collections: tags, added: '', ...details, id };
    } catch {
        // Fall through: the score itself still has the title and composer.
    }
    try {
        const corrected = !!(await storage.read(`${folder(id)}/original.mxl`));
        const piece: Piece = { id, ...describe(await readScore(id), 'Untitled'), collections: [], added: new Date().toISOString(), corrected };
        save(piece);
        return piece;
    } catch {
        return null;
    }
}

/** Moves folders of pieces from elsewhere into the library. "found" has their details by their ids, or null to make new ones from the score. Returns how many could be read. */
export async function addFolders(from: string, found: Map<string, Details | null>): Promise<number> {
    const moved: string[] = [];
    const added: Piece[] = [];
    try {
        for (const [id, details] of found) {
            const file = `${from}/${id}/details.json`;
            if (details) storage.write(file, JSON.stringify(details, null, 2));
            else storage.removeFile(file);
            // Left over from a piece that could not be read.
            storage.removeFolder(folder(id));
            storage.moveFolder(`${from}/${id}`, folder(id));
            moved.push(id);
        }
    } finally {
        // Also those that came before an error. All at once, because the lists on the screen are sorted again each time.
        added.push(...(await Promise.all(moved.map(readPiece))).filter(p => p !== null));
        pieces.set([...allPieces().filter(p => !moved.includes(p.id)), ...added]);
    }
    return added.length;
}

function describe(xml: string, fallback: string) {
    const { title, composer } = readHeader(xml);
    return { title: title || fallback, composer, instrument: readInstrument(xml) ?? ('piano' as const) };
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function create(id: string, details: Omit<Details, 'added'>): Piece {
    const piece: Piece = { id, ...details, added: new Date().toISOString() };
    save(piece);
    pieces.set([...allPieces(), piece]);
    return piece;
}

export interface Score extends Pick<Details, 'title' | 'composer' | 'instrument' | 'settings'> {
    mxl: Uint8Array;
}

/** Adds a score that the app has made from another piece. */
export const addVersion = (of: Piece, title: string, instrument: Instrument, xml: string, settings: PlaySettings): Piece =>
    addScore({ title, composer: of.composer, instrument, mxl: writeMxl(xml), settings }, of.collections);

/** Opens a MusicXML file of any kind. Throws a readable error if it is not a score. */
export function openScore(data: Uint8Array, fileName: string): Score {
    const xml = readMusicXml(data);
    const name = fileName.replace(/\.(mxl|musicxml|xml)$/i, '').replace(/_+/g, ' ').trim();
    // Packed at once, because this takes longest and there may be many.
    return { mxl: writeMxl(xml), ...describe(xml, name || 'Untitled') };
}

export function addScore({ mxl, ...details }: Score, collections: string[] = []): Piece {
    const id = newId();
    try {
        writeScore(id, mxl);
        return create(id, { ...details, collections });
    } catch (error) {
        // Otherwise a piece that was reported as failed would turn up after a restart.
        storage.removeFolder(folder(id));
        throw error;
    }
}

export const addPiece = (data: Uint8Array, fileName: string, collections?: string[]) => addScore(openScore(data, fileName), collections);

/** Adds a piece that is still to be read from these photos, and keeps the photos with it. Title and composer are read too if they are missing. */
export async function addScan(photos: Photo[], details: Partial<Names> & Pick<Details, 'instrument' | 'collections' | 'favourite' | 'settings' | 'replaces'>): Promise<Piece> {
    const id = newId();
    try {
        for (const [i, { uri }] of photos.entries()) await storage.copyIn(uri, photoPath(id, i + 1));
        const now = new Date().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
        const automatic = (['title', 'composer'] as const).filter(name => details[name] === undefined);
        const piece = create(id, { ...details, title: details.title ?? `Scan of ${now}`, composer: details.composer ?? '', automatic, scan: { photos: photos.length, turns: photos.map(p => p.turns) }, unread: { tries: 0 } });
        storage.clearPicked();
        return piece;
    } catch (error) {
        storage.removeFolder(folder(id));
        throw error;
    }
}

/** Fills in what was found on the page. What the user has typed always stays, also an empty composer. */
export function nameScan(id: string, names: Names) {
    const { automatic = [] } = findPiece(id) ?? {};
    const found = automatic.filter(name => names[name]);
    if (found.length) changePiece(id, { ...Object.fromEntries(found.map(name => [name, names[name]])), automatic });
}

/** For what is found out about a scan after it was added. */
export function changeScan(id: string, changes: Partial<NonNullable<Details['scan']>>) {
    const scan = findPiece(id)?.scan;
    if (scan) changePiece(id, { scan: { ...scan, ...changes } });
}

/** Most people play the same instrument as last time. */
export const lastInstrument = (): Instrument =>
    allPieces()
        .filter(p => p.scan)
        .sort((a, b) => compare(b.added, a.added))
        .at(0)?.instrument ?? 'piano';

/** Adds the score to a scanned piece, unless the user has deleted the piece meanwhile. */
export function finishScan(id: string, { musicXml, ...result }: Reading) {
    const piece = findPiece(id);
    if (!piece?.scan) return;
    // From an earlier reading of the same photos.
    storage.removeFile(`${folder(id)}/original.mxl`);
    writeScore(id, writeMxl(hasStrings(piece.instrument) ? nameStrums(musicXml, piece.instrument) : musicXml));
    changePiece(id, { scan: { mark: '', ...piece.scan, ...result, ...checkPages(musicXml, piece.scan.photos) }, unread: undefined, corrected: undefined, replaces: undefined });
}

export function changePiece(id: string, changes: Partial<Details>) {
    const piece = findPiece(id);
    if (!piece) return;
    keep(id);
    // The picture is another one, such as tablature for a guitar.
    if (changes.instrument && changes.instrument !== piece.instrument) {
        newVersion(id);
        changes = { thumbnail: undefined, ...changes };
    }
    changes = { automatic: piece.automatic?.filter(name => !(name in changes)), ...changes };
    save({ ...piece, ...changes });
    changeUntilClosed(id, changes);
}

/** The user is doing something with this piece, so it stays even if it is being scanned again. */
export function keep(id: string) {
    for (const { id: other, replaces } of allPieces()) {
        if (replaces !== id) continue;
        try {
            changePiece(other, { replaces: undefined });
        } catch {
            changeUntilClosed(other, { replaces: undefined });
        }
    }
}

/** Changes what the app shows without saving it, for when the phone is full. */
export function changeUntilClosed(id: string, changes: Partial<Details>) {
    pieces.set(allPieces().map(p => (p.id === id ? { ...p, ...changes } : p)));
}

export function removePiece(id: string) {
    storage.removeFolder(folder(id));
    pieces.set(allPieces().filter(p => p.id !== id));
}

async function readFile(id: string): Promise<Uint8Array> {
    const data = await storage.read(scorePath(id));
    if (!data) throw new Error('The score file is missing.');
    return data;
}

/** The compressed file, as it is shared. */
export const readScoreFile = (id: string) => inTurn(() => readFile(id));

export const readScore = async (id: string) => readMusicXml(await readScoreFile(id));

/** For screens that can be the first one to open. */
export const loadScore = (id: string) => loadLibrary().then(() => readScore(id));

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
        const piece = findPiece(id);
        if (!piece) return;
        if (!piece.corrected) {
            const original = `${folder(id)}/original.mxl`;
            if (!(await storage.read(original))) storage.write(original, await readFile(id));
            changePiece(id, { corrected: true });
        }
        writeScore(id, writeMxl(xml));
    });

/** Keeps the picture of a piece, unless its score has changed since this version. Pieces that are no longer among the recently played ones lose theirs, to save space. */
export function saveThumbnail(id: string, version: number, picture: string) {
    if (!findPiece(id) || versionOf(id) !== version) return;
    setThumbnail(id, { picture, drawing: THUMBNAIL.drawing });
    const recent = piecesWithCards();
    for (const piece of allPieces()) if (piece.thumbnail !== undefined && !recent.includes(piece)) setThumbnail(piece.id, undefined);
}

/** Goes back to the score as it was before any corrections. */
export const restoreOriginal = (id: string) =>
    inTurn(async () => {
        const original = await storage.read(`${folder(id)}/original.mxl`);
        if (!original) throw new Error('The original version is missing.');
        writeScore(id, original);
        changePiece(id, { corrected: false });
    });

export const photosOf = ({ id, scan }: Piece): Photo[] =>
    Array.from({ length: scan?.photos ?? 0 }, (_, i) => ({ uri: storage.uri(photoPath(id, i + 1)), turns: scan?.turns?.[i] ?? 0 }));

/** A photo of a scanned piece as a data URL, counted from 1. Null if it is missing. */
export async function readPhoto(id: string, page: number): Promise<string | null> {
    const data = await storage.readBase64(photoPath(id, page));
    // Photos keep whatever format the phone made. The view finds out by itself.
    return data && `data:image/jpeg;base64,${data}`;
}

/** For comparing: without accents and capitals. */
export const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Much faster than comparing with localeCompare each time. */
export const { compare } = new Intl.Collator(undefined, { numeric: true });

const DAY = 24 * 60 * 60 * 1000;

/** Added in the last three days and not opened yet. */
export const isNew = (piece: Piece) => !piece.unread && !piece.lastOpened && Date.now() - Date.parse(piece.added) < 3 * DAY;

/** For sorting: quotation marks and the like at the start don't count. */
export const withoutMarks = (text: string) => text.replace(/^[^\p{L}\p{N}]+/u, '');

export const byTitle = (a: Piece, b: Piece) => compare(withoutMarks(a.title), withoutMarks(b.title));

/** Pieces that contain every word of the search, in their title, composer or collections. They keep their order. */
export function search(all: readonly Piece[], query: string): Piece[] {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return all.filter(p => {
        const content = plain([p.title, p.composer, ...p.collections].join(' '));
        return words.every(word => content.includes(word));
    });
}

export const recentlyPlayed = (all: readonly Piece[]): Piece[] =>
    all
        .filter(p => p.lastOpened)
        .sort((a, b) => compare(b.lastOpened!, a.lastOpened!))
        .slice(0, 10);

/** All that can be on a card under "Recently played", also when the library shows only one instrument. The latest ones come first. */
export function piecesWithCards(): Piece[] {
    const all = allPieces();
    return [...new Set([all, ...instruments.map(i => all.filter(p => p.instrument === i))].flatMap(recentlyPlayed))];
}

/** A name for a file that every system accepts, without its ending. */
export function safeName(title: string): string {
    const safe = title.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80).trim();
    return safe || 'Score';
}

export const fileNameFor = (title: string) => `${safeName(title)}.mxl`;
