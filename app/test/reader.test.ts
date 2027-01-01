import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Photo } from '../modules/quavy-engine';

const xml = '<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>';
const result = { musicXml: xml, seconds: 30, peakMemoryMb: 500 };

let storage: typeof import('../src/storage.web').storage;
let library: typeof import('../src/library');
let reader: typeof import('../src/reader');
/** The readings that were started, each with its end in the hands of the test. */
let started: { photos: Photo[]; strings: boolean; done(): void; fail(message: string): void }[];
/** What the app does when the engine reports something. */
const listeners: Record<string, (event: unknown) => void> = {};
const startWork = vi.fn();
const endWork = vi.fn();
/** Pages that are read before the piece is complete, in the same way. */
let ahead: { photo: Photo; strings: boolean; isFirst: boolean; done(xml?: string, share?: number): void; fail(message: string): void }[];
let hasMemory = true;
const stop = vi.fn(() => (ahead.at(-1) ?? started.at(-1)!).fail('Reading was stopped.'));

async function restart() {
    vi.resetModules();
    started = [];
    ahead = [];
    hasMemory = true;
    stop.mockClear();
    startWork.mockClear();
    endWork.mockClear();
    const read = (photos: Photo[], _title: string, strings: boolean) =>
        new Promise((done, fail) => started.push({ photos, strings, done: () => done(result), fail: message => fail(new Error(message)) }));
    vi.doMock('../src/storage', () => ({ storage }));
    const readAhead = (photo: Photo, _title: string, strings: boolean, isFirst: boolean) =>
        new Promise((done, fail) => ahead.push({ photo, strings, isFirst, done: (page = notes(), share = 1) => (listeners.progressAhead({ share }), done(page)), fail: message => fail(new Error(message)) }));
    const engine = { addListener: (name: string, listener: (event: unknown) => void) => void (listeners[name] = listener), read, stop, isSideways: async () => true, startWork, endWork, readAhead, canReadAhead: () => hasMemory };
    vi.doMock('../modules/quavy-engine', () => ({ engine, androidEngine: engine }));
    vi.doMock('../src/dialogs', () => ({ messageOf: (error: Error) => error.message, tell: vi.fn(), attempt: (_: string, action: () => void) => action() }));
    library = await import('../src/library');
    reader = await import('../src/reader');
    await library.loadLibrary();
}

/** A page with nine notes, all of them with this mark. */
const notes = (mark = '') => xml.replace('/></part>', `>${`<note><!-- imgpos: 1, 2 -->${mark}<rest/></note>`.repeat(9)}</measure></part>`);
const settle = () => new Promise(done => setTimeout(done, 5));
const find = (id: string) => library.allPieces().find(p => p.id === id);
/** Until mockRestore() is called. */
const fillPhone = () =>
    vi.spyOn(storage, 'write').mockImplementation(() => {
        throw new Error('No space left.');
    });
/** The engine reports a page with this title in the middle and this name on the right. */
const found = (title: string, composer: string, event = 'heading') => {
    const line = (text: string, left: number, right: number, height: number) => ({ text, confidence: 1, left, right, above: 9, height, slope: 0 });
    listeners[event]({ json: JSON.stringify({ width: 60, lines: [line(title, 20, 40, 3), line(composer, 48, 60, 1.5)] }) });
};
const add = async (title?: string) => {
    const piece = await library.addScan([{ uri: 'data:,photo', turns: 3 }], { title, instrument: 'piano', collections: [] });
    void reader.readWaiting();
    await settle();
    return piece.id;
};

beforeEach(async () => {
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
    await restart();
});

