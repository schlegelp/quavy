/**
 * Draws how a piece begins, small, for its card in the library: the melody on
 * one staff, tablature for guitar and ukulele, or the first chords of a piece
 * to strum. This is our own simple drawing. alphaTab's would need its note next
 * to it, which has no room there.
 */
import { musicFont } from './alphatab';
import { alterOf, type Bar, barLength, type Event, flagsOf, hasTie, isBarRest, isRest, keyAlter, lineOf, meanPitch, QUARTER, readBar, readLength, restSign, sounding, staffOf, type Voice } from './bar';
import { SLACK } from './check';
import { chordName } from './chords';
import { hasStrings, type Instrument, type StringInstrument, THUMBNAIL } from './messages';
import { hasStrumming } from './musicxml';
import { isStrummed, parseScore } from './score';
import { beamBeatIn, bottomLine, clefIn, clefPlace, clefsIn, clefStaff, fifthsIn, readTime, type State, statesIn } from './signs';
import { addStrings, instruments, readPosition } from './strings';
import { shapeFor, strummingIn } from './strum';
import { all, textOf } from './xml';

/** All places are in spaces between two lines, from the left end of the top line. */
export interface Sketch {
    /** Signs of the music font, by their code. "size" is 1 for those on a staff. */
    signs: { x: number; y: number; code: number; size?: number }[];
    /** Stems, bar lines and so on. In the order in which they are drawn. */
    lines: { x: number; y: number; toX: number; toY: number; width: number; isFaint?: boolean }[];
    /** Beams, by their upper edge. */
    beams: { x: number; y: number; toX: number; toY: number }[];
    /** Names and numbers, by their middle. */
    texts: { x: number; y: number; text: string; size: number; hidesLine?: boolean }[];
    /** Fingers on strings. */
    dots: { x: number; y: number; radius: number; isOpen?: boolean }[];
    /** Whether the music goes on at the right. */
    goesOn: boolean;
}

const blank = (goesOn: boolean): Sketch => ({ signs: [], lines: [], beams: [], texts: [], dots: [], goesOn });

/** Lines from one side to the other. */
function addStaff({ lines }: Sketch, width: number, count: number, top: number, gap: number) {
    for (let i = 0; i < count; i++) lines.push({ x: 0, y: top + i * gap, toX: width, toY: top + i * gap, width: 0.2, isFaint: true });
}

// See https://w3c.github.io/smufl/latest/
const CLEFS: Record<string, number> = { G: 0xe050, F: 0xe062, C: 0xe05c };
/** Smaller ones, for a change. */
const NEW_CLEFS: Record<string, number> = { G: 0xe07a, F: 0xe07c, C: 0xe07b };
/** For guitar, an octave lower. */
const CLEF_8 = 0xe052;
const HEADS: Record<string, number> = { whole: 0xe0a2, half: 0xe0a3 };
const BLACK_HEAD = 0xe0a4;
const ACCIDENTALS: Record<number, number> = { [-2]: 0xe264, [-1]: 0xe260, 0: 0xe261, 1: 0xe262, 2: 0xe263 };
const DOT = 0xe1e7;
const DIGIT = 0xe080;
/** For one, two … flags, with the stem up. Those for a stem down come directly after each. */
const FLAG = 0xe240;

/** Where the signs of a key stand on a treble staff, in half spaces above the lowest line. */
const SHARPS = [8, 5, 9, 6, 3, 7, 4];
const FLATS = [4, 7, 3, 6, 2, 5, 1];

const HEAD_WIDTH = 1.18;
const STEM = 3.3;

/** Longer notes get more room: how often a sixteenth has to be doubled. */
const doublings = (length: number) => Math.max(0, Math.log2(length / (QUARTER / 4)));

interface MelodyBar {
    /** Null if only others play. */
    voice: Voice | null;
    clefs: { at: number; clef: Element }[];
    /** Where "8va" lines begin and end: how many steps higher than written the notes sound from there. */
    octaves: { at: number; steps: number }[];
}

