/** Reading and writing MusicXML files. Used by the app, so no browser-only features here. */
import { OLD_STRUMMING, STRUMMING, type StringInstrument } from './messages';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

/** Returns the MusicXML text of a .musicxml, .xml or compressed .mxl file. */
export function readMusicXml(data: Uint8Array): string {
    const xml = isZip(data) ? readZip(data) : decode(data);
    if (/<score-timewise[\s>]/.test(xml)) throw new Error('This older kind of MusicXML file (score-timewise) is not supported.');
    if (!/<score-partwise[\s>]/.test(xml)) throw new Error('This is not a MusicXML score.');
    return xml;
}

const isZip = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b;

function readZip(data: Uint8Array): string {
    const wanted = (name: string) => name === 'META-INF/container.xml' || /\.(musicxml|xml)$/i.test(name);
    let files: Record<string, Uint8Array>;
    try {
        files = unzipSync(data, { filter: file => wanted(file.name) && file.originalSize < 100_000_000 });
    } catch {
        throw new Error('This file is damaged and cannot be opened.');
    }
    const container = files['META-INF/container.xml'];
    const listed = container && /full-path\s*=\s*["']([^"']+)["']/.exec(strFromU8(container))?.[1];
    const name = listed && files[listed] ? listed : Object.keys(files).find(f => !f.startsWith('META-INF'));
    if (!name) throw new Error('There is no score in this file.');
    return decode(files[name]);
}

