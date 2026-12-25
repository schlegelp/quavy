/** Prepares a score for guitar or ukulele: its octave, its strings and its tablature. */
import * as alphaTab from '@coderline/alphatab';
import { isRest, midiOf, readBar, remove, staffOf, writeBar } from './bar';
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
    if (!tabs.size || !all(part, 'note').some(note => !tabs.has(staffOf(note)))) return;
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
    }
}

/** Expects the bars in the order in which they are played. Returns the score with strings and frets. */
export function addStrings(xml: string, instrument: StringInstrument): string {
    const { tuning, octaves } = instruments[instrument];
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const part of children(doc.documentElement, 'part')) {
        mergeTablature(part);
        const measures = children(part, 'measure');
        if (!measures.length) continue;
        const [clef] = all(part, 'clef');
        // A clef with a small 8 below already says that the notes sound lower.
        const isPlain = !clef || (textOf(clef, 'sign') === 'G' && !Number(textOf(clef, 'clef-octave-change')));
        const given = transpositionOf(part);
        const shift = given ?? (isPlain ? octaves * 12 : 0);

        let attributes = child(measures[0], 'attributes');
        if (!attributes) measures[0].prepend((attributes = make(measures[0], 'attributes')));
        for (const old of all(part, 'staff-details')) old.remove();
        const staves = Math.max(1, Number(textOf(attributes, 'staves')) || 1);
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
        const free = groups.map(group => group.filter(notes => !notes.every(isRight)));
        for (const note of free.flat(2)) for (const el of [...all(note, 'string'), ...all(note, 'fret')]) el.remove();
        const positions = findPositions(free.map(group => group.map(([note]) => soundOf(note))), tuning);
        for (const [g, group] of free.entries()) {
            for (const [i, notes] of group.entries()) for (const note of notes) if (positions[g][i]) writePosition(note, positions[g][i]!);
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
            // For strings, the number of lines was only a way to tell the number of strings.
            if (isStrings) staff.standardNotationLineCount = 5;
            // alphaTab would invent a tablature for some other instruments.
            staff.showStandardNotation = !isStrings || staves !== 'tablature';
            staff.showTablature = isStrings && staves !== 'notes';
        }
    }
}
