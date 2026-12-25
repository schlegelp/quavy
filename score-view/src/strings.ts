/** Prepares a score for guitar or ukulele: its octave, its strings and its tablature. */
import * as alphaTab from '@coderline/alphatab';
import { hasTie, isRest, midiOf, readBar, remove, staffOf, writeBar } from './bar';
import { clefStaff } from './signs';
import { findPositions, type Position } from './fingering';
import { hasStrings, type Instrument, type PlaySettings, type StringInstrument } from './messages';
import { all, child, children, make, textOf } from './xml';

interface Properties {
    /** The open strings as MIDI numbers, starting with string 1. */
    tuning: number[];
    /** Octaves between the notes as they are usually printed and as they sound. */
    octaves: number;
    /** The sound, as a General MIDI program counted from 0. */
    program: number;
}

const instruments: Record<StringInstrument, Properties> = {
    guitar: { tuning: [64, 59, 55, 50, 45, 40], octaves: -1, program: 24 },
    // The fourth string is higher than the third. There is no ukulele among the usual sounds.
    ukulele: { tuning: [69, 64, 60, 67], octaves: 0, program: 24 }
};

const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function readPosition(note: Element): Position | null {
    const [string] = all(note, 'string');
    const [fret] = all(note, 'fret');
    return string && fret ? { string: Number(string.textContent), fret: Number(fret.textContent) } : null;
}

function writePosition(note: Element, { string, fret }: Position) {
    const inside = (parent: Element, name: string) => child(parent, name) ?? parent.appendChild(make(parent, name));
    const technical = inside(inside(note, 'notations'), 'technical');
    remove(technical, 'string', 'fret');
    technical.append(make(technical, 'string', String(string)), make(technical, 'fret', String(fret)));
}

/** How far the notes sound from where they are written, in semitones. Null if the file does not say. */
function transpositionOf(part: Element): number | null {
    const [transpose] = all(part, 'transpose');
    return transpose ? (Number(textOf(transpose, 'chromatic')) || 0) + (Number(textOf(transpose, 'octave-change')) || 0) * 12 : null;
}

/**
 * Many files have a second staff with the same music as tablature, which would
 * sound twice. Its positions move to the notes, and the staff goes.
 */
function mergeTablature(part: Element) {
    const tabs = new Set(all(part, 'clef').flatMap(c => (textOf(c, 'sign') === 'TAB' ? [clefStaff(c)] : [])));
    if (!tabs.size || !all(part, 'note').some(note => !tabs.has(staffOf(note)) && !isRest(note))) return;
    for (const measure of children(part, 'measure')) {
        const bar = readBar(measure);
        const events = bar.voices.flatMap(v => v.events);
        for (const { start, notes } of events) {
            for (const note of notes) {
                const position = tabs.has(staffOf(note)) && readPosition(note);
                if (!position) continue;
                const twin = events.flatMap(e => (e.start === start ? e.notes : [])).find(n => !tabs.has(staffOf(n)) && midiOf(n) === midiOf(note) && !readPosition(n));
                if (twin) writePosition(twin, position);
            }
        }
        for (const event of events) event.notes = event.notes.filter(n => !tabs.has(staffOf(n)));
        writeBar(measure, bar);
        for (const clef of all(measure, 'clef')) if (tabs.has(clefStaff(clef))) clef.remove();
        for (const direction of children(measure, 'direction')) if (tabs.has(staffOf(direction))) direction.remove();
        for (const staves of all(measure, 'staves')) staves.textContent = String(Math.max(1, Number(staves.textContent) - tabs.size));
        // The staves that stay are counted from 1 again.
        const numberNow = (staff: number) => staff - [...tabs].filter(t => t < staff).length;
        for (const staff of all(measure, 'staff')) staff.textContent = String(numberNow(Number(staff.textContent)));
        for (const el of ['clef', 'key', 'time', 'transpose', 'staff-details', 'measure-style'].flatMap(name => all(measure, name))) {
            const staff = Number(el.getAttribute('number'));
            if (tabs.has(staff)) el.remove();
            else if (staff) el.setAttribute('number', String(numberNow(staff)));
        }
    }
}

