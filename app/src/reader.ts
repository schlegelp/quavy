/** Reads scanned pieces in the background, one after the other, because reading needs a lot of memory. */
import { useSyncExternalStore } from 'react';
import { engine } from '../modules/clefcatch-engine';
import { messageOf, tell } from './dialogs';
import { allPieces, changePiece, finishScan, photosOf, type Piece } from './library';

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

/** If the app is closed or crashes during reading, it starts again next time, but not for ever. */
const MOST_TRIES = 2;

let isRunning = false;

/** The piece that has waited longest. */
const nextWaiting = () =>
    allPieces()
        .filter(p => p.unread && !p.unread.problem)
        .sort((a, b) => a.added.localeCompare(b.added))
        .at(0);

/** Reads all pieces that are waiting. This goes on after the screen that started it is closed, so it reports problems itself. */
export async function readWaiting(): Promise<void> {
    if (isRunning || !engine || !nextWaiting()) return;
    isRunning = true;
    try {
        // Once for the whole queue, because it cannot start again after the user has left the app.
        engine.startWork();
        for (let next = nextWaiting(); next; next = nextWaiting()) await read(next);
    } catch (error) {
        void tell('Could not read the music', messageOf(error));
    } finally {
        isRunning = false;
        show(null);
        engine.endWork();
    }
}

/** Never fails, so that the next piece gets its turn. */
async function read(piece: Piece) {
    const { id, title } = piece;
    const tries = piece.unread!.tries + 1;
    try {
        if (tries > MOST_TRIES) throw new Error('The app was closed before it had read all of the music.');
        changePiece(id, { unread: { tries } });
        show({ id, share: 0 });
        finishScan(id, await engine!.read(photosOf(piece), title));
    } catch (error) {
        try {
            changePiece(id, { unread: { tries, problem: messageOf(error) } });
        } catch {
            // The phone is full. The problem is shown anyway, and after a restart the piece is read again.
        }
    }
}

export async function readAgain(id: string): Promise<void> {
    try {
        changePiece(id, { unread: { tries: 0 } });
    } catch {
        // The phone is full. Reading reports it if that is still so at the end.
    }
    await readWaiting();
}

/** Call this when a piece is deleted, so that the next one need not wait. */
export function stopReading(id: string) {
    if (current?.id === id) engine?.stop();
}
