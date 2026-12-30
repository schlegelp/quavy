/** Saves the whole library as one file, and adds the pieces from such a file. */
import { defaultSettings, type PlaySettings } from '@quavy/score-view/messages';
import { looks, type LookChoice } from '@quavy/score-view/looks';
import * as DocumentPicker from 'expo-document-picker';
import { androidEngine, engine, iphoneEngine } from '../modules/quavy-engine';
import { addLists, listAll, piecesIn, removeCollection } from './collections';
import { messageOf, tell } from './dialogs';
import { addFolders, allPieces, type Details, findPiece, loadLibrary, type Piece, removePiece } from './library';
import { readWaiting } from './reader';
import { reminders } from './reminders';
import { choosePlaysRepeats } from './repeats';
import { storage } from './storage';
import { createStore } from './store';
import { chooseLook } from './theme';

/** Where a copy is unpacked, next to the library. */
const INCOMING = 'incoming';

export const canCopy = !!engine;

type Task = 'save' | 'add';
const task = createStore<Task | null>(null);
/** What is being done now. It goes on when the user leaves the screen. */
export const useCopying = task.use;

/** Asks for a file. Nothing is locked meanwhile, because Android may never answer if another app comes in between. */
async function choose<T>(ask: () => Promise<T>): Promise<T | null> {
    try {
        return await ask();
    } catch (error) {
        await tell('Could not choose a file', messageOf(error));
        return null;
    }
}

/** Only one at a time, because they use the same files. */
async function alone(name: Task, problem: string, action: () => Promise<void>): Promise<void> {
    if (task.get()) return;
    task.set(name);
    try {
        await action();
    } catch (error) {
        await tell(problem, messageOf(error));
    } finally {
        task.set(null);
    }
}

const save = (write: () => Promise<boolean>) =>
    alone('save', 'Could not save the copy', async () => {
        if (await write()) await tell('Copy saved', 'It has all your pieces with their photos, collections and settings.');
    });

export async function saveLibrary(): Promise<void> {
    const name = `Quavy library ${new Date().toISOString().slice(0, 10)}.zip`;
    // iPhones ask for the place when the copy is ready, Android before.
    if (iphoneEngine) return save(() => iphoneEngine!.saveLibrary(name));
    const place = await choose(() => androidEngine!.askWhereToSave(name));
    if (place) await save(() => androidEngine!.saveLibrary(place).then(() => true));
}

/** Lets the user choose a copy and adds what is not in the library yet. */
export async function addFromCopy(): Promise<void> {
    const file = await choose(async () => (await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: false })).assets?.[0].uri);
    if (file) await alone('add', 'Could not add the pieces', async () => {
        await engine!.unpackLibrary(file, INCOMING).finally(() => storage.removePicked(file));
        const { added, known } = await addIncoming();
        const pieces = (n: number) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
        await tell('Pieces added', `${pieces(added)} added.${known ? ` ${pieces(known)} ${known === 1 ? 'was' : 'were'} in your library already and stayed as ${known === 1 ? 'it was' : 'they were'}.` : ''}`);
    });
}

const readJson = async (path: string): Promise<any> => {
    try {
        const data = await storage.read(path);
        return data && JSON.parse(new TextDecoder().decode(data));
    } catch {
        return null;
    }
};

/** Exported for tests. */
export async function addIncoming(): Promise<{ added: number; known: number }> {
    let added = 0;
    let known = 0;
    try {
        // Pieces that are not known yet would be replaced.
        await loadLibrary();
        const from = `${INCOMING}/library`;
        const found = new Map(await Promise.all(storage.folders(from).map(async id => [id, checkDetails(await readJson(`${from}/${id}/details.json`))] as const)));
        const names = [...found.values()].flatMap(d => (d ? [nameOf(d)] : []));
        // The examples come with every new app. Those of the copy take their place, and those that were deleted there stay away.
        const hadExamples = storage.readTextNow(`${INCOMING}/examples-added`) !== null;
        const examples = hadExamples ? allPieces().filter(p => isUntouchedExample(p) && !found.has(p.id) && (names.includes(nameOf(p)) || !p.lastOpened)) : [];
        const own = new Set(allPieces().filter(p => !examples.includes(p) && !found.has(p.id)).flatMap(p => p.collections));
        const fresh = new Map([...found].filter(([id]) => !findPiece(id)));
        known = found.size - fresh.size;
        added = await addFolders(from, fresh);
        // Only now, so that nothing is missing if the phone is full.
        for (const { id } of examples) removePiece(id);
        if (examples.length && !piecesIn('Examples').length) removeCollection('Examples');
        addLists(await readJson(`${INCOMING}/collections.json`), own);
        listAll();
        takeSettings();
    } finally {
        storage.removeFolder(INCOMING);
    }
    void readWaiting();
    return { added, known };
}