function octavesIn(measure: Element): MelodyBar['octaves'] {
    return readBar(measure).extras.flatMap(({ at, node }) => {
        const el = node as Element;
        const shift = el.tagName === 'direction' && (Number(textOf(el, 'staff')) || 1) === 1 && all(el, 'octave-shift')[0];
        if (!shift) return [];
        const steps = shift.getAttribute('size') === '15' ? 14 : 7;
        // In MusicXML, "down" means that the notes are written lower than they sound.
        return [{ at, steps: { down: steps, up: -steps }[shift.getAttribute('type') ?? ''] ?? 0 }];
    });
}

/** Two staves have a melody in the upper one. In a piece to strum, it is in the second part. */
function melodyOf(source: string): { state: State; steps: number; bars: MelodyBar[] } | null {
    const { doc, bars: parts } = parseScore(source);
    const firstNotes = (voice: Voice) => voice.events.find(e => sounding(e).length)?.notes[0];
    /** The upper voice of a bar. */
    const upper = (measure: Element) =>
        readBar(measure)
            .voices.filter(v => firstNotes(v) && staffOf(firstNotes(v)!) === 1)
            .sort((a, b) => meanPitch(b) - meanPitch(a))[0] ?? null;
    const measures = parts.slice(isStrummed(doc.documentElement) ? 1 : 0).find(part => part.some(m => readBar(m).voices.some(firstNotes)));
    const first = measures?.findIndex(upper) ?? -1;
    if (!measures || first < 0) return null;
    return {
        state: statesIn(measures.slice(0, first + 1))[first],
        // From a line that began earlier.
        steps: measures.slice(0, first).flatMap(octavesIn).at(-1)?.steps ?? 0,
        // No picture has room for more.
        bars: measures.slice(first, first + 8).map(measure => ({ voice: upper(measure), clefs: clefsIn(measure).filter(c => clefStaff(c.clef) === 1), octaves: octavesIn(measure) }))
    };
}

const clefY = (clef: Element | undefined) => 5 - clefPlace(clef).line;

/** Draws the clef, the key and the time. Returns where they end. */
function addOpening({ signs }: Sketch, state: State): number {
    let x = 1.2;
    const clef = clefIn(state, 1);
    const { sign } = clefPlace(clef);
    signs.push({ x, y: clefY(clef), code: sign === 'G' && clef && textOf(clef, 'clef-octave-change') === '-1' ? CLEF_8 : (CLEFS[sign] ?? CLEFS.G) });
    x += 3.4;
    const fifths = fifthsIn(state);
    // The signs move with the clef, so that they stand on the lines of their notes.
    const higher = bottomLine(undefined) - bottomLine(clef);
    const shift = higher - 7 * Math.round(higher / 7);
    for (const place of (fifths > 0 ? SHARPS : FLATS).slice(0, Math.abs(fifths))) {
        signs.push({ x, y: (8 - place - shift) / 2, code: ACCIDENTALS[Math.sign(fifths)] });
        x += 0.95;
    }
    if (fifths) x += 0.5;
    const { beats, beatType } = readTime(state);
    const [upper, lower] = [beats, beatType].map(String);
    const digits = Math.max(upper.length, lower.length);
    for (const [y, number] of [[1, upper], [3, lower]] as const) {
        const left = x + (digits - number.length) * 0.85;
        for (const [i, digit] of [...number].entries()) signs.push({ x: left + i * 1.7, y, code: DIGIT + Number(digit) });
    }
    return x + digits * 1.7 + 1.1;
}

/** A note or a chord that needs a stem. */
interface Stemmed {
    event: Event;
    x: number;
    /** From the highest to the lowest. */
    ys: number[];
    flags: number;
}

/** Draws the stems of a bar, with flags or beams. */
function addStems(sketch: Sketch, notes: Stemmed[], beat: number) {
    // Neighbours within a beat share a beam.
    const groups: Stemmed[][] = [];
    const beatOf = ({ event }: Stemmed) => Math.floor((event.start + SLACK) / beat);
    for (const note of notes) {
        const last = groups.at(-1)?.at(-1);
        const isTogether = last?.flags && note.flags && Math.abs(last.event.start + last.event.length - note.event.start) <= SLACK && beatOf(last) === beatOf(note);
        if (isTogether) groups.at(-1)!.push(note);
        else groups.push([note]);
    }
    for (const group of groups) addGroup(sketch, group);
}