describe('reading scans in the background', () => {
    /** The phone closes the app, and the user opens it again. */
    const reopen = async () => {
        await restart();
        void reader.readWaiting();
        await settle();
    };

    it('tries more often when the phone closes the app while the user is elsewhere', async () => {
        const id = await add();
        for (let i = 0; i < 5; i++) {
            expect(started).toHaveLength(1);
            reader.setAway(true);
            await reopen();
        }
        expect(started).toHaveLength(0);
        expect(find(id)!.unread!.problem).toContain('was closed before');
    });

    it('counts a whole try again when the user comes back', async () => {
        const id = await add();
        reader.setAway(true);
        expect(find(id)!.unread).toEqual({ tries: 0.25 });
        reader.setAway(false);
        expect(find(id)!.unread).toEqual({ tries: 1 });
        started[0].done();
        await settle();
        reader.setAway(true);
        expect(find(id)!.unread).toBeUndefined();
    });

    it('keeps changes to the details that are made meanwhile', async () => {
        const id = await add('Scan');
        expect(started[0].photos).toEqual([{ uri: `library/${id}/photo-1.jpg`, turns: 3 }]);
        library.changePiece(id, { title: 'Aria', collections: ['Slow'] });
        started[0].done();
        await settle();
        expect(find(id)).toMatchObject({ title: 'Aria', collections: ['Slow'], scan: { photos: 1, turns: [3], seconds: 30 }, unread: undefined });
        expect(await library.readScore(id)).toBe(xml);
    });
    it('remembers which pages were hard to read, until they are read better or corrected', async () => {
        const reading = (mark = '') => ({ ...result, musicXml: notes(mark) });
        const id = await add('Scan');
        expect(library.isUnclear(find(id)!)).toBe(false);
        library.finishScan(id, reading());
        expect(find(id)!.scan!.unclear).toEqual([]);
        library.finishScan(id, reading('<!-- uncertain -->'));
        expect(find(id)!.scan!.unclear).toEqual([1]);
        expect(library.isUnclear(find(id)!)).toBe(true);
        await library.saveScore(id, notes());
        expect(library.isUnclear(find(id)!)).toBe(false);
        library.finishScan(id, reading());
        expect(find(id)!.scan!.unclear).toEqual([]);
    });
    describe('a scan that is made again with other photos', () => {
        const again = async () => {
            const old = await add('Old');
            started[0].done();
            await settle();
            const { id } = await library.addScan([{ uri: 'data:,photo', turns: 0 }], { title: 'New', instrument: 'piano', collections: [], replaces: old });
            void reader.readWaiting();
            await settle();
            return { old, id };
        };

        it('takes the place of the old one once it has been read', async () => {
            const { old, id } = await again();
            expect(find(old)).toBeDefined();
            started[1].done();
            await settle();
            expect(find(old)).toBeUndefined();
            expect(find(id)!.unread).toBeUndefined();
        });
        it('leaves the old one alone if it cannot be read, until another try succeeds', async () => {
            const { old, id } = await again();
            started[1].fail('No staves were found.');
            await settle();
            expect(find(id)!.unread!.problem).toBe('No staves were found.');
            expect(await library.readScore(old)).toBe(xml);
            void reader.readAgain(id);
            await settle();
            started[2].done();
            await settle();
            expect(find(old)).toBeUndefined();
        });
        it.each([
            ['played', (old: string) => library.changePiece(old, { lastOpened: '2026-01-01T00:00:00.000Z' })],
            ['changed', (old: string) => library.changePiece(old, { favourite: true })],
            ['opened for correcting', (old: string) => library.keep(old)]
        ])('leaves the old one alone if it was %s meanwhile, also after later readings', async (_, use) => {
            const { old, id } = await again();
            use(old);
            await restart();
            void reader.readWaiting();
            await settle();
            started[0].done();
            await settle();
            expect(find(id)!.unread).toBeUndefined();
            expect(find(old)).toBeDefined();
            void reader.readAgain(id);
            await settle();
            started[1].done();
            await settle();
            expect(find(old)).toBeDefined();
        });
        it('keeps the old one on a full phone too', async () => {
            const { old } = await again();
            const write = fillPhone();
            expect(() => library.changePiece(old, { favourite: true })).toThrow();
            write.mockRestore();
            started[1].done();
            await settle();
            expect(find(old)).toBeDefined();
        });
    });
    it('fills in the title and composer from the page', async () => {
        const id = await add();
        found('Les Matelots', 'Gabriel Fauré');
        expect(find(id)).toMatchObject({ title: 'Les Matelots', composer: 'Gabriel Fauré' });
        // Reading the photos again must not bring back what the user has corrected since.
        library.changePiece(id, { title: 'Sailors' });
        found('Les Matelots', 'Somebody Else');
        expect(find(id)).toMatchObject({ title: 'Sailors', composer: 'Somebody Else' });
        library.changePiece(id, { composer: '' });
        found('Les Matelots', 'Somebody Else');
        expect(find(id)).toMatchObject({ title: 'Sailors', composer: '' });
    });
    it('keeps what the user has typed, and goes on if the page has no title or the phone is full', async () => {
        const mine = await add('My title');
        found('Les Matelots', 'Gabriel Fauré');
        expect(find(mine)).toMatchObject({ title: 'My title', composer: 'Gabriel Fauré' });
        started[0].done();
        await settle();
        const id = await add();
        found('', '');
        listeners.heading({ json: 'nonsense' });
        const write = fillPhone();
        found('Les Matelots', 'Gabriel Fauré');
        write.mockRestore();
        expect(find(id)).toMatchObject({ title: expect.stringMatching(/^Scan of /), composer: '' });
        started[1].done();
        await settle();
        expect(find(id)?.unread).toBeUndefined();
    });
    it('does not bring back a composer that the user has cleared, when a piece gets new photos', async () => {
        const photos = [{ uri: 'data:,photo', turns: 0 }];
        const piece = await library.addScan(photos, { composer: '', instrument: 'piano', collections: [] });
        void reader.readWaiting();
        await settle();
        found('Les Matelots', 'Somebody Else');
        expect(find(piece.id)).toMatchObject({ title: 'Les Matelots', composer: '', automatic: ['title'] });
    });
    it('tells the engine about instruments with strings', async () => {
        const photos = [{ uri: 'data:,photo', turns: 0 }];
        for (const instrument of ['ukulele', 'piano', 'guitar'] as const) await library.addScan(photos, { instrument, collections: [] });
        void reader.readWaiting();
        for (const i of [0, 1, 2]) {
            await settle();
            started[i].done();
        }
        expect(started.map(s => s.strings).sort()).toEqual([false, true, true]);
    });
    it('reads the photos again if the user meanwhile chooses an instrument that is read differently', async () => {
        const id = await add('Scan');
        library.changePiece(id, { instrument: 'guitar' });
        started[0].done();
        await settle();
        expect(started.map(s => s.strings)).toEqual([false, true]);
        expect(find(id)?.unread).toBeDefined();
        library.changePiece(id, { instrument: 'ukulele' });
        started[1].done();
        await settle();
        expect(started).toHaveLength(2);
        expect(find(id)?.unread).toBeUndefined();
    });
    it('starts again at once when the instrument is changed on the details screen, even if it is changed back', async () => {
        const id = await add('Scan');
        const choose = (instrument: 'piano' | 'guitar' | 'ukulele') => {
            library.changePiece(id, { instrument });
            reader.checkInstrument(id);
        };
        listeners.progress({ share: 0.6 });
        choose('piano');
        expect(stop).not.toHaveBeenCalled();
        choose('ukulele');
        // The engine may still report something before it stops, or has missed it.
        listeners.progress({ share: 0.7 });
        expect(stop).toHaveBeenCalledTimes(2);
        expect(reader.shareRead(id)).toBe(0);
        await settle();
        expect(started.map(s => s.strings)).toEqual([false, true]);
        listeners.progress({ share: 0.3 });
        expect(reader.shareRead(id)).toBe(0.3);
        stop.mockClear();
        choose('guitar');
        expect(stop).not.toHaveBeenCalled();
        choose('piano');
        choose('ukulele');
        await settle();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(started.map(s => s.strings)).toEqual([false, true, true]);
        expect(find(id)?.unread).toEqual({ tries: 1 });
        started[2].done();
        await settle();
        expect(started).toHaveLength(3);
        expect(find(id)?.unread).toBeUndefined();
    });
    it('reports a phone that is full when the reading should start again', async () => {
        const id = await add('Scan');
        library.changePiece(id, { instrument: 'guitar' });
        const full = fillPhone();
        reader.checkInstrument(id);
        await settle();
        full.mockRestore();
        expect(started).toHaveLength(1);
        expect(find(id)?.unread?.problem).toBe('No space left.');
    });
    it('keeps the earlier score when reading a finished scan again fails', async () => {
        const id = await add('Scan');
        started[0].done();
        await settle();
        void reader.readAgain(id);
        await settle();
        started[1].fail('No notes were found.');
        await settle();
        expect(find(id)?.unread).toBeUndefined();
        expect(await library.readScore(id)).toBe(xml);
    });
    it('undoes corrections only up to the newest reading', async () => {
        const id = await add('Scan');
        started[0].done();
        await settle();
        await library.saveScore(id, xml.replace('"1"', '"2"'));
        await library.restoreOriginal(id);
        expect(await storage.read(`library/${id}/original.mxl`)).not.toBeNull();
        void reader.readAgain(id);
        await settle();
        started[1].done();
        await settle();
        expect(await storage.read(`library/${id}/original.mxl`)).toBeNull();
        expect(find(id)?.corrected).toBeFalsy();
    });
    it('keeps the speed mark from the page', async () => {
        const id = await add('Scan');
        listeners.heading({ json: JSON.stringify({ width: 60, lines: [{ text: 'Andante', confidence: 1, left: 3, right: 9, above: 3, height: 1.5, slope: 0 }] }) });
        started[0].done();
        await settle();
        expect(find(id)?.scan).toMatchObject({ mark: 'Andante', seconds: 30 });
    });
    it('looks once for the speed mark of older scans, and stops when it has it', async () => {
        const id = await add('Scan');
        started[0].done();
        await settle();
        const { mark, ...scan } = find(id)!.scan!;
        expect(mark).toBe('');
        library.changePiece(id, { scan });
        startWork.mockClear();
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(2);
        listeners.heading({ json: JSON.stringify({ width: 60, lines: [{ text: 'Largo', confidence: 1, left: 3, right: 9, above: 3, height: 1.5, slope: 0 }] }) });
        await settle();
        expect(stop).toHaveBeenCalled();
        expect(find(id)).toMatchObject({ title: 'Scan', scan: { mark: 'Largo', seconds: 30 }, unread: undefined });
        expect(startWork).not.toHaveBeenCalled();
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(2);
    });
    it('finds out first which way up the photos of the oldest scans are', async () => {
        const id = await add('Scan');
        started[0].done();
        await settle();
        const { turns: _, ...scan } = find(id)!.scan!;
        library.changePiece(id, { scan });
        void reader.readWaiting();
        await settle();
        expect(started[1].photos[0].turns).toBe(3);
        started[1].fail('Reading was stopped.');
        await settle();
        expect(find(id)?.scan).toMatchObject({ turns: [3], mark: '' });
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(2);
    });
    it('looks for a speed mark again if the app was closed, but not for ever', async () => {
        const id = await add('Scan');
        started[0].done();
        await settle();
        const { mark: _, ...scan } = find(id)!.scan!;
        library.changePiece(id, { scan });
        for (const expected of [1, 1, 0]) {
            await restart();
            void reader.readWaiting();
            await settle();
            expect(started).toHaveLength(expected);
        }
    });
    it('reads one piece at a time, the oldest first', async () => {
        const first = await add('One');
        const second = await add('Two');
        expect(started).toHaveLength(1);
        started[0].fail('No staves were found.');
        await settle();
        expect(find(first)?.unread?.problem).toBe('No staves were found.');
        expect(started).toHaveLength(2);
        started[1].done();
        await settle();
        expect(find(second)?.unread).toBeUndefined();
        // The notification stays until both are done.
        expect(startWork).toHaveBeenCalled();
        expect(endWork).toHaveBeenCalledTimes(1);
        void reader.readAgain(first);
        await settle();
        expect(find(first)?.unread?.problem).toBeUndefined();
        started[2].done();
        await settle();
        expect(find(first)?.unread).toBeUndefined();
    });
    it('reports a full phone for each piece and can try again', async () => {
        const first = await add('One');
        const second = await add('Two');
        const write = fillPhone();
        started[0].done();
        await settle();
        expect([find(first)?.unread?.problem, find(second)?.unread?.problem]).toEqual(['No space left.', 'No space left.']);
        write.mockRestore();
        void reader.readAgain(second);
        await settle();
        started[1].done();
        await settle();
        expect(find(second)?.unread).toBeUndefined();
        expect(endWork).toHaveBeenCalledTimes(2);
    });
    it('goes on with the next piece when the current one is deleted', async () => {
        const first = await add('One');
        await add('Two');
        library.removePiece(first);
        reader.stopReading(first);
        await settle();
        expect(storage.folders('library')).toHaveLength(1);
        expect(started).toHaveLength(2);
    });
    it('starts again after the app was closed, but not for ever', async () => {
        const id = await add('Scan');
        await restart();
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(1);
        await restart();
        void reader.readWaiting();
        await settle();
        expect(started).toHaveLength(0);
        expect(find(id)?.unread?.problem).toContain('closed');
    });
});