/** Replaces the position of a note by another one, or by none. */
function setPosition(note: Element, position: Position | null) {
    const old = readPosition(note);
    if (old && old.string === position?.string && old.fret === position.fret) return;
    // alphaTab would work out the pitch of a harmonic from the fret, which is not the one in the file.
    const harmonics = all(note, 'harmonic').filter(h => !['base-pitch', 'touching-pitch', 'sounding-pitch'].some(name => child(h, name)));
    for (const el of [...all(note, 'string'), ...all(note, 'fret'), ...harmonics]) el.remove();
    if (position) writePosition(note, position);
}

/** Some programs write the tablature as a part of its own. */
function mergeTablatureParts(score: Element) {
    /** The notes by when and how high they sound. */
    const notesOf = (part: Element) => {
        const shift = transpositionOf(part) ?? 0;
        const found = new Map<string, Element>();
        for (const [bar, measure] of children(part, 'measure').entries())
            for (const { start, notes } of readBar(measure).voices.flatMap(v => v.events)) for (const n of notes) if (!isRest(n)) found.set(`${bar}/${start}/${midiOf(n)! + shift}`, n);
        return found;
    };
    const isTab = (part: Element) => {
        const clefs = all(part, 'clef');
        return clefs.length > 0 && clefs.every(c => textOf(c, 'sign') === 'TAB');
    };
    const parts = children(score, 'part');
    const others = parts.filter(p => !isTab(p)).map(notesOf);
    for (const tab of parts.filter(isTab)) {
        const notes = [...notesOf(tab)];
        const twins = others.find(other => notes.length && notes.every(([key]) => other.has(key)));
        if (!twins) continue;
        for (const [key, note] of notes) {
            const position = readPosition(note);
            if (position && !readPosition(twins.get(key)!)) writePosition(twins.get(key)!, position);
        }
        all(score, 'score-part').find(p => p.getAttribute('id') === tab.getAttribute('id'))?.remove();
        tab.remove();
    }
}

/** alphaTab reads fingering numbers as those of a pianist unless the file names another instrument. */
function setProgram(part: Element, program: number) {
    let midi = child(part, 'midi-instrument');
    if (!midi) {
        let instrument = child(part, 'score-instrument');
        if (!instrument) part.append((instrument = make(part, 'score-instrument')));
        const id = instrument.getAttribute('id') ?? `${part.getAttribute('id')}-I1`;
        part.append((midi = make(part, 'midi-instrument')));
        for (const el of [instrument, midi]) el.setAttribute('id', id);
    }
    remove(midi, 'midi-program');
    midi.append(make(midi, 'midi-program', String(program + 1)));
}

/**
 * A position for each group of notes that begin together. Each note is a list,
 * because voices can share it. Those in "fixed" stay as they are.
 */
function positionsFor(groups: Element[][][], sounds: number[][], tuning: number[], fixed: (Position | undefined)[][]): (Position | null)[][] {
    let positions = findPositions(sounds, tuning, fixed);
    // alphaTab takes the fret of a tied note from the note before, so both need the same string.
    type At = [group: number, note: number];
    const ties: [from: At, to: At][] = [];
    const open = new Map<number, At>();
    for (const [g, group] of groups.entries()) {
        for (const [i, notes] of group.entries()) {
            const from = open.get(sounds[g][i]);
            if (from && notes.some(n => hasTie(n, 'stop'))) ties.push([from, [g, i]]);
            if (notes.some(n => hasTie(n, 'start'))) open.set(sounds[g][i], [g, i]);
        }
    }
    let isMoved = false;
    for (const [from, [g, i]] of ties) {
        const position = positions[from[0]][from[1]];
        if (!position) continue;
        isMoved ||= positions[g][i]?.string !== position.string;
        fixed[g] = fixed[g].map(p => (p?.string === position.string ? undefined : p));
        positions[g][i] = fixed[from[0]][from[1]] = fixed[g][i] = position;
    }
    // The other notes make room.
    if (isMoved) positions = findPositions(sounds, tuning, fixed);
    for (const [from, [g, i]] of ties) positions[g][i] = positions[from[0]][from[1]];
    return positions;
}

