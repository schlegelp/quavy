/** Saves the whole library as one file, and adds the pieces from such a file. */
import { defaultSettings, type PlaySettings } from '@quavy/score-view/messages';
import { looks, type LookChoice } from '@quavy/score-view/looks';
import * as DocumentPicker from 'expo-document-picker';
import { engine } from '../modules/quavy-engine';
import { addLists, listAll, piecesIn, removeCollection } from './collections';
import { messageOf, tell } from './dialogs';
import { addFolder, allPieces, type Details, findPiece, type Piece, removePiece } from './library';
import { readWaiting } from './reader';
import { choosePlaysRepeats } from './repeats';
import { storage } from './storage';
import { chooseLook } from './theme';

/** Where a copy is unpacked, next to the library. */
const INCOMING = 'incoming';

export const canCopy = !!engine;

export async function saveLibrary(): Promise<void> {
    try {
        const name = `Quavy library ${new Date().toISOString().slice(0, 10)}.zip`;
        if (await engine!.saveLibrary(name)) await tell('Copy saved', 'It has all your pieces with their photos, collections and settings.');
    } catch (error) {
        await tell('Could not save the copy', messageOf(error));
    }
}

/** Lets the user choose a copy and adds what is not in the library yet. */
export async function addFromCopy(): Promise<void> {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: false });
    if (picked.canceled) return;
    try {
        await engine!.unpackLibrary(picked.assets[0].uri, INCOMING);
        const { added, known } = await addIncoming();
        const pieces = (n: number) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
        await tell('Pieces added', `${pieces(added)} added.${known ? ` ${pieces(known)} ${known === 1 ? 'was' : 'were'} in your library already and stayed as ${known === 1 ? 'it was' : 'they were'}.` : ''}`);
    } catch (error) {
        await tell('Could not add the pieces', messageOf(error));
    }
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
        const ids = storage.folders(`${INCOMING}/library`);
        const found = new Map<string, Details | null>();
        for (const id of ids) found.set(id, checkDetails(await readJson(`${INCOMING}/library/${id}/details.json`)));
        const names = [...found.values()].flatMap(d => (d ? [nameOf(d)] : []));
        // The examples come with every new app. Those of the copy take their place, and those that were deleted there stay away.
        const hadExamples = storage.readTextNow(`${INCOMING}/examples-added`) !== null;
        const examples = hadExamples ? allPieces().filter(p => isUntouchedExample(p) && !found.has(p.id) && (names.includes(nameOf(p)) || !p.lastOpened)) : [];
        for (const [id, details] of found) {
            if (findPiece(id)) {
                known++;
                continue;
            }
            const from = `${INCOMING}/library/${id}`;
            // Without details, the library makes new ones from the score.
            if (details) storage.write(`${from}/details.json`, JSON.stringify(details, null, 2));
            else storage.removeFile(`${from}/details.json`);
            // Left over from a piece that could not be read.
            storage.removeFolder(`library/${id}`);
            storage.moveFolder(from, `library/${id}`);
            await addFolder(id);
            if (findPiece(id)) added++;
        }
        // Only now, so that nothing is missing if the phone is full.
        for (const { id } of examples) removePiece(id);
        if (examples.length && !piecesIn('Examples').length) removeCollection('Examples');
        addLists(await readJson(`${INCOMING}/collections.json`));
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
    if (incoming('share-reminder-seen')) storage.write('share-reminder-seen', 'yes');
}

// ------------------------------------------------ Details from elsewhere

const isText = (value: unknown): value is string => typeof value === 'string';
const date = (value: unknown) => (isText(value) && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined);
const number = (value: unknown, least: number, most: number) => (typeof value === 'number' && value >= least && value <= most ? value : undefined);
const texts = (value: unknown) => (Array.isArray(value) ? value.filter(isText) : []);

/** Takes only what the app knows, because the file may be damaged or changed. Null if there is no title. */
export function checkDetails(raw: any): Details | null {
    if (!raw || !isText(raw.title)) return null;
    const { scan, unread } = raw;
    const photos = number(scan?.photos, 1, 999);
    const details: Details = {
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
        settings: raw.settings ? checkSettings(raw.settings) : undefined
    };
    if (photos)
        details.scan = {
            photos: Math.floor(photos),
            seconds: number(scan.seconds, 0, 1e6),
            peakMemoryMb: number(scan.peakMemoryMb, 0, 1e6),
            turns: Array.isArray(scan.turns) ? scan.turns.map((t: unknown) => Math.floor(number(t, 0, 3) ?? 0)) : undefined,
            mark: isText(scan.mark) ? scan.mark : undefined,
            searches: number(scan.searches, 0, 1000)
        };
    if (photos && unread) details.unread = { tries: number(unread.tries, 0, 100) ?? 0, problem: isText(unread.problem) ? unread.problem : undefined };
    return details;
}

function checkSettings(raw: any): PlaySettings {
    const one = <T extends string>(value: unknown, ...choices: T[]) => choices.find(c => c === value);
    const yes = (value: unknown) => (typeof value === 'boolean' ? value : undefined);
    const { zoom, sound, metronome, countIn } = defaultSettings;
    return {
        tempo: number(raw.tempo, 20, 300) ?? null,
        layout: one(raw.layout, 'auto', 'ribbon', 'lines') ?? 'auto',
        staves: one(raw.staves, 'both', 'notes', 'tablature'),
        strings: one(raw.strings, 'nylon', 'steel'),
        melody: yes(raw.melody),
        repeats: yes(raw.repeats),
        zoom: { ribbon: number(raw.zoom?.ribbon, 0.1, 5) ?? zoom.ribbon, lines: number(raw.zoom?.lines, 0.1, 5) ?? zoom.lines },
        sound: yes(raw.sound) ?? sound,
        metronome: yes(raw.metronome) ?? metronome,
        countIn: yes(raw.countIn) ?? countIn
    };
}
