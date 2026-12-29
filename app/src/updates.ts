/** Looks on GitHub for a newer version of the app, if the user allows it. Nothing else in the app goes online. */
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { SOURCE } from './credits';
import { ask } from './dialogs';
import { storage } from './storage';
import { createStore } from './store';

const LATEST = `${SOURCE.replace('https://github.com/', 'https://api.github.com/repos/')}/releases/latest`;
/** What the user opens in the browser. */
export const DOWNLOAD = `${SOURCE}/releases/latest`;
const DAY = 24 * 60 * 60 * 1000;
const PATIENCE = 15 * 1000;

/** Only the Android app is published there. */
export const canLookForUpdates = Platform.OS === 'android';

/** Neither file is part of a copy of the library. Each phone has its own choice. */
const file = 'updates';
const lastFile = 'updates-last';

type Choice = 'on' | 'off' | null;
const readChoice = (): Choice => {
    const text = storage.readTextNow(file);
    return text === 'on' || text === 'off' ? text : null;
};
/** Null until the user has answered. */
const choice = createStore<Choice>(readChoice());

interface Last {
    /** When we last learned the newest version. */
    at: number;
    /** The newest version then. */
    version: string;
    /** The user doesn't want to be told about this version again. */
    isHidden: boolean;
}
function readLast(): Last | null {
    try {
        const { at, version, isHidden } = JSON.parse(storage.readTextNow(lastFile) ?? 'null');
        return typeof at === 'number' && numbersOf(version) ? { at, version, isHidden: isHidden === true } : null;
    } catch {
        return null;
    }
}
const last = createStore<Last | null>(readLast());

function keepLast(next: Last) {
    last.set(next);
    try {
        storage.write(lastFile, JSON.stringify(next));
    } catch {
        // On a full phone, we look again at the next start.
    }
}

/** The three numbers of "0.1.2" or "v0.1.2". Null for anything else. */
function numbersOf(version: unknown): number[] | null {
    const match = typeof version === 'string' ? /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version) : null;
    return match && match.slice(1).map(Number);
}

export function isNewer(version: string, than: string): boolean {
    const a = numbersOf(version);
    const b = numbersOf(than);
    if (!a || !b) return false;
    const at = a.findIndex((n, i) => n !== b[i]);
    return at >= 0 && a[at] > b[at];
}

export const useLooksForUpdates = () => choice.use() === 'on';

/** The version that the user could get, or null. */
export function useUpdate(): Last | null {
    const isOn = useLooksForUpdates();
    const found = last.use();
    return isOn && found && isNewer(found.version, Constants.expoConfig?.version ?? '') ? found : null;
}

export function hideUpdate() {
    const found = last.get();
    if (found) keepLast({ ...found, isHidden: true });
}

export function chooseUpdates(isOn: boolean) {
    storage.write(file, isOn ? 'on' : 'off');
    choice.set(isOn ? 'on' : 'off');
    if (isOn) void lookForUpdate();
}

let isLooking = false;
/** When we last got any answer, also one of no use, such as that too many have asked. Not saved, so a new start of the app may ask again. */
let answered = 0;

/** At most once a day. Without a connection, it tries again the next time that the app is opened. */
export async function lookForUpdate(): Promise<void> {
    if (!canLookForUpdates || choice.get() !== 'on' || isLooking) return;
    // The clock of the phone may have been wrong before.
    if (Math.abs(Date.now() - Math.max(answered, last.get()?.at ?? 0)) < DAY) return;
    isLooking = true;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), PATIENCE);
    try {
        const answer = await fetch(LATEST, { signal: stop.signal, credentials: 'omit', headers: { Accept: 'application/vnd.github+json' } });
        answered = Date.now();
        if (!answer.ok) return;
        const version = (await answer.json())?.tag_name;
        // The user may have changed their mind meanwhile.
        if (!numbersOf(version) || choice.get() !== 'on') return;
        const plain = version.replace(/^v/, '');
        const known = last.get();
        keepLast({ at: Date.now(), version: plain, isHidden: !!known && known.version === plain && known.isHidden });
    } catch {
        // Not worth a message: the user didn't ask for it now.
    } finally {
        clearTimeout(timer);
        isLooking = false;
    }
}

let isAsking = false;

/** At the start of the app, which Android can do again while a question is open. The first time, it asks whether to look for updates. */
export async function startUpdates(): Promise<void> {
    if (!canLookForUpdates) return;
    if (choice.get() !== null) return lookForUpdate();
    if (isAsking) return;
    isAsking = true;
    const isOn = await ask(
        'Look for Updates?',
        'Let Quavy check for updates once a day. Requires Internet access. You can change this in the app settings at any time.',
        'Allow',
        { cancel: 'No, thanks' }
    );
    isAsking = false;
    try {
        chooseUpdates(isOn);
    } catch {
        // On a full phone, the question simply comes again.
    }
}
