import { defaultSettings } from '@quavy/score-view/messages';
import { writeMxl } from '@quavy/score-view/musicxml';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const xml = (title: string) => `<score-partwise><work><work-title>${title}</work-title></work><part id="P1"><measure number="1"/></part></score-partwise>`;
let storage: typeof import('../src/storage.web').storage;
let library: typeof import('../src/library');
let collections: typeof import('../src/collections');
let copy: typeof import('../src/copy');
const theme = { chooseLook: vi.fn() };
const repeats = { choosePlaysRepeats: vi.fn() };

beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    ({ storage } = await import('../src/storage.web'));
    vi.doMock('../src/storage', () => ({ storage }));
    vi.doMock('../src/dialogs', () => ({ tell: vi.fn(), messageOf: String }));
    vi.doMock('../src/reader', () => ({ readWaiting: vi.fn() }));
    vi.doMock('../src/theme', () => theme);
    vi.doMock('../src/repeats', () => repeats);
    vi.doMock('../modules/quavy-engine', () => ({ engine: null, androidEngine: null }));
    vi.doMock('expo-document-picker', () => ({}));
    library = await import('../src/library');
    collections = await import('../src/collections');
    copy = await import('../src/copy');
    await library.loadLibrary();
    await collections.loadCollections();
});

/** Puts a piece into the unpacked copy. */
function incoming(id: string, details: object | string, title = 'Aria') {
    storage.write(`incoming/library/${id}/score.mxl`, writeMxl(xml(title)));
    storage.write(`incoming/library/${id}/details.json`, typeof details === 'string' ? details : JSON.stringify(details));
}
const titles = () => library.allPieces().map(p => p.title).sort();

