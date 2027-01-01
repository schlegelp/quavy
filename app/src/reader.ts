/** Reads scanned pieces in the background, one after the other, because reading needs a lot of memory. */
import { hasStrings } from '@quavy/score-view/messages';
import { useSyncExternalStore } from 'react';
import { androidEngine, engine, type Heading, type Photo } from '../modules/quavy-engine';
import { checkPages } from '@quavy/score-view/musicxml';
import { replaceInOrders } from './collections';
import { attempt, messageOf, tell } from './dialogs';
import { namesIn, tempoMarkIn } from './heading';
import { createStore } from './store';
import { allPieces, changePiece, changeUntilClosed, changeScan, findPiece, finishScan, nameScan, photosOf, type Piece, removePiece } from './library';

interface Current {
    id: string;
    /** How much of it is done, from 0 to 1. */
    share: number;
    tries: number;
    /** Those from the scan screen, some of which may be read already. */
    pages: Ahead[];
    strings: boolean;
    /** It is about to start again for another instrument. */
    isStopped?: boolean;
}

/** The piece being read now. */
let current: Current | null = null;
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
export const shareRead = (id: string): number | null => (current?.id === id ? current.share : null);

export function useShareRead(id: string): number | null {
    const share = () => shareRead(id);
    return useSyncExternalStore(listen, share, share);
}

/** Unlike useShareRead, this does not render again with every bit of progress. */
export function useIsBeingRead(id: string): boolean {
    const isBeingRead = () => current?.id === id;
    return useSyncExternalStore(listen, isBeingRead, isBeingRead);
}

/** Never goes back: the engine starts from 0, but passes the pages that it knows in no time. */
function advance(share: number) {
    // The engine may have missed it, if it was only just beginning.
    if (current?.isStopped) engine?.stop();
    else if (current) show({ ...current, share: Math.max(current.share, share) });
}

engine?.addListener('progress', ({ share }) => advance(share));

/** An older scan that is only searched for its speed mark keeps its names. */
function takeHeading(id: string, json: string) {
    try {
        const heading = JSON.parse(json) as Heading;
        changeScan(id, { mark: tempoMarkIn(heading) });
        if (id !== looking) nameScan(id, namesIn(heading));
    } catch {
        // These are only a help. Reading goes on without them, and reports a full phone itself.
    }
}

engine?.addListener('heading', ({ json }) => {
    const id = current?.id ?? looking;
    if (id) takeHeading(id, json);
    // The music has been read long ago.
    if (looking) engine?.stop();
});

/** If the app is closed or crashes during reading, it starts again next time, but not for ever. */
const MOST_TRIES = 2;

let isAway = false;

/**
 * Tell this when the user leaves the app and comes back. Meanwhile the phone may close the app
 * just to free memory, so a reading that ends that way only counts as a quarter of a try. It does
 * count, because the photo may be the reason after all.
 */
export function setAway(away: boolean) {
    isAway = away;
    if (current && findPiece(current.id)?.unread) mark(current.id, triesNow(current.tries));
}

const triesNow = (tries: number) => ({ tries: isAway ? tries - 0.75 : tries });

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
 * "added" is the piece that was just made from the pages on the scan screen.
 */
export async function readWaiting(added?: string): Promise<void> {
    if (added && wanted.length) {
        scanned.set(added, wanted);
        // At once, because other pieces may come first.
        const heading = known(wanted[0])?.heading;
        if (heading) takeHeading(added, heading);
    }
    const isWaiting = !!nextWaiting();
    // Android may have ended it in the background, and this is also called when the user comes back.
    if (ahead) engine?.startWork();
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
            endWorkUnlessAhead();
            if (!(await lookForMark(old))) break;
        }
    } catch (error) {
        void tell('Could not read the music', messageOf(error));
    } finally {
        isRunning = false;
        scanned.clear();
        forgetPages();
        show(null);
        endWorkUnlessAhead();
        void goOnAhead();
    }
}

// --------------------------------------------------------------- Reading ahead

/** What the scan screen shows about a page. */
export type PageState = 'reading' | 'fine' | 'unclear' | 'empty';

interface Ahead {
    photo: Photo;
    strings: boolean;
    isFirst: boolean;
}

/** The pages on the scan screen. */
let wanted: Ahead[] = [];
/** The pages from the scan screen of each new piece, until all pieces have been read. */
const scanned = new Map<string, Ahead[]>();
let ahead: Ahead | null = null;
/** How much of that page has been read, from 0 to 1. */
let shareAhead = 0;
let aheadEnds: Promise<void> = Promise.resolve();
type PageOnly = Omit<Ahead, 'isFirst'>;
const isSamePage = (a: PageOnly, b: PageOnly) => a.photo.uri === b.photo.uri && a.photo.turns === b.photo.turns && a.strings === b.strings;
const isWanted = (page: Ahead) => wanted.some(p => isSamePage(p, page));