function addGroup({ signs, lines, beams }: Sketch, group: Stemmed[]) {
    const heads = group.flatMap(n => n.ys);
    const isUp = Math.max(...heads) + Math.min(...heads) > 4;
    const stemX = ({ x }: Stemmed) => x + (isUp ? HEAD_WIDTH - 0.06 : 0.06);
    const [from, to] = [group[0], group[group.length - 1]];
    const outer = ({ ys }: Stemmed) => (isUp ? ys[0] - STEM : ys[ys.length - 1] + STEM);
    const slope = from === to ? 0 : Math.max(-1, Math.min(1, outer(to) - outer(from))) / (stemX(to) - stemX(from));
    // As far out as the note that needs it most.
    const offsets = group.map(n => outer(n) - slope * (stemX(n) - stemX(from)));
    const start = isUp ? Math.min(...offsets) : Math.max(...offsets);
    const endOf = (n: Stemmed) => start + slope * (stemX(n) - stemX(from));
    for (const note of group) lines.push({ x: stemX(note), y: isUp ? note.ys[note.ys.length - 1] : note.ys[0], toX: stemX(note), toY: endOf(note), width: 0.13 });
    if (from === to) {
        if (from.flags) signs.push({ x: stemX(from) - 0.06, y: endOf(from), code: FLAG + 2 * (from.flags - 1) + (isUp ? 0 : 1) });
        return;
    }
    for (let level = 0; level < Math.max(...group.map(n => n.flags)); level++) {
        const down = (isUp ? level : -level) * 0.75 - (isUp ? 0 : 0.5);
        const hasBeam = (n: Stemmed | undefined) => !!n && n.flags > level;
        for (const [i, note] of group.entries()) {
            const next = group[i + 1];
            // The last note of a beam was reached from the one before.
            if (!hasBeam(note) || (!hasBeam(next) && hasBeam(group[i - 1]))) continue;
            // Alone, it gets a short piece that points into the group.
            const toX = hasBeam(next) ? stemX(next) : stemX(note) + (next ? 1 : -1);
            beams.push({ x: stemX(note), y: endOf(note) + down, toX, toY: endOf(note) + slope * (toX - stemX(note)) + down });
        }
    }
}

