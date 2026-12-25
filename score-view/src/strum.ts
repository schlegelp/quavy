/** Writes chords to strum on guitar or ukulele: how to hold them, when to strum, and the part in the file. */
import { barLength, beamAgain, closestLength, type Event, insert, isRest, midiOfLine, put, QUARTER, readBar, setLength, setPitch, silence, writeBar } from './bar';
import { beatOf, chordAt, kinds, spell, tidy } from './chords';
import { type Chord, type Kind, type Pattern, type Placed, type StringInstrument, STRUMMING, type Strumming } from './messages';
import { isStrummed, parseScore, strummingField, writeScore } from './score';
import { beamBeatIn, fifthsIn, readTime, type State, stateAfter, stateAtStart } from './signs';
import { instruments, setProgram } from './strings';
import { all, child, children, make, textOf } from './xml';

// ------------------------------------------------------- Holding a chord

export interface Shape {
    /** From string 1, which is the highest one on a guitar. Null for a string that must not sound. */
    frets: (number | null)[];
    /** The fret on which the first finger lies across several strings. */
    barre: number | null;
    /** How hard it is. The simplest chords have about 1, barre chords on guitar 3 and more. */
    effort: number;
}

/**
 * Written as usual, from string 6 or 4 to string 1, with x for a string that
 * must not sound. Those with a star can move up the neck, with the first finger
 * in place of the end of the strings.
 */
const shapes: Record<StringInstrument, Record<Kind, Record<string, string>>> = {
    guitar: {
        major: { C: 'x32010', D: 'xx0232', E: '022100*', G: '320003', A: 'x02220*' },
        minor: { D: 'xx0231', E: '022000*', A: 'x02210*' },
        dominant: { C: 'x32310', D: 'xx0212', E: '020100*', G: '320001', A: 'x02020*', B: 'x21202' },
        'minor-seventh': { D: 'xx0211', E: '020000*', A: 'x02010*' },
        'major-seventh': { C: 'x32000', D: 'xx0222', E: '021100', F: 'xx3210', G: '320002', A: 'x02120*' },
        'suspended-fourth': { C: 'x33011', D: 'xx0233', E: '022200*', G: '330013', A: 'x02230*' },
        diminished: { D: 'xx0131*', A: 'x0121x*' }
    },
    ukulele: {
        major: { C: '0003*', D: '2220*', F: '2010*', G: '0232*', A: '2100*' },
        minor: { C: '0333*', D: '2210*', E: '0432', F: '1013', 'F#': '2120*', G: '0231*', A: '2000*' },
        dominant: { C: '0001*', E: '1202*', G: '0212*', A: '0100*' },
        'minor-seventh': { D: '2213*', E: '0202*', G: '0211*', A: '0000*' },
        'major-seventh': { C: '0002*', E: '1302*', G: '0222*', A: '1100*', Bb: '3210*' },
        'suspended-fourth': { C: '0013*', D: '0230*', F: '3011', G: '0233*', A: '2200*' },
        diminished: { Eb: '2320*', E: '0401', G: '0131*', Bb: '3101*' }
    }
};
const roots = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** The easiest way to hold a chord. */
export function shapeFor({ root, kind }: Chord, instrument: StringInstrument): Shape {
    const options = Object.entries(shapes[instrument][kind]).flatMap(([name, text]): Shape[] => {
        const up = (root - roots.indexOf(name) + 12) % 12;
        if (up && !text.endsWith('*')) return [];
        const frets = [...text.replace('*', '')].reverse().map(f => (f === 'x' ? null : Number(f) + up));
        const pressed = frets.filter((f): f is number => !!f);
        const across = up ? pressed.filter(f => f === up).length : 0;
        const barre = across > 1 ? up : null;
        const fingers = pressed.length - (barre ? across - 1 : 0);
        return [{ frets, barre, effort: fingers * 0.3 + (barre ? (instrument === 'guitar' ? 2 : 1) : 0) + Math.max(0, Math.max(0, ...pressed) - 3) * 0.5 }];
    });
    return options.reduce((a, b) => (b.effort < a.effort ? b : a));
}