interface PageRead extends Ahead {
    /** Missing if reading has failed. */
    state?: PageState;
    /** How much of it the engine still knows when the piece is read: 1, or 0 if something failed. */
    share?: number;
    /** The text above the music as JSON, if this was the first page. */
    heading?: string;
}

const pageStates = createStore<readonly PageRead[]>([]);
const known = (page: PageOnly) => pageStates.get().find(p => isSamePage(p, page));
const changeKnown = (page: PageOnly, changes: Partial<PageRead>) => pageStates.set(pageStates.get().map(p => (isSamePage(p, page) ? { ...p, ...changes } : p)));
/** The text above the music is only read on the first page, so another page that becomes the first one is not done yet. */
const isRead = (page: Ahead) => pageStates.get().some(p => p.state !== 'reading' && isSamePage(p, page) && (p.isFirst || !page.isFirst));

/** How much of this page has been read ahead, from 0 to 1. */
const shareOfPage = (page: Ahead) => (ahead && isSamePage(ahead, page) ? shareAhead : (known(page)?.share ?? 0));
/** The same for a piece with these pages. */
const shareOf = (pages: Ahead[]) => pages.reduce((sum, page) => sum + shareOfPage(page), 0) / (pages.length || 1);

androidEngine?.addListener('progressAhead', ({ share }) => {
    shareAhead = share;
    // The engine may have missed the stop, if it was only just beginning.
    if (ahead && ahead === givenUp) engine?.stop();
    // This may go back, when a page has to be read again.
    if (current?.pages.length) show({ ...current, share: shareOf(current.pages) });
});

androidEngine?.addListener('headingAhead', ({ json }) => {
    const page = ahead;
    if (!page) return;
    changeKnown(page, { heading: json });
    for (const [id, [first]] of scanned) if (isSamePage(first, page)) takeHeading(id, json);
});

/** Undefined for a page that still waits or that could not be read, and on phones that don't read ahead. */
export const usePageStates = () => {
    const states = pageStates.use();
    return (photo: Photo, strings: boolean) => states.find(p => isSamePage(p, { photo, strings }))?.state;
};

/** The next page to read ahead, if this phone does that. */
const nextAhead = () => (androidEngine?.canReadAhead() ? wanted.find(p => !isRead(p)) : undefined);

/** Once ended, it could not start again while the user is in the camera. */
function endWorkUnlessAhead() {
    if (!ahead && !nextAhead()) engine?.endWork();
}

/** The page whose reading was stopped, because the user had changed something. */
let givenUp: Ahead | null = null;

/**
 * Tell this which pages are on the scan screen, whenever they change, and that there are none when the
 * user leaves it. They are read one by one while others are being photographed. The engine remembers
 * them, so that the piece takes less time later. Nothing depends on it.
 */
export function readAhead(photos: Photo[], strings: boolean) {
    wanted = photos.map((photo, i) => ({ photo, strings, isFirst: i === 0 }));
    // When a piece is being read, that includes this page.
    if (ahead && !isRunning && !isWanted(ahead)) {
        givenUp = ahead;
        engine?.stop();
    }
    void goOnAhead();
}

async function goOnAhead() {
    if (!androidEngine || ahead) return;
    const next = () => (isRunning ? undefined : nextAhead());
    if (!next()) return;
    // The camera is another app, so this has to go on in the background. It also keeps Android from closing the app meanwhile.
    androidEngine.startWork();
    for (let page = next(); page; page = next()) {
        ahead = page;
        shareAhead = 0;
        aheadEnds = readPageAhead(page);
        await aheadEnds;
        ahead = null;
        givenUp = null;
    }
    if (!isRunning) androidEngine.endWork();
    forgetPages();
}

/** Once nobody asks for them. The engine still knows them. */
function forgetPages() {
    if (!wanted.length && !scanned.size && !ahead) pageStates.set([]);
}

/** Never fails. */
async function readPageAhead(page: Ahead) {
    const { photo, strings, isFirst } = page;
    const others = () => pageStates.get().filter(p => !isSamePage(p, page));
    pageStates.set([...others(), { ...page, state: 'reading' }]);
    let state: PageState | undefined;
    try {
        const xml = await androidEngine!.readAhead(photo, `Page ${wanted.indexOf(page) + 1}`, strings, isFirst);
        const { unclear, empty } = checkPages(xml, 1);
        state = empty.length ? 'empty' : unclear.length ? 'unclear' : 'fine';
    } catch {
        // Mostly the user has removed or turned the page, and may have changed it back since. Any other problem comes up again when the piece is read.
        if (page === givenUp || !isWanted(page)) return pageStates.set(others());
    }
    changeKnown(page, { state, share: state && shareAhead });
}

