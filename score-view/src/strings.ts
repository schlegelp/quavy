/** Prepares a score for guitar or ukulele: its octave, its strings and its tablature. */
import * as alphaTab from '@coderline/alphatab';
import { readBar, staffOf } from './bar';
import { findPositions, type Position } from './fingering';
import type { Instrument, PlaySettings } from './messages';
import { all, child, children, make, textOf } from './xml';

interface Strings {
    /** The open strings as MIDI numbers, starting with string 1. */
    tuning: number[];
    /** Octaves between the notes as they are usually printed and as they sound. */
    octaves: number;
    /** The sound, as a General MIDI program counted from 0. */
    program: number;
}

const instruments: Record<Exclude<Instrument, 'piano'>, Strings> = {
    guitar: { tuning: [64, 59, 55, 50, 45, 40], octaves: -1, program: 24 },
    // The fourth string is higher than the third. There is no ukulele among the usual sounds.
    ukulele: { tuning: [69, 64, 60, 67], octaves: 0, program: 24 }
};

const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function midiOf(note: Element): number | null {
    const pitch = child(note, 'pitch');
    if (!pitch) return null;
    return steps[textOf(pitch, 'step')] + (Number(textOf(pitch, 'octave')) + 1) * 12 + Math.round(Number(textOf(pitch, 'alter')) || 0);
}

function readPosition(note: Element): Position | null {
    const [string] = all(note, 'string');
    const [fret] = all(note, 'fret');
    return string && fret ? { string: Number(string.textContent), fret: Number(fret.textContent) } : null;
}

function writePosition(note: Element, { string, fret }: Position) {
    const inside = (parent: Element, name: string) => child(parent, name) ?? parent.appendChild(make(parent, name));
    const technical = inside(inside(note, 'notations'), 'technical');
    for (const old of [...children(technical, 'string'), ...children(technical, 'fret')]) old.remove();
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
    const tabs = new Set(all(part, 'clef').flatMap(c => (textOf(c, 'sign') === 'TAB' ? [Number(c.getAttribute('number')) || 1] : [])));
    if (!tabs.size || !all(part, 'note').some(note => !tabs.has(staffOf(note)))) return;
    for (const measure of children(part, 'measure')) {
        const events = readBar(measure).voices.flatMap(v => v.events);
        for (const { start, notes } of events) {
            for (const note of notes) {
                const position = tabs.has(staffOf(note)) && readPosition(note);
                if (!position) continue;
                const twin = events.flatMap(e => (e.start === start ? e.notes : [])).find(n => !tabs.has(staffOf(n)) && midiOf(n) === midiOf(note) && !readPosition(n));
                if (twin) writePosition(twin, position);
            }
        }
        for (const note of children(measure, 'note')) {
            if (!tabs.has(staffOf(note))) continue;
            // The running position in the bar stays right if the time passes without a note.
            if (!child(note, 'chord') && !child(note, 'grace')) {
                const forward = make(measure, 'forward');
                forward.append(make(forward, 'duration', textOf(note, 'duration')));
                measure.insertBefore(forward, note);
            }
            note.remove();
        }
        for (const el of [...all(measure, 'clef'), ...all(measure, 'staff-details')]) if (tabs.has(Number(el.getAttribute('number')) || 1)) el.remove();
        for (const direction of children(measure, 'direction')) if (tabs.has(staffOf(direction))) direction.remove();
        for (const staves of all(measure, 'staves')) staves.textContent = String(Math.max(1, Number(staves.textContent) - tabs.size));
    }
}

/** Expects the bars in the order in which they are played. Returns the score with strings and frets. */
export function addStrings(xml: string, instrument: Exclude<Instrument, 'piano'>): string {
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
            /** For each time the strings that are needed, each with the notes that it plays. */
            const byStart = new Map<string, Element[][]>();
            for (const { start, isGrace, notes } of readBar(measure).voices.flatMap(v => v.events)) {
                const sounding = notes.filter(n => midiOf(n) !== null);
                if (!sounding.length) continue;
                const key = isGrace ? `${start} before ${byStart.size}` : String(start);
                const group = byStart.get(key) ?? [];
                byStart.set(key, group);
                // A note that two voices share is played once.
                const others = [...group];
                for (const note of sounding) {
                    const shared = others.findIndex(o => midiOf(o[0]) === midiOf(note));
                    if (shared < 0) group.push([note]);
                    else others.splice(shared, 1)[0].push(note);
                }
            }
            const time = (key: string) => parseFloat(key) - (key.includes('before') ? 0.5 : 0);
            groups.push(...[...byStart].sort(([a], [b]) => time(a) - time(b)).map(([, notes]) => notes));
        }
        const free = groups.map(group => group.filter(notes => !notes.some(readPosition)));
        const positions = findPositions(free.map(group => group.map(([note]) => midiOf(note)! + shift)), tuning);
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
export function setInstrument(score: alphaTab.model.Score, instrument: Exclude<Instrument, 'piano'>, staves: PlaySettings['staves'] = 'both') {
    for (const track of score.tracks) {
        track.playbackInfo.program = instruments[instrument].program;
        for (const staff of track.staves) {
            // The number of lines was only a way to tell the number of strings.
            staff.standardNotationLineCount = 5;
            staff.showStandardNotation = staves !== 'tablature';
            staff.showTablature = staves !== 'notes';
        }
    }
}

/** For other instruments. Without this, alphaTab invents a tablature for some of them. */
export function hideTablature(score: alphaTab.model.Score) {
    for (const staff of score.tracks.flatMap(t => t.staves)) {
        staff.showStandardNotation = true;
        staff.showTablature = false;
    }
}