describe('reading pages while others are being photographed', () => {
    const [one, two, three] = ['1', '2', '3'].map(uri => ({ uri, turns: 0 }));
    /** Adds a piece without reading it yet. */
    const addPages = async (count = 1) => (await library.addScan(Array(count).fill({ uri: 'data:,photo', turns: 0 }), { instrument: 'piano', collections: [] })).id;
    const order = () => ahead.map(a => a.photo.uri + (a.isFirst ? ' first' : '') + (a.photo.turns ? ' turned' : ''));

    it('takes them one by one, and new ones when they come', async () => {
        reader.readAhead([one], false);
        reader.readAhead([one, two], false);
        await settle();
        expect(order()).toEqual(['1 first']);
        ahead[0].done();
        await settle();
        reader.readAhead([one, two, three], false);
        ahead[1].done();
        await settle();
        expect(order()).toEqual(['1 first', '2', '3']);
        expect(endWork).not.toHaveBeenCalled();
        ahead[2].done();
        await settle();
        expect(ahead).toHaveLength(3);
        expect(endWork).toHaveBeenCalledTimes(1);
        expect(stop).not.toHaveBeenCalled();
    });
    it('gives up a page that was removed or turned, and reads it as it is now', async () => {
        reader.readAhead([one, two], false);
        const turned = { ...one, turns: 1 };
        reader.readAhead([turned, two], false);
        await settle();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(order()).toEqual(['1 first', '1 first turned']);
        reader.readAhead([two], false);
        await settle();
        // Now it is the first one.
        expect(order().at(-1)).toBe('2 first');
        ahead.at(-1)!.done();
        await settle();
        expect(ahead).toHaveLength(3);
    });
    it('reads again only what another instrument or another first page needs', async () => {
        reader.readAhead([one, two], false);
        for (const i of [0, 1]) {
            ahead[i].done();
            await settle();
        }
        reader.readAhead([two], false);
        await settle();
        expect(order()).toEqual(['1 first', '2', '2 first']);
        ahead[2].done();
        await settle();
        reader.readAhead([two], true);
        await settle();
        expect(ahead[3]).toMatchObject({ strings: true, isFirst: true });
    });
    it('stops when the user leaves, but not for a piece that is read next', async () => {
        reader.readAhead([one], false);
        reader.readAhead([], false);
        await settle();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(endWork).toHaveBeenCalledTimes(1);

        reader.readAhead([one, two], false);
        await addPages();
        void reader.readWaiting();
        reader.readAhead([], false);
        await settle();
        expect(stop).toHaveBeenCalledTimes(1);
        // The piece waits for the page, and the engine then knows it.
        expect(started).toHaveLength(0);
        ahead.at(-1)!.done();
        await settle();
        expect(started).toHaveLength(1);
        expect(order()).toEqual(['1 first', '1 first']);
        endWork.mockClear();
        started[0].done();
        await settle();
        expect(endWork).toHaveBeenCalledTimes(1);
    });
    it('counts the pages that were read ahead', async () => {
        const pages = [one, two, three, { uri: '4', turns: 0 }];
        reader.readAhead(pages, false);
        for (const i of [0, 1]) {
            ahead[i].done();
            await settle();
        }
        listeners.progressAhead({ share: 0.2 });
        const id = await addPages(4);
        void reader.readWaiting(id);
        reader.readAhead([], false);
        expect(reader.shareRead(id)).toBeCloseTo(0.55);
        listeners.progressAhead({ share: 0.6 });
        expect(reader.shareRead(id)).toBeCloseTo(0.65);
        ahead[2].done();
        await settle();
        // The engine starts from the first page, but knows three of them.
        listeners.progress({ share: 0 });
        expect(reader.shareRead(id)).toBeCloseTo(0.75);
        listeners.progress({ share: 0.8 });
        expect(reader.shareRead(id)).toBeCloseTo(0.8);
    });
    it('gives up the page of a piece that gets another instrument, but not the one of another piece', async () => {
        reader.readAhead([one], false);
        const id = await addPages();
        void reader.readWaiting(id);
        reader.readAhead([], false);
        library.changePiece(id, { instrument: 'guitar' });
        reader.checkInstrument(id);
        await settle();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(started.map(s => s.strings)).toEqual([true]);
        started[0].done();
        await settle();
        expect(find(id)?.unread).toBeUndefined();

        reader.readAhead([two], false);
        await settle();
        const other = await addPages();
        void reader.readWaiting();
        library.changePiece(other, { instrument: 'guitar' });
        reader.checkInstrument(other);
        await settle();
        expect(stop).toHaveBeenCalledTimes(1);
        ahead.at(-1)!.done();
        await settle();
        expect(started.map(s => s.strings)).toEqual([true, true]);
    });
    it('knows the title as soon as the first page tells it, before or after the piece is added', async () => {
        for (const isEarly of [true, false]) {
            const first = { uri: `first ${isEarly}`, turns: 0 };
            reader.readAhead([first, two], false);
            if (isEarly) {
                found('Les Matelots', 'Gabriel Fauré', 'headingAhead');
                ahead.at(-1)!.done();
                await settle();
            }
            const id = await addPages(2);
            void reader.readWaiting(id);
            reader.readAhead([], false);
            if (!isEarly) found('Les Matelots', 'Gabriel Fauré', 'headingAhead');
            expect(find(id)).toMatchObject({ title: 'Les Matelots', composer: 'Gabriel Fauré' });
            ahead.at(-1)!.done();
            await settle();
            started.at(-1)!.done();
            await settle();
        }
    });
    it('does not count a page that the engine has to read again', async () => {
        reader.readAhead([one, two], false);
        ahead[0].done(undefined, 0);
        await settle();
        const id = await addPages(2);
        void reader.readWaiting(id);
        listeners.progressAhead({ share: 0.8 });
        expect(reader.shareRead(id)).toBeCloseTo(0.4);
        ahead[1].done(undefined, 0);
        await settle();
        expect(reader.shareRead(id)).toBe(0);
        listeners.progress({ share: 0.1 });
        expect(reader.shareRead(id)).toBeCloseTo(0.1);
    });
    it('keeps the pages and the title of a piece that has to wait for another one', async () => {
        const other = await addPages();
        reader.readAhead([one, two], false);
        await settle();
        found('Les Matelots', 'Gabriel Fauré', 'headingAhead');
        ahead[0].done();
        await settle();
        // The user comes back from the camera.
        void reader.readWaiting();
        const id = await addPages(2);
        void reader.readWaiting(id);
        reader.readAhead([], false);
        expect(find(id)).toMatchObject({ title: 'Les Matelots', composer: 'Gabriel Fauré' });
        expect(find(other)?.title).not.toBe('Les Matelots');
        ahead[1].done();
        await settle();
        started[0].done();
        await settle();
        expect(reader.shareRead(id)).toBe(1);
        started[1].done();
        await settle();
        expect(find(id)?.unread).toBeUndefined();
    });
    it('does not count pages read ahead for another piece that comes first', async () => {
        const other = await addPages();
        reader.readAhead([one, two], false);
        ahead[0].done();
        await settle();
        const id = await addPages();
        void reader.readWaiting(id);
        listeners.progressAhead({ share: 0.5 });
        expect(reader.shareRead(other)).toBe(0);
        expect(reader.shareRead(id)).toBeNull();
    });
    it('does not begin a piece that was deleted while it waited for a page', async () => {
        reader.readAhead([one], false);
        const id = await addPages();
        void reader.readWaiting();
        library.removePiece(id);
        ahead[0].done();
        await settle();
        expect(started).toHaveLength(0);
    });
    it('waits while another piece is being read, and goes on after it', async () => {
        await add('One');
        reader.readAhead([one], false);
        await settle();
        expect(ahead).toHaveLength(0);
        started[0].done();
        await settle();
        expect(order()).toEqual(['1 first']);
    });
    it('reads a page after all if the user quickly changes something back', async () => {
        reader.readAhead([one], false);
        // The engine takes a moment to stop.
        stop.mockImplementationOnce(() => {});
        reader.readAhead([one], true);
        reader.readAhead([one], false);
        ahead[0].fail('Reading was stopped.');
        await settle();
        expect(ahead.map(a => a.strings)).toEqual([false, false]);
    });
    it('keeps the app awake between a piece and the pages of the next one', async () => {
        await add('One');
        reader.readAhead([one], false);
        started[0].done();
        await settle();
        expect(ahead).toHaveLength(1);
        expect(endWork).not.toHaveBeenCalled();
        // The user comes back from the camera.
        startWork.mockClear();
        void reader.readWaiting();
        expect(startWork).toHaveBeenCalledTimes(1);
        ahead[0].done();
        await settle();
        expect(endWork).toHaveBeenCalledTimes(1);
    });
    it('stays awake while an older scan is searched for its speed mark', async () => {
        const id = await add('Scan');
        started[0].done();
        await settle();
        const { mark: _, ...scan } = find(id)!.scan!;
        library.changePiece(id, { scan });
        endWork.mockClear();
        reader.readAhead([one], false);
        void reader.readWaiting();
        await settle();
        expect(endWork).not.toHaveBeenCalled();
        ahead[0].done();
        await settle();
        started[1].done();
        await settle();
        expect(endWork).toHaveBeenCalledTimes(1);
    });
    it('goes on after a page that cannot be read, and not at all on phones with little memory', async () => {
        reader.readAhead([one, two], false);
        ahead[0].fail('This photo cannot be opened.');
        await settle();
        expect(order()).toEqual(['1 first', '2']);
        await restart();
        hasMemory = false;
        reader.readAhead([one], false);
        await settle();
        expect(ahead).toHaveLength(0);
        expect(startWork).not.toHaveBeenCalled();
    });
});