function sketchMelody(source: string, width: number): Sketch | null {
    const melody = melodyOf(source);
    if (!melody) return null;
    const { state, bars } = melody;
    const result = blank(true);
    const { signs, lines } = result;
    addStaff(result, width, 5, 0, 1);
    let x = addOpening(result, state);
    let bottom = bottomLine(clefIn(state, 1));
    let raised = melody.steps;
    const yOf = (note: Element) => (8 - (lineOf(note)! - raised - bottom)) / 2;
    const fifths = fifthsIn(state);
    const beat = beamBeatIn(state);

    for (const { voice, clefs, octaves } of bars) {
        /** Signs last until the end of the bar. */
        const heard = new Map<number, number>();
        const stemmed: Stemmed[] = [];
        /** Draws the clef that is in force at some time, if it is a new one. */
        const changeClef = (at: number) => {
            const clef = clefs.findLast(c => c.at <= at + SLACK)?.clef;
            if (!clef || bottomLine(clef) === bottom) return;
            bottom = bottomLine(clef);
            signs.push({ x, y: clefY(clef), code: NEW_CLEFS[clefPlace(clef).sign] ?? NEW_CLEFS.G });
            x += 2.8;
        };
        for (const event of voice?.events ?? []) {
            if (x > width) break;
            if (event.isGrace || !event.notes.length) continue;
            changeClef(event.start);
            raised = octaves.findLast(o => o.at <= event.start + SLACK)?.steps ?? raised;
            // The left hand can take over a voice for a while.
            const notes = sounding(event).filter(n => staffOf(n) === 1);
            const { kind, dots } = isBarRest(event.notes[0]) ? { kind: 'whole' as const, dots: 0 } : readLength(event);
            if (isRest(event.notes[0]) && staffOf(event.notes[0]) === 1) signs.push({ x, y: kind === 'whole' ? 1 : 2, code: restSign(kind) });
            const accidentals = notes.filter(n => {
                const line = lineOf(n)!;
                const isNew = alterOf(n) !== (heard.get(line) ?? keyAlter(line, fifths)) && !hasTie(n, 'stop');
                heard.set(line, alterOf(n));
                return isNew;
            });
            for (const note of accidentals) signs.push({ x, y: yOf(note), code: ACCIDENTALS[alterOf(note)] ?? ACCIDENTALS[0] });
            if (accidentals.length) x += 1.15;
            const ys = notes.map(yOf).sort((a, b) => a - b);
            for (const y of ys) signs.push({ x, y, code: HEADS[kind] ?? BLACK_HEAD });
            const ledger = (y: number) => lines.push({ x: x - 0.35, y, toX: x + (kind === 'whole' ? 1.7 : HEAD_WIDTH) + 0.35, toY: y, width: 0.16 });
            for (let y = -1; y >= ys[0]; y--) ledger(y);
            for (let y = 5; y <= ys[ys.length - 1]; y++) ledger(y);
            // Dots stand between the lines.
            for (let i = 0; i < dots; i++) for (const y of ys.length ? ys : isRest(event.notes[0]) ? [1.5] : []) signs.push({ x: x + (ys.length ? 1.6 : 1.4) + i * 0.6, y: Number.isInteger(y) ? y - 0.5 : y, code: DOT });
            if (ys.length && kind !== 'whole') stemmed.push({ event, x, ys, flags: flagsOf(kind) });
            x += 2.3 + 1.05 * doublings(event.length) + dots * 0.3;
        }
        addStems(result, stemmed, beat);
        if (x > width) break;
        // At the end of the bar, for the next one.
        changeClef(Infinity);
        raised = octaves.at(-1)?.steps ?? raised;
        if (voice) {
            lines.push({ x: x + 0.1, y: 0, toX: x + 0.1, toY: 4, width: 0.16 });
            x += 1.2;
        }
    }
    moveIntoView(result);
    return result;
}

/** Very high or low notes move the staff, as far as there is room. */
function moveIntoView({ signs, lines, beams }: Sketch) {
    // Half a head, and a little air.
    const margin = 0.7;
    const [from, to] = [-THUMBNAIL.above / THUMBNAIL.space + margin, (THUMBNAIL.height - THUMBNAIL.above) / THUMBNAIL.space - margin];
    const right = THUMBNAIL.width / THUMBNAIL.space;
    const ys = [...signs.filter(s => s.x < right).map(s => s.y), ...lines.filter(l => l.x < right).flatMap(l => [l.y, l.toY])];
    const [highest, lowest] = [Math.min(...ys), Math.max(...ys)];
    const down = highest < from ? Math.min(from - highest, Math.max(0, to - lowest)) : 0;
    const by = down || (lowest > to ? -Math.min(lowest - to, Math.max(0, highest - from)) : 0);
    if (!by) return;
    for (const sign of signs) sign.y += by;
    for (const line of [...lines, ...beams]) {
        line.y += by;
        line.toY += by;
    }
}

/** The middle of the picture. */
const MIDDLE = (THUMBNAIL.height / 2 - THUMBNAIL.above) / THUMBNAIL.space;

/** Guitars have six strings, and ukuleles four. "clef" says TAB, and "size" makes it fit the lines. */
const TABS = { guitar: { gap: 1.35, clef: 0xe06d, size: 0.92 }, ukulele: { gap: 1.7, clef: 0xe06e, size: 0.9 } };

/** The frets that are played together in a bar, by their time and string. */
function fretsIn(bar: Bar): [start: number, frets: Map<number, number>][] {
    const moments = new Map<number, Map<number, number>>();
    for (const { start, isGrace, notes } of bar.voices.flatMap(v => v.events)) {
        if (isGrace) continue;
        for (const note of notes) {
            const position = readPosition(note);
            if (!position || hasTie(note, 'stop')) continue;
            if (!moments.has(start)) moments.set(start, new Map());
            moments.get(start)!.set(position.string, position.fret);
        }
    }
    return [...moments].sort(([a], [b]) => a - b);
}