const nameOf = ({ title, composer }: Pick<Details, 'title' | 'composer'>) => `${title}\n${composer}`;

const isUntouchedExample = (p: Piece) => p.collections.join() === 'Examples' && !p.favourite && !p.settings && !p.corrected;

/** What the user has chosen in this app counts more. */
function takeSettings() {
    const incoming = (name: string) => (storage.readTextNow(name) === null ? storage.readTextNow(`${INCOMING}/${name}`) : null);
    const look = incoming('look');
    if (look && (look === 'auto' || look in looks)) chooseLook(look as LookChoice);
    const repeats = incoming('repeats');
    if (repeats) choosePlaysRepeats(repeats !== 'skip');
    const { seen } = reminders.share;
    if (incoming(seen)) storage.write(seen, 'yes');
}

// ------------------------------------------------ Details from elsewhere

const isText = (value: unknown): value is string => typeof value === 'string';
const date = (value: unknown) => (isText(value) && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined);
const number = (value: unknown, least: number, most: number) => (typeof value === 'number' && value >= least && value <= most ? value : undefined);
/** Has to name every field, also those that may be missing. Otherwise a new one could be forgotten here, and would get lost. */
type Every<T> = { [K in keyof Required<T>]: T[K] };
const texts = (value: unknown) => (Array.isArray(value) ? value.filter(isText) : []);

/** Takes only what the app knows, because the file may be damaged or changed. Null if there is no title. */
export function checkDetails(raw: any): Details | null {
    if (!raw || !isText(raw.title)) return null;
    const { scan, unread } = raw;
    const photos = number(scan?.photos, 1, 999);
    const details: Every<Details> = {
        title: raw.title,
        composer: isText(raw.composer) ? raw.composer : '',
        instrument: raw.instrument === 'guitar' || raw.instrument === 'ukulele' ? raw.instrument : 'piano',
        // Before there were collections, pieces had tags.
        collections: texts(raw.collections ?? raw.tags),
        added: date(raw.added) ?? new Date().toISOString(),
        automatic: Array.isArray(raw.automatic) ? raw.automatic.filter((n: unknown) => n === 'title' || n === 'composer') : undefined,
        favourite: raw.favourite === true || undefined,
        lastOpened: date(raw.lastOpened),
        corrected: raw.corrected === true || undefined,
        // It may name a piece of this phone, which must not be deleted because of a copy.
        replaces: undefined,
        // It is drawn again when a piece is opened.
        thumbnail: undefined,
        settings: raw.settings ? checkSettings(raw.settings) : undefined,
        scan: photos ? checkScan(scan, Math.floor(photos)) : undefined,
        unread: photos && unread ? { tries: number(unread.tries, 0, 100) ?? 0, problem: isText(unread.problem) ? unread.problem : undefined } : undefined
    };
    return details;
}

const pages = (value: unknown, count: number) => (Array.isArray(value) ? value.filter(page => Number.isInteger(page) && number(page, 1, count)) : undefined);

const checkScan = (raw: any, photos: number): Every<NonNullable<Details['scan']>> => ({
    photos,
    seconds: number(raw.seconds, 0, 1e6),
    peakMemoryMb: number(raw.peakMemoryMb, 0, 1e6),
    turns: Array.isArray(raw.turns) ? raw.turns.map((t: unknown) => Math.floor(number(t, 0, 3) ?? 0)) : undefined,
    mark: isText(raw.mark) ? raw.mark : undefined,
    searches: number(raw.searches, 0, 1000),
    unclear: pages(raw.unclear, photos),
    empty: pages(raw.empty, photos)
});

function checkSettings(raw: any): Every<PlaySettings> {
    const one = <T extends string>(value: unknown, ...choices: T[]) => choices.find(c => c === value);
    const yes = (value: unknown) => (typeof value === 'boolean' ? value : undefined);
    const { zoom, sound, metronome, countIn } = defaultSettings;
    return {
        tempo: number(raw.tempo, 20, 300) ?? null,
        layout: one(raw.layout, 'auto', 'ribbon', 'lines', 'scroll') ?? 'auto',
        staves: one(raw.staves, 'both', 'notes', 'tablature'),
        strings: one(raw.strings, 'nylon', 'steel'),
        melody: yes(raw.melody),
        repeats: yes(raw.repeats),
        waits: yes(raw.waits),
        hand: one(raw.hand, 'right', 'left'),
        lyrics: yes(raw.lyrics),
        zoom: { ribbon: number(raw.zoom?.ribbon, 0.1, 5) ?? zoom.ribbon, lines: number(raw.zoom?.lines, 0.1, 5) ?? zoom.lines },
        sound: yes(raw.sound) ?? sound,
        metronome: yes(raw.metronome) ?? metronome,
        countIn: yes(raw.countIn) ?? countIn
    };
}