const oldEncoding = /^(<\?xml[^>]*encoding\s*=\s*)(["'])(?:iso-8859-1|latin1|windows-1252|us-ascii)\2/i;

function decode(data: Uint8Array): string {
    const little = data[0] === 0xff && data[1] === 0xfe;
    if (!little && !(data[0] === 0xfe && data[1] === 0xff)) {
        // Some older programs write one byte per letter, and say so in the first line.
        const isLatin = oldEncoding.test(strFromU8(data.subarray(0, 200), true));
        const text = strFromU8(data, isLatin);
        return isLatin ? text.replace(oldEncoding, '$1$2UTF-8$2') : text.replace(/^\ufeff/, '');
    }
    // UTF-16, which some older programs write.
    const parts: string[] = [];
    for (let i = 2; i + 1 < data.length; i += 8192) {
        const units: number[] = [];
        for (let j = i; j < Math.min(i + 8192, data.length - 1); j += 2) {
            units.push(little ? data[j] | (data[j + 1] << 8) : (data[j] << 8) | data[j + 1]);
        }
        parts.push(String.fromCharCode(...units));
    }
    return parts.join('').replace(/^(<\?xml[^>]*encoding=)(["'])utf-16\2/i, '$1$2UTF-8$2');
}

/** The comments that the engine writes into notes: where they are on the photo, and that it was not sure of them. */
export const PLACE = /imgpos: (-?\d+), (-?\d+)(?: page: (\d+))?/;
export const UNCERTAIN = ' uncertain ';

/** A page is hard to read if the engine was not sure of at least this share of its notes, and of this many. On a sideways page it finds few notes, so half of them are enough. */
const UNCLEAR = 0.05;
const LEAST = 8;

/** Which of so many pages of a scan were hard to read, and which have no notes, such as covers. Counted from 1. */
export function checkPages(xml: string, count: number): { unclear: number[]; empty: number[] } {
    const pages = Array.from({ length: count }, () => ({ notes: 0, uncertain: 0 }));
    for (const [, , , page, mark] of xml.matchAll(new RegExp(`<!-- ${PLACE.source} -->(<!--${UNCERTAIN}-->)?`, 'g'))) {
        const found = pages[Number(page ?? 1) - 1];
        if (!found) continue;
        found.notes++;
        if (mark) found.uncertain++;
    }
    const numbers = (test: (page: (typeof pages)[number]) => boolean) => pages.flatMap((page, i) => (test(page) ? [i + 1] : []));
    return {
        unclear: numbers(({ notes, uncertain }) => notes > 0 && (uncertain >= Math.max(LEAST, notes * UNCLEAR) || uncertain >= notes / 2)),
        empty: numbers(({ notes }) => !notes)
    };
}

/** How many notes the reader was not sure about, and the first bar that has one, counted from 0. */
export function uncertainNotes(xml: string): { count: number; bar: number } {
    const [before, ...others] = xml.split(`<!--${UNCERTAIN}-->`);
    const bars = before.split(/<part\s/).at(-1)!.split(/<measure[\s/>]/).length - 1;
    return { count: others.length, bar: Math.max(0, bars - 1) };
}

/** Packs MusicXML text as a compressed .mxl file. */
export function writeMxl(xml: string): Uint8Array {
    const container =
        '<?xml version="1.0" encoding="UTF-8"?>\n<container><rootfiles>' +
        '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>';
    return zipSync({
        // The standard asks for this one first and uncompressed.
        mimetype: [strToU8('application/vnd.recordare.musicxml'), { level: 0 }],
        'META-INF/container.xml': strToU8(container),
        'score.musicxml': strToU8(xml)
    });
}

/** Finds the title and composer; empty when the file does not say. */
export function readHeader(xml: string): { title: string; composer: string } {
    // Everything we want comes before the first bar.
    const head = xml.slice(0, xml.search(/<measure[\s>]/) >>> 0).replace(/<!--[\s\S]*?-->/g, '');
    const text = (pattern: RegExp) => unescape(pattern.exec(head)?.[1] ?? '');
    return {
        title: text(/<work-title[^>]*>([^<]*)</) || text(/<movement-title[^>]*>([^<]*)</),
        composer: text(/<creator[^>]*type\s*=\s*["']composer["'][^>]*>([^<]*)</)
    };
}

/** Whether a piece has chords to strum, next to the melody. */
export function hasStrumming(xml: string): boolean {
    const head = xml.slice(0, xml.search(/<measure[\s>]/) >>> 0);
    return head.match(/<score-part[\s>]/g)?.length === 2 && new RegExp(`<miscellaneous-field[^>]*name\\s*=\\s*["'](?:${STRUMMING}|${OLD_STRUMMING})["']`).test(head);
}

/** Whether a piece with chords to strum also has a melody. From a page with only words and chords, there is none. */
export const hasMelody = (xml: string) => xml.slice(xml.lastIndexOf('<part ')).includes('<pitch>');

/** The engine doesn't know for which instrument the chords are and calls their part "Chords", see toMusicXml() in chord_sheet.cpp. Other apps and phones read it from this name. */
export const nameStrums = (xml: string, instrument: StringInstrument) => xml.replace('<part-name>Chords</part-name>', `<part-name>${instrument === 'guitar' ? 'Guitar' : 'Ukulele'}</part-name>`);

/** Guitar or ukulele, if the file says so. */
export function readInstrument(xml: string): StringInstrument | undefined {
    const list = /<part-list[\s>][\s\S]*?<\/part-list>/.exec(xml)?.[0].replace(/<!--[\s\S]*?-->/g, '') ?? '';
    const names = [...list.matchAll(/<(?:part-name|instrument-name|instrument-sound)[^>]*>([^<]*)</g)].map(m => m[1]).join('\n');
    // Pieces for several instruments are shown and played as they are.
    if ((list.match(/<score-part[\s>]/g)?.length ?? 0) > 1 && !hasStrumming(xml)) return undefined;
    if (/ukulele|ukelele/i.test(names)) return 'ukulele';
    // Bass guitars have four strings and a tuning of their own.
    if (/bass/i.test(names)) return undefined;
    // General MIDI has the guitars at 25 to 32, counted from 1.
    const program = Number(/<midi-program>\s*(\d+)/.exec(list)?.[1]);
    return /guit|gitarr|chitarr/i.test(names) || (program >= 25 && program <= 32) ? 'guitar' : undefined;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescape(text: string): string {
    return text
        .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) => {
            if (name) return entities[name] ?? all;
            const code = hex ? parseInt(hex, 16) : Number(decimal);
            return code <= 0x10ffff ? String.fromCodePoint(code) : all;
        })
        .replace(/\s+/g, ' ')
        .trim();
}