function sketchTablature(source: string, instrument: StringInstrument, width: number): Sketch | null {
    const [measures] = parseScore(addStrings(source, instrument)).bars;
    const count = instruments[instrument].tuning.length;
    const { gap, clef, size } = TABS[instrument];
    const top = MIDDLE - ((count - 1) * gap) / 2;
    const result = blank(true);
    addStaff(result, width, count, top, gap);
    result.signs.push({ x: 1.2, y: MIDDLE, code: clef, size: gap * size });
    let x = 7;
    for (const measure of measures) {
        const bar = readBar(measure);
        const moments = fretsIn(bar);
        // It begins with the first notes.
        if (!moments.length && !result.texts.length) continue;
        for (const [i, [start, frets]] of moments.entries()) {
            if (x > width) return result;
            for (const [string, fret] of frets) result.texts.push({ x, y: top + (string - 1) * gap, text: String(fret), size: 1.9, hidesLine: true });
            x += 2 + 0.8 * doublings((moments[i + 1]?.[0] ?? barLength(bar)) - start);
        }
        result.lines.push({ x: x - 0.7, y: top, toX: x - 0.7, toY: top + (count - 1) * gap, width: 0.16 });
        x += 1;
    }
    return result.texts.length ? result : null;
}

/** So many diagrams fit next to each other. */
const DIAGRAMS = 4;
const FRETS = 4;

/** The first chords, each only once. */
function sketchChords(source: string, instrument: StringInstrument, width: number): Sketch | null {
    if (!hasStrumming(source)) return null;
    const score = parseScore(source);
    const strumming = strummingIn(score);
    if (!strumming) return null;
    const fifths = fifthsIn(statesIn(score.bars[0].slice(0, 1))[0]);
    const chords = new Map(strumming.chords.flatMap(({ chord }) => (chord ? [[chordName(chord, fifths), chord] as const] : [])));
    if (!chords.size) return null;
    const result = blank(false);
    const cell = (width - 1.4) / DIAGRAMS;
    const top = (18.5 - THUMBNAIL.above) / THUMBNAIL.space;
    const rowHeight = 1.4;
    for (const [i, [name, chord]] of [...chords].slice(0, DIAGRAMS).entries()) {
        const { frets, barre } = shapeFor(chord, instrument);
        const strings = frets.length;
        const gap = strings > 4 ? 0.9 : 1.2;
        const middle = 0.7 + cell * (i + 0.5);
        const left = middle - ((strings - 1) * gap) / 2;
        const right = left + (strings - 1) * gap;
        // String 1 is at the right.
        const xOf = (string: number) => right - string * gap;
        result.texts.push({ x: middle, y: (7 - THUMBNAIL.above) / THUMBNAIL.space, text: name, size: 2.1 });
        const pressed = frets.filter((f): f is number => !!f);
        const from = Math.max(0, ...pressed) > FRETS ? Math.min(...pressed) : 1;
        for (let s = 0; s < strings; s++) result.lines.push({ x: xOf(s), y: top, toX: xOf(s), toY: top + FRETS * rowHeight, width: 0.2, isFaint: true });
        // The end of the strings is thicker.
        for (let f = 0; f <= FRETS; f++) result.lines.push({ x: left, y: top + f * rowHeight, toX: right, toY: top + f * rowHeight, width: f || from > 1 ? 0.2 : 0.45, isFaint: f > 0 || from > 1 });
        if (from > 1) result.texts.push({ x: left - 1, y: top + rowHeight / 2, text: String(from), size: 1.5 });
        const yOf = (fret: number) => top + (fret - from + 0.5) * rowHeight;
        if (barre) {
            const across = frets.flatMap((f, s) => (f === barre ? [s] : []));
            result.lines.push({ x: xOf(Math.max(...across)), y: yOf(barre), toX: xOf(Math.min(...across)), toY: yOf(barre), width: 0.7 });
        }
        for (const [s, fret] of frets.entries()) {
            const above = top - 0.65;
            if (fret) result.dots.push({ x: xOf(s), y: yOf(fret), radius: 0.42 });
            else if (fret === 0) result.dots.push({ x: xOf(s), y: above, radius: 0.24, isOpen: true });
            else for (const side of [-1, 1]) result.lines.push({ x: xOf(s) - 0.25, y: above - 0.25 * side, toX: xOf(s) + 0.25, toY: above + 0.25 * side, width: 0.13 });
        }
    }
    return result;
}