/** Expects the bars in the order in which they are played. Returns the score with strings and frets. */
export function addStrings(xml: string, instrument: StringInstrument): string {
    const { tuning, octaves, program } = instruments[instrument];
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    mergeTablatureParts(doc.documentElement);
    for (const part of all(doc.documentElement, 'score-part')) setProgram(part, program);
    for (const part of children(doc.documentElement, 'part')) {
        mergeTablature(part);
        const measures = children(part, 'measure');
        const [clef] = all(part, 'clef');
        // A clef with a small 8 below already says that the notes sound lower.
        const isPlain = !clef || (textOf(clef, 'sign') === 'G' && !Number(textOf(clef, 'clef-octave-change')));
        const given = transpositionOf(part);
        const shift = given ?? (isPlain ? octaves * 12 : 0);

        let attributes = child(measures[0], 'attributes');
        if (!attributes) measures[0].prepend((attributes = make(measures[0], 'attributes')));
        for (const old of all(part, 'staff-details')) old.remove();
        const staves = Number(textOf(attributes, 'staves')) || 1;
        for (let staff = 1; staff <= staves; staff++) attributes.append(staffDetails(attributes, staff, tuning));
        if (given === null && shift) {
            const transpose = make(attributes, 'transpose');
            transpose.append(make(transpose, 'chromatic', '0'), make(transpose, 'octave-change', String(shift / 12)));
            attributes.append(transpose);
        }

        // Notes that begin together need different strings, whatever voice they are in.
        const groups: Element[][][] = [];
        for (const measure of measures) {
            const moments: { time: number; group: Element[][] }[] = [];
            for (const { start, isGrace, notes } of readBar(measure).voices.flatMap(v => v.events)) {
                const sounding = notes.filter(n => !isRest(n));
                if (!sounding.length) continue;
                const time = isGrace ? start - 0.5 : start;
                let moment = isGrace ? undefined : moments.find(m => m.time === time);
                if (!moment) moments.push((moment = { time, group: [] }));
                const { group } = moment;
                const others = [...group];
                for (const note of sounding) {
                    const shared = others.findIndex(o => midiOf(o[0]) === midiOf(note));
                    if (shared < 0) group.push([note]);
                    else others.splice(shared, 1)[0].push(note);
                }
            }
            groups.push(...moments.sort((a, b) => a.time - b.time).map(m => m.group));
        }
        // A position in the file counts only if it fits the note. The note may have been corrected, or the file has another tuning.
        const soundOf = (note: Element) => Math.round(midiOf(note)!) + shift;
        const isRight = (note: Element) => {
            const position = readPosition(note);
            return !!position && tuning[position.string - 1] + position.fret === soundOf(note);
        };
        const fixed = groups.map(group => {
            const used = new Set<number>();
            return group.map(notes => {
                const position = notes.every(isRight) ? readPosition(notes[0])! : undefined;
                if (!position || used.has(position.string)) return undefined;
                used.add(position.string);
                return position;
            });
        });
        const sounds = groups.map(group => group.map(([note]) => soundOf(note)));
        const positions = positionsFor(groups, sounds, tuning, fixed);
        for (const [g, group] of groups.entries()) {
            for (const [i, notes] of group.entries()) for (const note of notes) setPosition(note, positions[g][i]);
        }
    }
    return new XMLSerializer().serializeToString(doc);
}

function staffDetails(parent: Element, staff: number, tuning: number[]): Element {
    const details = make(parent, 'staff-details');
    details.setAttribute('number', String(staff));
    details.append(make(details, 'staff-lines', String(tuning.length)));
    for (const [i, midi] of [...tuning].reverse().entries()) {
        const string = make(details, 'staff-tuning');
        string.setAttribute('line', String(i + 1));
        const name = names[midi % 12];
        string.append(make(string, 'tuning-step', name[0]));
        if (name[1]) string.append(make(string, 'tuning-alter', '1'));
        string.append(make(string, 'tuning-octave', String(Math.floor(midi / 12) - 1)));
        details.append(string);
    }
    return details;
}

/** Sound and staves, which alphaTab does not take from the file the way we need them. */
export function setInstrument(score: alphaTab.model.Score, instrument: Instrument, staves: PlaySettings['staves'] = 'both') {
    const isStrings = hasStrings(instrument);
    for (const track of score.tracks) {
        if (isStrings) track.playbackInfo.program = instruments[instrument].program;
        for (const staff of track.staves) {
            const hasTablature = isStrings && !staff.isPercussion;
            // For strings, the number of lines was only a way to tell the number of strings.
            if (hasTablature) staff.standardNotationLineCount = 5;
            // alphaTab would invent a tablature for some other instruments.
            staff.showStandardNotation = !hasTablature || staves !== 'tablature';
            staff.showTablature = hasTablature && staves !== 'notes';
        }
    }
}