/** The mean effort of all bars, if the piece moves by some semitones. */
export function effortOf(chords: Placed[], instrument: StringInstrument, semitones: number): number {
    let sum = 0;
    let length = 0;
    for (const [i, { bar, at, chord }] of chords.entries()) {
        const next = chords[i + 1] ?? { bar: bar + 1, at: 0 };
        // Close enough, whatever the time signature.
        const bars = next.bar - bar + (next.at - at) / (4 * QUARTER);
        if (!chord) continue;
        sum += bars * shapeFor({ ...chord, root: (chord.root + semitones + 12) % 12 }, instrument).effort;
        length += bars;
    }
    return length ? sum / length : 0;
}

// -------------------------------------------------------------- Patterns

/** Strums are written on eighth notes. */
const GRID = QUARTER / 2;
type Time = ReturnType<typeof readTime>;

export const patterns: Pattern[] = ['chord', 'beat', 'even', 'folk'];

/** D for a stroke down, U for one up, and a point for none, on each eighth note of a full bar. */
export function strokesOf(pattern: Pattern, time: Time): string {
    const beat = beatOf(time) / GRID;
    const count = (time.beats * 8) / time.beatType;
    // Such as 3/16.
    if (pattern === 'chord' || !Number.isInteger(count)) return 'D'.padEnd(Math.floor(count), '.');
    if (pattern === 'beat' || (beat !== 2 && beat !== 3)) return 'D'.padEnd(beat, '.').repeat(count / beat);
    if (beat === 3) return pattern === 'folk' ? 'D.U'.repeat(count / 3) : 'D..'.repeat(count / 3 - 1) + 'D.U';
    let result = '';
    for (let left = count / 2; left > 0; ) {
        const beats = left === 3 || left === 5 ? 3 : Math.min(left, 4);
        result += { 1: 'D.', 2: 'D.DU', 3: pattern === 'folk' ? 'D.DUDU' : 'D.D.DU', 4: pattern === 'folk' ? 'D.DU.UDU' : 'D.DUD.DU' }[beats];
        left -= beats;
    }
    return result;
}

export const patternName = (pattern: Pattern, { beats, beatType }: Time) =>
    ({ chord: 'Once', beat: 'Beats', even: 'Light', folk: beats === 3 && beatType === 4 ? 'Waltz' : 'Folk' })[pattern];

// ---------------------------------------------------------- In the file

function writeField(score: Element, text: string) {
    let field = strummingField(score);
    if (!field) {
        let identification = child(score, 'identification');
        if (!identification) {
            identification = make(score, 'identification');
            const before = ['work', 'movement-number', 'movement-title'];
            score.insertBefore(identification, [...score.children].find(c => !before.includes(c.tagName)) ?? null);
        }
        const list = child(identification, 'miscellaneous') ?? identification.appendChild(make(identification, 'miscellaneous'));
        list.append((field = make(list, 'miscellaneous-field')));
        field.setAttribute('name', STRUMMING);
    }
    field.textContent = text;
}

/** One strum, as a chord with a slash for a head. */
function strumNotes(parent: Element, shape: Shape, isUp: boolean, tuning: number[], fifths: number, tie: { back: boolean; on: boolean }): Element[] {
    // On the way up, the hand reaches only the first strings.
    const played = shape.frets.flatMap((fret, i) => (fret === null || (isUp && i > 2) ? [] : [{ string: i + 1, fret }]));
    return played.map(({ string, fret }, i) => {
        const note = make(parent, 'note');
        if (i) insert(note, make(note, 'chord'));
        const midi = tuning[string - 1] + fret;
        const { step, alter } = spell(midi % 12, fifths);
        setPitch(note, step + 7 * Math.round((midi - alter - midiOfLine(step)) / 12), alter);
        put(note, 'voice', '1');
        put(note, 'notehead', 'slash');
        const notations = make(note, 'notations');
        for (const type of [...(tie.back ? ['stop'] : []), ...(tie.on ? ['start'] : [])]) {
            for (const [name, where] of [['tie', null], ['tied', notations]] as const) {
                const el = make(note, name);
                el.setAttribute('type', type);
                if (where) where.append(el);
                else insert(note, el);
            }
        }
        const technical = make(note, 'technical');
        if (!i && !tie.back) technical.append(make(note, isUp ? 'up-bow' : 'down-bow'));
        technical.append(make(note, 'string', String(string)), make(note, 'fret', String(fret)));
        notations.append(technical);
        insert(note, notations);
        return note;
    });
}