describe('adding a copy of a library', () => {
    it('takes pieces with everything that belongs to them', async () => {
        const details = { title: 'Aria', composer: 'Bach', instrument: 'guitar', collections: ['Slow'], favourite: true, added: '2026-01-02T03:04:05.000Z', corrected: true, settings: { ...defaultSettings, tempo: 70, strings: 'steel' }, scan: { photos: 1, turns: [1], mark: 'Adagio', unclear: [1], empty: [] } };
        incoming('a1', details);
        storage.write('incoming/library/a1/original.mxl', writeMxl(xml('Before')));
        storage.write('incoming/library/a1/photo-1.jpg', 'photo');
        storage.write('incoming/collections.json', JSON.stringify([{ name: 'Slow', order: ['a1'] }, { name: 'Empty' }]));
        expect(await copy.addIncoming()).toEqual({ added: 1, known: 0 });
        expect(library.findPiece('a1')).toEqual({ id: 'a1', ...details });
        expect(await library.readScore('a1')).toBe(xml('Aria'));
        await library.restoreOriginal('a1');
        expect(await library.readScore('a1')).toBe(xml('Before'));
        expect(storage.readTextNow('library/a1/photo-1.jpg')).toBe('photo');
        expect(collections.allNames()).toEqual(['Slow', 'Empty']);
        expect(storage.folders('incoming')).toEqual([]);
    });
    it('never changes a piece that is there already', async () => {
        const { id } = library.addScore({ title: 'Mine', composer: '', instrument: 'piano', mxl: writeMxl(xml('Mine')) });
        incoming(id, { title: 'Other' }, 'Other');
        expect(await copy.addIncoming()).toEqual({ added: 0, known: 1 });
        expect(titles()).toEqual(['Mine']);
        expect(await library.readScore(id)).toBe(xml('Mine'));
    });
    it('puts the examples of the copy in place of new ones, but keeps those that the user has worked with', async () => {
        const example = (title: string) => library.addScore({ title, composer: '', instrument: 'piano', mxl: writeMxl(xml(title)) }, ['Examples']);
        example('Minuet');
        example('Deleted there');
        const loved = example('April');
        library.changePiece(loved.id, { favourite: true });
        incoming('old1', { title: 'Minuet', composer: '', collections: ['Examples'], favourite: true });
        storage.write('incoming/examples-added', '["minuet"]');
        await copy.addIncoming();
        expect(titles()).toEqual(['April', 'Minuet']);
        expect(library.findPiece('old1')?.favourite).toBe(true);
    });
    it('waits for the library, so that pieces are not taken for new ones', async () => {
        incoming('a1', { title: 'Old' }, 'Old');
        storage.write('library/a1/score.mxl', writeMxl(xml('Corrected')));
        storage.write('library/a1/details.json', '{"title":"Corrected"}');
        vi.resetModules();
        library = await import('../src/library');
        copy = await import('../src/copy');
        expect(await copy.addIncoming()).toEqual({ added: 0, known: 1 });
        expect(titles()).toEqual(['Corrected']);
    });
    it('leaves the order of collections that have pieces already', async () => {
        const add = (title: string) => library.addScore({ title, composer: '', instrument: 'piano', mxl: writeMxl(xml(title)) }, ['Lessons']);
        add('Aria');
        collections.addCollection('Empty');
        incoming('z1', { title: 'Zoo', collections: ['Lessons', 'Empty'] }, 'Zoo');
        incoming('b1', { title: 'Bell', collections: ['Lessons', 'Empty'] }, 'Bell');
        storage.write('incoming/collections.json', JSON.stringify([{ name: 'Lessons', order: ['z1', 'b1'] }, { name: 'Empty', order: ['z1', 'b1'] }]));
        await copy.addIncoming();
        expect(collections.piecesIn('Lessons').map(p => p.title)).toEqual(['Aria', 'Bell', 'Zoo']);
        expect(collections.piecesIn('Empty').map(p => p.title)).toEqual(['Zoo', 'Bell']);
    });
    it('takes the order at a second try, when some pieces came with the first', async () => {
        const details = { title: 'Zoo', composer: '', instrument: 'piano', collections: ['Concert'], added: '2026-01-02T03:04:05.000Z' };
        for (const [id, title] of [['z1', 'Zoo'], ['b1', 'Bell']]) incoming(id, { ...details, title }, title);
        await library.addFolders('incoming/library', new Map([['z1', copy.checkDetails(details)]]));
        incoming('z1', details, 'Zoo');
        storage.write('incoming/collections.json', JSON.stringify([{ name: 'Concert', order: ['z1', 'b1'] }]));
        expect(await copy.addIncoming()).toEqual({ added: 1, known: 1 });
        expect(collections.piecesIn('Concert').map(p => p.title)).toEqual(['Zoo', 'Bell']);
    });
    it('leaves no empty collection of examples behind', async () => {
        library.addScore({ title: 'Minuet', composer: '', instrument: 'piano', mxl: writeMxl(xml('Minuet')) }, ['Examples']);
        collections.listAll();
        incoming('c1', { title: 'Aria', collections: [] });
        storage.write('incoming/examples-added', '[]');
        await copy.addIncoming();
        expect(titles()).toEqual(['Aria']);
        expect(collections.allNames()).toEqual([]);
    });
    it('makes new details from the score if they are damaged', async () => {
        incoming('b1', '{"title": "Ar');
        await copy.addIncoming();
        expect(titles()).toEqual(['Aria']);
    });
    it('takes only sensible details', () => {
        const strange = copy.checkDetails({ title: 'T', composer: 5, instrument: 'drum', collections: 'x', added: 'never', scan: { photos: 1e9 }, settings: { tempo: 1e9, zoom: 'big', layout: 'odd' }, id: 'other', evil: true });
        expect(strange).toMatchObject({ title: 'T', composer: '', instrument: 'piano', collections: [] });
        expect(strange!.settings).toEqual({ ...defaultSettings });
        expect(strange!.scan).toBeUndefined();
        expect(strange).not.toHaveProperty('evil');
        expect(copy.checkDetails({ title: 'T', replaces: 'mine' })!.replaces).toBeUndefined();
        expect(copy.checkDetails({ title: 'T', scan: { photos: 2, unclear: [0, 1.5, 2, 3, 'x'] } })!.scan!.unclear).toEqual([2]);
        expect(copy.checkDetails({ composer: 'x' })).toBeNull();
        expect(copy.checkDetails(null)).toBeNull();
    });
    it('takes settings only where the user has none', async () => {
        storage.write('incoming/look', 'dark');
        storage.write('incoming/repeats', 'skip');
        storage.write('repeats', 'play');
        await copy.addIncoming();
        expect(theme.chooseLook).toHaveBeenCalledWith('dark');
        expect(repeats.choosePlaysRepeats).not.toHaveBeenCalled();
    });
});

it('has the same files on Android and iPhones', () => {
    const patternIn = (file: string, pattern: RegExp) => pattern.exec(readFileSync(`modules/quavy-engine/${file}`, 'utf8'))![1];
    const android = patternIn('android/src/main/java/app/quavy/engine/LibraryCopy.kt', /Regex\("""(.*)"""\)/);
    expect(patternIn('ios/LibraryCopy.swift', /known = #\/(.*)\/#/)).toBe(android);
    const known = new RegExp(`^(${android})$`);
    for (const file of ['library/my4n9_-x/details.json', 'library/a/score.mxl', 'library/a/original.mxl', 'library/a/photo-12.jpg', 'collections.json', 'look', 'repeats', 'share-reminder-seen', 'examples-added']) expect(file).toMatch(known);
    // Each phone has its own choice.
    for (const file of ['backup', 'sorting', 'updates', 'updates-last', 'library/../look', 'library/a/score.mxl.new']) expect(file).not.toMatch(known);
});