/** Null if there are no notes. */
export function sketch(source: string, instrument: Instrument, width: number): Sketch | null {
    // Reading a long piece would stop everything else for a moment.
    const beginning = firstBars(source);
    return sketchOf(beginning, instrument, width) ?? (beginning === source ? null : sketchOf(source, instrument, width));
}

/** More than the picture shows, because the best frets at the beginning also depend on what follows. */
const BARS = 32;

/** The first bars of each part. */
function firstBars(source: string): string {
    let count = 0;
    return source.replace(/<part\s|<measure\b[^>]*?(?:\/>|>[\s\S]*?<\/measure>)/g, found => {
        if (found.startsWith('<measure')) return count++ < BARS ? found : '';
        count = 0;
        return found;
    });
}

function sketchOf(source: string, instrument: Instrument, width: number): Sketch | null {
    const forStrings = hasStrings(instrument) ? (sketchChords(source, instrument, width) ?? sketchTablature(source, instrument, width)) : null;
    return forStrings ?? sketchMelody(source, width);
}

/** A picture as a data URL, in black on nothing, so that the app can give it any colour. Empty if there are no notes. */
export async function drawThumbnail(source: string, instrument: Instrument): Promise<string> {
    const { width, height, above, space } = THUMBNAIL;
    const drawing = sketch(source, instrument, width / space);
    if (!drawing) return '';
    const font = await musicFont();
    // Sharp on all phones.
    const scale = 3 * space;
    const canvas = document.createElement('canvas');
    canvas.width = width * 3;
    canvas.height = height * 3;
    const context = canvas.getContext('2d')!;
    context.scale(scale, scale);
    context.translate(0, above / space);
    for (const { x, y, toX, toY, width, isFaint } of drawing.lines) {
        context.globalAlpha = isFaint ? 0.3 : 1;
        context.lineWidth = width;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(toX, toY);
        context.stroke();
    }
    context.globalAlpha = 1;
    for (const { x, y, toX, toY } of drawing.beams) {
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(toX, toY);
        context.lineTo(toX, toY + 0.5);
        context.lineTo(x, y + 0.5);
        context.fill();
    }
    for (const { x, y, code, size = 1 } of drawing.signs) {
        context.font = `${4 * size}px ${font}`;
        context.fillText(String.fromCodePoint(code), x, y);
    }
    for (const { x, y, radius, isOpen } of drawing.dots) {
        context.beginPath();
        context.arc(x, y, radius, 0, 2 * Math.PI);
        context.lineWidth = 0.13;
        if (isOpen) context.stroke();
        else context.fill();
    }
    context.textAlign = 'center';
    for (const { x, y, text, size, hidesLine } of drawing.texts) {
        context.font = `600 ${size}px system-ui, sans-serif`;
        const { width } = context.measureText(text);
        if (hidesLine) context.clearRect(x - width / 2 - 0.15, y - 0.6, width + 0.3, 1.2);
        // Capitals and digits are about 0.7 as high as the font.
        context.fillText(text, x, y + size * 0.36);
    }
    if (!drawing.goesOn) return canvas.toDataURL('image/png');
    // The music goes on, so it fades out at the right.
    const right = width / space;
    const fade = context.createLinearGradient(right - 6, 0, right - 0.5, 0);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(1, 'black');
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = fade;
    context.fillRect(right - 6, -20, 7, 50);
    return canvas.toDataURL('image/png');
}
