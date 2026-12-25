/** Reads scanned pieces in the background, one after the other, because reading needs a lot of memory. */
import { hasStrings } from '@clefcatch/score-view/messages';
import { useSyncExternalStore } from 'react';
import { engine, type Heading } from '../modules/clefcatch-engine';
import { messageOf, tell } from './dialogs';
import { namesIn, tempoMarkIn } from './heading';
import { allPieces, changePiece, changeUntilClosed, finishScan, markScan, nameScan, photosOf, type Piece } from './library';

/** The piece being read now, and how much of it is done, from 0 to 1. */
let current: { id: string; share: number } | null = null;
const listeners = new Set<() => void>();

function show(next: typeof current) {
    current = next;
    for (const listener of listeners) listener();
}

function listen(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** How much of this piece has been read, from 0 to 1. Null if it is not being read now. */
export function useShareRead(id: string): number | null {
    const share = () => (current?.id === id ? current.share : null);
    return useSyncExternalStore(listen, share, share);
}

engine?.addListener('progress', ({ share }) => {
    if (current) show({ ...current, share });
});

engine?.addListener('heading', ({ json }) => {
    try {
        const heading = JSON.parse(json) as Heading;
        const id = current?.id ?? looking;
        if (id) markScan(id, tempoMarkIn(heading));
        if (current) nameScan(current.id, namesIn(heading));
    } catch {
        // These are only a help. Reading goes on without them, and reports a full phone itself.
    }
    // The music has been read long ago.
    if (looking) engine?.stop();
});

/** If the app is closed or crashes during reading, it starts again next time, but not for ever. */
const MOST_TRIES = 2;

let isRunning = false;

/** The piece that has waited longest. */
const nextWaiting = () =>
    allPieces()
        .filter(p => p.unread && !p.unread.problem)
        .sort((a, b) => a.added.localeCompare(b.added))
        .at(0);

/**
 * Reads all pieces that are waiting. This goes on after the screen that started
 * it is closed, so it reports problems itself. It may be called at any time.
 */
export async function readWaiting(): Promise<void> {
    const isWaiting = !!nextWaiting();
    if (!engine || !(isWaiting || allPieces().some(isUnmarked))) return;
    // For the whole queue, because it cannot start after the user has left the app.
    // Android may have ended it since the queue began, so ask again each time.
    if (isWaiting) engine.startWork();
    if (isRunning) return;
    isRunning = true;
    try {
        for (;;) {
            for (let next = nextWaiting(); next; next = nextWaiting()) await read(next);
            const old = allPieces().find(isUnmarked);
            if (!old) break;
            // This needs no notification, and can wait if the user leaves the app.
            show(null);
            engine.endWork();
            if (!(await lookForMark(old))) break;
        }
    } catch (error) {
        void tell('Could not read the music', messageOf(error));
    } finally {
        isRunning = false;
        show(null);
        engine.endWork();
    }
}

/** Scans from before speed marks were read. */
const isUnmarked = ({ scan, unread }: Piece) => !unread && scan?.seconds !== undefined && scan.mark === undefined;

/** The piece whose first photo is read once more, only for its speed mark. */
let looking: string | null = null;

/** Takes some seconds, because the reading is stopped after the text above the first staff. Returns false if the phone is full. */
async function lookForMark(piece: Piece): Promise<boolean> {
    const { id, title, instrument } = piece;
    try {
        // First, so that it happens only once, even if the app is closed meanwhile.
        markScan(id, '');
    } catch {
        return false;
    }
    looking = id;
    await engine!.read(photosOf(piece).slice(0, 1), title, hasStrings(instrument)).catch(() => {});
    looking = null;
    return true;
}

/** Never fails, so that the next piece gets its turn. */
async function read(piece: Piece) {
    const { id, title } = piece;
    const tries = piece.unread!.tries + 1;
    const strings = hasStrings(piece.instrument);
    /** The user can choose another instrument meanwhile. Then the photos are read once more. */
    const isOutdated = () => {
        const now = allPieces().find(p => p.id === id);
        return !!now && hasStrings(now.instrument) !== strings;
    };
    try {
        if (tries > MOST_TRIES) throw new Error('The app was closed before it had read all of the music.');
        changePiece(id, { unread: { tries } });
        show({ id, share: 0 });
        const reading = await engine!.read(photosOf(piece), title, strings);
        if (isOutdated()) mark(id, { tries: 0 });
        else finishScan(id, reading);
    } catch (error) {
        if (isOutdated()) mark(id, { tries: 0 });
        else if (piece.scan?.seconds !== undefined) {
            mark(id, undefined);
            void tell('Could not read the photos again', `${messageOf(error)}\n\n“${title}” stays as it was.`);
        } else mark(id, { tries, problem: messageOf(error) });
    }
}

/** Works on a full phone too. Then the piece is simply read again after a restart. */
function mark(id: string, unread: Piece['unread']) {
    try {
        changePiece(id, { unread });
    } catch {
        changeUntilClosed(id, { unread });
    }
}

export function readAgain(id: string): Promise<void> {
    mark(id, { tries: 0 });
    return readWaiting();
}

/** Call this when a piece is deleted, so that the next one need not wait. */
export function stopReading(id: string) {
    if ((current?.id ?? looking) === id) engine?.stop();
}