/** The name and the diagram. */
function harmonyFor(parent: Element, chord: Chord, { frets, barre }: Shape, fifths: number): Element {
    const harmony = make(parent, 'harmony');
    harmony.setAttribute('print-frame', 'yes');
    const { step, alter } = spell(chord.root, fifths);
    const root = make(harmony, 'root');
    root.append(make(root, 'root-step', 'CDEFGAB'[step]));
    if (alter) root.append(make(root, 'root-alter', String(alter)));
    const kind = make(harmony, 'kind', chord.kind);
    kind.setAttribute('text', kinds[chord.kind].sign);
    const frame = make(harmony, 'frame');
    frame.append(make(frame, 'frame-strings', String(frets.length)), make(frame, 'frame-frets', '5'));
    const pressed = frets.filter((f): f is number => !!f);
    if (Math.max(0, ...pressed) > 5) frame.append(make(frame, 'first-fret', String(Math.min(...pressed))));
    const across = frets.flatMap((f, i) => (barre && f === barre ? [i] : []));
    for (const [i, fret] of [...frets.entries()].reverse()) {
        if (fret === null) continue;
        const note = make(frame, 'frame-note');
        note.append(make(note, 'string', String(i + 1)), make(note, 'fret', String(fret)));
        if (across.length && (i === across[0] || i === across.at(-1))) {
            const line = make(note, 'barre');
            line.setAttribute('type', i === across[0] ? 'stop' : 'start');
            note.append(line);
        }
        frame.append(note);
    }
    harmony.append(root, kind, frame);
    return harmony;
}

function strumBar(measure: Element, melody: Element, bar: number, chords: Placed[], pattern: Pattern, instrument: StringInstrument, state: State) {
    const length = barLength(readBar(melody));
    const fifths = fifthsIn(state);
    const count = Math.floor(length / GRID);
    const strokes = [...strokesOf(pattern, readTime(state)).padEnd(count, '.')].slice(0, count);
    const starts = new Map<number, Chord | null>([[0, chordAt(chords, bar, 0)]]);
    for (const { bar: b, at, chord } of chords) if (b === bar && at && Math.round(at / GRID) < count) starts.set(Math.round(at / GRID), chord);
    // The hand always comes down on a new chord.
    for (const at of starts.keys()) strokes[at] = 'D';

    const events: Event[] = [];
    const extras = [];
    let chord: Chord | null = null;
    for (let at = 0; at < count; ) {
        const now = starts.get(at);
        if (now !== undefined) {
            chord = now;
            if (chord) extras.push({ at: at * GRID, node: harmonyFor(measure, chord, shapeFor(chord, instrument), fifths) });
        }
        let next = at + 1;
        while (next < count && (strokes[next] === '.' || (!chord && !starts.has(next)))) next++;
        // Bars that are no whole number of eighth notes long end with a longer strum.
        const end = next === count ? length : next * GRID;
        if (!chord) events.push(...silence(at * GRID, end, measure));
        else {
            // Some lengths need two notes with a tie.
            for (let start = at * GRID; start < end; ) {
                const kind = closestLength(end - start);
                const event: Event = { start, length: 0, notes: [make(measure, 'note')], isGrace: false };
                setLength(event, kind);
                // Less than any note is only the end of a badly read bar.
                const isLast = end - start - event.length < QUARTER / 16;
                const tie = { back: start > at * GRID, on: !isLast };
                event.notes = strumNotes(measure, shapeFor(chord, instrument), strokes[at] === 'U', instruments[instrument].tuning, fifths, tie);
                setLength(event, kind);
                if (isLast) {
                    event.length = end - start;
                    for (const note of event.notes) put(note, 'duration', String(event.length));
                }
                events.push(event);
                start += event.length;
            }
        }
        at = next;
    }
    if (!count) events.push(...silence(0, length, measure));
    const voice = { name: '1', events };
    beamAgain(voice, beamBeatIn(state));
    writeBar(measure, { voices: [voice], extras });
}