/** Scans from before speed marks were read. The oldest also do not know which way up their photos are, so nothing was found on them. */
const isUnmarked = ({ scan, unread }: Piece) => !unread && scan?.seconds !== undefined && (scan.mark === undefined || !scan.turns) && (scan.searches ?? 0) < MOST_TRIES;

/** The piece whose first photo is read once more, only for its speed mark. */
let looking: string | null = null;

/** Takes some seconds, because the reading is stopped after the text above the first staff. Returns false if the phone is full. */
async function lookForMark({ id, title, instrument, scan }: Piece): Promise<boolean> {
    looking = id;
    try {
        changeScan(id, { searches: (scan!.searches ?? 0) + 1 });
        if (!scan!.turns) {
            const turns: number[] = [];
            for (const { uri } of photosOf(findPiece(id)!)) turns.push((await engine!.isSideways(uri).catch(() => false)) ? 3 : 0);
            changeScan(id, { turns });
        }
        await aheadEnds;
        const piece = findPiece(id);
        // It ends with an error when it is stopped, and also if there is something wrong with the photo.
        if (piece) await engine!.read(photosOf(piece).slice(0, 1), title, hasStrings(instrument)).catch(() => {});
        if (findPiece(id)?.scan?.mark === undefined) changeScan(id, { mark: '' });
        return true;
    } catch {
        return false;
    } finally {
        looking = null;
    }
}

/** Never fails, so that the next piece gets its turn. */
async function read(piece: Piece) {
    // The reading before may have been stopped, and this one was not.
    if (current?.isStopped) show(null);
    const { id, title } = piece;
    const tries = piece.unread!.tries + 1;
    const strings = hasStrings(piece.instrument);
    /** The user can choose another instrument meanwhile, and even change it back. Then the photos are read once more. */
    const isOutdated = () => {
        const now = findPiece(id);
        return !!now && (!!current?.isStopped || hasStrings(now.instrument) !== strings);
    };
    try {
        if (tries > MOST_TRIES) throw new Error('The app was closed before it had read all of the music.');
        changePiece(id, { unread: triesNow(tries) });
        // With another instrument, the pages are read again.
        const pages = (scanned.get(id) ?? []).filter(p => p.strings === strings);
        show({ id, share: shareOf(pages), tries, pages, strings });
        // The page that is being read ahead mostly belongs to this piece.
        await aheadEnds;
        const now = findPiece(id);
        if (!now) return;
        if (isOutdated()) return mark(id, { tries: 0 });
        // It may have got its title meanwhile.
        const reading = await engine!.read(photosOf(piece), now.title, strings);
        if (isOutdated()) mark(id, { tries: 0 });
        else {
            const replaces = findPiece(id)?.replaces;
            finishScan(id, reading);
            if (replaces && findPiece(id)) replaceOld(replaces, id);
        }
    } catch (error) {
        if (isOutdated()) mark(id, { tries: 0 });
        else if (piece.scan?.seconds !== undefined) {
            mark(id, undefined);
            void tell('Could not read the photos again', `${messageOf(error)}\n\n“${title}” stays as it was.`);
        } else mark(id, { tries, problem: messageOf(error) });
    }
}

/** The earlier scan goes only now, so that it is still there if the new photos cannot be read. */
function replaceOld(id: string, by: string) {
    if (!findPiece(id)) return;
    attempt('Could not delete the earlier scan', () => removePiece(id));
    attempt('Could not keep the place in the collections', () => replaceInOrders(id, by));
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

/** Call this when the instrument of a piece may have changed. If that needs another reading, the one that is going on ends now. */
export function checkInstrument(id: string) {
    const piece = findPiece(id);
    if (!piece || current?.id !== id || current.isStopped || hasStrings(piece.instrument) === current.strings) return;
    // A page being read ahead may be for another piece.
    const page = ahead;
    const isOurs = !page || current.pages.some(p => isSamePage(p, page));
    show({ ...current, share: 0, pages: [], isStopped: true });
    if (!isOurs) return;
    givenUp = page;
    engine?.stop();
}

/** Call this when a piece is deleted, so that the next one need not wait. */
export function stopReading(id: string) {
    if ((current?.id ?? looking) === id) engine?.stop();
}
