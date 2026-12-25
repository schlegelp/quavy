/** Reads scanned pieces in the background, one after the other, because reading needs a lot of memory. */
import { useSyncExternalStore } from 'react';
import { engine } from '../modules/clefcatch-engine';
import { messageOf } from './dialogs';
import { allPieces, changePiece, finishScan, photosOf, type Piece } from './library';

/** The piece being read now, and how much of it is done, from 0 to 1. */
let current: { id: string; share: number } | null = null;
const listeners = new Set<() => void>();

function show(next: typeof current) {
    current = next;
    for (const listener of listeners) listener();
}

export function useReading() {
    return useSyncExternalStore(
        listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => current,
        () => current
    );
}

engine?.addListener('progress', ({ share }) => {
    if (current) show({ ...current, share });
});

/** If the app is closed or crashes during reading, it starts again next time, but not for ever. */
const MOST_TRIES = 2;

let isRunning = false;

/** Reads all pieces that are waiting, the oldest first. */
export async function readWaiting(): Promise<void> {
    if (isRunning || !engine) return;
    isRunning = true;
    try {
        for (;;) {
            const [next] = allPieces()
                .filter(p => p.unread && !p.unread.problem)
                .sort((a, b) => a.added.localeCompare(b.added));
            if (!next) return;
            // Once for the whole queue, because it cannot start again after the user has left the app.
            if (!current) engine.startWork();
            await read(next);
        }
    } finally {
        isRunning = false;
        show(null);
        engine.endWork();
    }
}

async function read({ id, title, unread, scan }: Piece) {
    const tries = unread!.tries + 1;
    if (tries > MOST_TRIES) {
        changePiece(id, { unread: { tries, problem: 'The app was closed before it had read all of the music.' } });
        return;
    }
    changePiece(id, { unread: { tries } });
    show({ id, share: 0 });
    try {
        const { musicXml, ...result } = await engine!.read(photosOf(id, scan!), title);
        finishScan(id, musicXml, result);
    } catch (error) {
        changePiece(id, { unread: { tries, problem: messageOf(error) } });
    }
}

export function readAgain(id: string): Promise<void> {
    changePiece(id, { unread: { tries: 0 } });
    return readWaiting();
}

/** Call this when a piece is deleted, so that the next one need not wait. */
export function stopReading(id: string) {
    if (current?.id === id) engine?.stop();
}