/** Puts a strummed part above the melody, which has to be the last part. One that is there already is replaced. */
export function addStrumming(doc: Document, instrument: StringInstrument, { pattern, chords }: Strumming) {
    const score = doc.documentElement;
    const melody = children(score, 'part').at(-1)!;
    const [list] = all(score, 'part-list');
    if (isStrummed(score)) {
        child(score, 'part')!.remove();
        child(list, 'score-part')!.remove();
    }
    writeField(score, pattern);

    const entry = child(list, 'score-part')!;
    const name = instrument === 'guitar' ? 'Guitar' : 'Ukulele';
    for (const el of [child(entry, 'part-name'), ...all(entry, 'instrument-name')]) if (el) el.textContent = 'Melody';
    setProgram(entry, 0);
    const own = make(list, 'score-part');
    const part = make(score, 'part');
    for (const el of [own, part]) el.setAttribute('id', 'strum');
    const sound = make(own, 'score-instrument');
    sound.setAttribute('id', 'strum-I1');
    sound.append(make(sound, 'instrument-name', name));
    own.append(make(own, 'part-name', name), sound);
    setProgram(own, instruments[instrument].program);
    list.insertBefore(own, entry);

    const inOrder = tidy(chords);
    let state: State = new Map();
    for (const [i, measure] of children(melody, 'measure').entries()) {
        const now = new Map([...state, ...stateAtStart(measure)]);
        state = stateAfter(state, measure);
        const copy = make(part, 'measure');
        for (const { name, value } of [...measure.attributes]) copy.setAttribute(name, value);
        strumBar(copy, measure, i, inOrder, pattern, instrument, now);
        for (const el of [...children(measure, 'attributes')].reverse()) {
            const attributes = el.cloneNode(true) as Element;
            if (i === 0) for (const clef of children(attributes, 'clef')) clef.replaceChildren(make(clef, 'sign', 'G'), make(clef, 'line', '2'), ...(instrument === 'guitar' ? [make(clef, 'clef-octave-change', '-1')] : []));
            copy.prepend(attributes);
        }
        for (const barline of children(measure, 'barline')) {
            const line = barline.cloneNode(true);
            if (barline.getAttribute('location') === 'left') copy.prepend(line);
            else copy.append(line);
        }
        part.append(copy);
    }
    score.insertBefore(part, melody);
}

/** Reads back what addStrumming() has written. Null for other files. */
export function readStrumming(source: string): Strumming | null {
    const { doc, bars } = parseScore(source);
    if (!isStrummed(doc.documentElement)) return null;
    const pattern = strummingField(doc.documentElement)!.textContent?.trim();
    const chords: Placed[] = [];
    for (const [bar, measure] of bars[0].entries()) {
        const { voices, extras } = readBar(measure);
        // Names are written again in each bar. Where there is a rest, there is no chord.
        for (const { start, notes } of voices.flatMap(v => v.events)) if (notes.length && notes.every(isRest)) chords.push({ bar, at: start, chord: null });
        for (const { at, node } of extras) {
            const harmony = node as Element;
            if (harmony.tagName !== 'harmony') continue;
            const root = child(harmony, 'root')!;
            const pitch = midiOfLine('CDEFGAB'.indexOf(textOf(root, 'root-step'))) + (Number(textOf(root, 'root-alter')) || 0);
            chords.push({ bar, at, chord: { root: (pitch + 12) % 12, kind: textOf(harmony, 'kind') as Kind } });
        }
    }
    return { pattern: patterns.find(p => p === pattern) ?? 'folk', chords: tidy(chords) };
}

/** Puts another chord in one place, up to the next change or the end of the bar. Without "chord", the one before goes on. */
export function changeChord(chords: Placed[], bar: number, at: number, length: number, chord?: Chord | null): Placed[] {
    const others = chords.filter(p => p.bar !== bar || p.at < at || p.at >= at + length);
    const before = chordAt(chords.filter(p => p.bar < bar || (p.bar === bar && p.at < at)), bar, at);
    // The next bars stay as they are.
    return tidy([...others.filter(p => p.bar !== bar + 1 || p.at), { bar, at, chord: chord === undefined ? before : chord }, { bar: bar + 1, at: 0, chord: chordAt(chords, bar + 1, 0) }]);
}

/** The same piece with other chords or another pattern. */
export function strumAgain(source: string, instrument: StringInstrument, strumming: Strumming): string {
    const { doc } = parseScore(source);
    addStrumming(doc, instrument, strumming);
    return writeScore(doc);
}
