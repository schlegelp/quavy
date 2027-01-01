/** Prepares a score for guitar or ukulele: its octave, its strings and its tablature. */
import * as alphaTab from '@coderline/alphatab';
import { hideRest, loadScore } from './alphatab';
import { barLength, isRest, midiOf, readBar, remove, staffOf, writeBar } from './bar';
import { isStrummed } from './score';
import { clefStaff, isPercussion, semitonesIn } from './signs';
import { findPositions, LAST_FRET, type Position, type Times } from './fingering';
import { hasStrings, type Instrument, type PlaySettings, type StringInstrument, type Strings } from './messages';
import { all, child, children, make, textOf } from './xml';

interface Properties {
    name: string;
    /** The open strings as MIDI numbers, starting with string 1. */
    tuning: number[];
    /** Octaves between the notes as they are usually printed and as they sound. */
    octaves: number;
    /** The sound, as a General MIDI program counted from 0. */
    program: number;
}

export const instruments: Record<StringInstrument, Properties> = {
    guitar: { name: 'Guitar', tuning: [64, 59, 55, 50, 45, 40], octaves: -1, program: 24 },
    // The fourth string is higher than the third. There is no ukulele among the usual sounds, see sounds.ts.
    ukulele: { name: 'Ukulele', tuning: [69, 64, 60, 67], octaves: 0, program: 24 }
};

const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function readPosition(note: Element): Position | null {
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
    return transpose ? semitonesIn(transpose) : null;
}

/** Leaves room for corrections, which reach only one of two copies. */
const isMostlyIn = (keys: string[], others: { has(key: string): boolean }) => keys.filter(key => others.has(key)).length >= 0.8 * keys.length;

/**
 * Many files have a second staff with the same music as tablature, which would
 * sound twice. Its positions move to the notes, and the staff goes.
 */
function mergeTablature(part: Element) {
    const clefs = all(part, 'clef');
    const tabs = new Set(clefs.map(clefStaff).filter(staff => clefs.every(c => clefStaff(c) !== staff || textOf(c, 'sign') === 'TAB')));
    if (!tabs.size) return;
    // Only if it is the same music. Otherwise some of it would be lost.
    const starts = { tab: new Set<string>(), other: new Set<string>() };
    for (const [bar, measure] of children(part, 'measure').entries()) {
        for (const { start, notes } of readBar(measure).voices.flatMap(v => v.events))
            for (const note of notes) if (!isRest(note)) starts[tabs.has(staffOf(note)) ? 'tab' : 'other'].add(`${bar}/${start}`);
    }
    if (!isMostlyIn([...starts.tab], starts.other)) return;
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
        for (const staves of all(measure, 'staves')) staves.textContent = String(Number(staves.textContent) - [...tabs].filter(t => t <= Number(staves.textContent)).length);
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
        const twins = others.find(other => notes.length && isMostlyIn(notes.map(([key]) => key), other));
        if (!twins) continue;
        for (const [key, note] of notes) {
            const position = readPosition(note);
            const twin = twins.get(key);
            if (position && twin && !readPosition(twin)) writePosition(twin, position);
        }
        all(score, 'score-part').find(p => p.getAttribute('id') === tab.getAttribute('id'))?.remove();
        tab.remove();
    }
}

/** alphaTab reads fingering numbers as those of a pianist unless the file names another instrument. */
export function setProgram(part: Element, program: number) {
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

/** The entry of a part for one of these instruments, for the list at the top of the file. */
export function partEntry(list: Element, id: string, instrument: StringInstrument): Element {
    const { name, program } = instruments[instrument];
    const entry = make(list, 'score-part');
    entry.setAttribute('id', id);
    const sound = make(entry, 'score-instrument');
    sound.append(make(sound, 'instrument-name', name));
    entry.append(make(entry, 'part-name', name), sound);
    setProgram(entry, program);
    return entry;
}

/**
 * A position for each group of notes that begin together. Each note is a list,
 * because voices can share it. Those in "fixed" stay as they are.
 */
function positionsFor(groups: Element[][][], sounds: number[][], tuning: number[], fixed: (Position | undefined)[][], times: Times[]): (Position | null)[][] {
    const positions = findPositions(sounds, tuning, fixed, times);
    const chains = tiedNotes(groups, sounds);
    if (!chains.length) return positions;
    const taken = groups.map(() => new Set<number>());
    for (const chain of chains) {
        const [g, i] = chain[0];
        const wanted = positions[g][i];
        if (!wanted) continue;
        // The string has to be free wherever the note goes on.
        const free = tuning.flatMap((open, s) => {
            const fret = sounds[g][i] - open;
            return fret >= 0 && fret <= LAST_FRET && !chain.some(([at]) => taken[at].has(s + 1)) ? [{ string: s + 1, fret }] : [];
        });
        const position = free.find(p => p.string === wanted.string) ?? free.sort((a, b) => Math.abs(a.fret - wanted.fret) - Math.abs(b.fret - wanted.fret))[0];
        for (const [at, note] of chain) {
            if (position) taken[at].add(position.string);
            fixed[at] = fixed[at].map(p => (p && p.string === position?.string ? undefined : p));
            fixed[at][note] = position;
        }
    }
    const result = findPositions(sounds, tuning, fixed, times);
    for (const chain of chains) for (const [g, i] of chain) result[g][i] = fixed[chain[0][0]][chain[0][1]] ?? null;
    return result;
}

type At = [group: number, note: number];
const isTied = (note: Element, type: 'start' | 'stop') => [...children(note, 'tie'), ...all(note, 'tied')].some(t => t.getAttribute('type') === type);

/** Notes that are tied to each other. alphaTab also ties a note to the next one in its voice if only the first has the sign. */
function tiedNotes(groups: Element[][][], sounds: number[][]): At[][] {
    let open: { voice: string; sound: number; group: number; chain: { all: At[] } }[] = [];
    const before = new Map<string, number>();
    const chains = new Set<{ all: At[] }>();
    for (const [g, group] of groups.entries()) {
        const begun: typeof open = [];
        const voices = new Set<string>();
        for (const [i, notes] of group.entries()) {
            const sound = sounds[g][i];
            const chain: { all: At[] } = { all: [[g, i]] };
            const voiceOf = (n: Element) => `${staffOf(n)}/${textOf(n, 'voice') || 1}`;
            for (const note of notes) {
                const voice = voiceOf(note);
                voices.add(voice);
                const fits = open.filter(o => o.sound === sound && (isTied(note, 'stop') || (o.voice === voice && o.group === before.get(voice))));
                const from = fits.find(o => o.voice === voice) ?? fits.at(-1);
                if (!from) continue;
                open = open.filter(o => o !== from);
                if (from.chain === chain) continue;
                chain.all = [...from.chain.all, ...chain.all];
                chains.delete(from.chain);
                for (const o of [...open, ...begun]) if (o.chain === from.chain) o.chain = chain;
            }
            if (chain.all.length > 1) chains.add(chain);
            for (const note of notes) if (isTied(note, 'start')) begun.push({ voice: voiceOf(note), sound, group: g, chain });
        }
        open = [...open.filter(o => !begun.some(b => b.voice === o.voice && b.sound === o.sound)), ...begun];
        for (const voice of voices) before.set(voice, g);
    }
    return [...chains].map(c => c.all).sort((a, b) => a[0][0] - b[0][0]);
}

/** How far the notes of a part sound from where they are written, in semitones. */
export function shiftOf(part: Element, instrument: StringInstrument): number {
    const [clef] = all(part, 'clef');
    // A clef with a small 8 below already says that the notes sound lower.
    const isPlain = !clef || (textOf(clef, 'sign') === 'G' && !Number(textOf(clef, 'clef-octave-change')));
    return transpositionOf(part) ?? (isPlain ? instruments[instrument].octaves * 12 : 0);
}

/** Leaves the notes of a file only once, if it also has them as tablature. */
export function dropTablature(score: Element) {
    mergeTablatureParts(score);
    for (const part of children(score, 'part')) mergeTablature(part);
}

/** Expects the bars in the order in which they are played. Returns the score with strings and frets. */
export function addStrings(xml: string, instrument: StringInstrument): string {
    const { tuning, program } = instruments[instrument];
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    mergeTablatureParts(doc.documentElement);
    /** The melody next to chords to strum is for a voice or another instrument. */
    const own = (parts: Element[]) => (isStrummed(doc.documentElement) ? parts.slice(0, 1) : parts);
    for (const part of own(all(doc.documentElement, 'score-part'))) setProgram(part, program);
    for (const part of own(children(doc.documentElement, 'part'))) {
        if (all(part, 'clef').some(isPercussion)) continue;
        mergeTablature(part);
        const measures = children(part, 'measure');
        const shift = shiftOf(part, instrument);

        let attributes = child(measures[0], 'attributes');
        if (!attributes) measures[0].prepend((attributes = make(measures[0], 'attributes')));
        for (const old of all(part, 'staff-details')) old.remove();
        const staves = Number(textOf(attributes, 'staves')) || 1;
        for (let staff = 1; staff <= staves; staff++) attributes.append(staffDetails(attributes, staff, tuning));
        if (transpositionOf(part) === null && shift) {
            const transpose = make(attributes, 'transpose');
            transpose.append(make(transpose, 'chromatic', '0'), make(transpose, 'octave-change', String(shift / 12)));
            attributes.append(transpose);
        }

        // Notes that begin together need different strings, whatever voice they are in.
        const groups: Element[][][] = [];
        const times: Times[] = [];
        let barStart = 0;
        for (const measure of measures) {
            const moments: { time: number; group: Element[][] }[] = [];
            const ends = new Map<Element, number>();
            const bar = readBar(measure);
            for (const { start, length, isGrace, notes } of bar.voices.flatMap(v => v.events)) {
                const sounding = notes.filter(n => !isRest(n));
                if (!sounding.length) continue;
                for (const note of sounding) ends.set(note, barStart + start + length);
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
            for (const { time, group } of moments.sort((a, b) => a.time - b.time)) {
                groups.push(group);
                // Grace notes come half a unit early, but must not count as still sounding.
                times.push({ start: barStart + Math.ceil(time), ends: group.map(shared => Math.max(...shared.map(n => ends.get(n)!))) });
            }
            barStart += barLength(bar);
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
        const positions = positionsFor(groups, sounds, tuning, fixed, times);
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

/** The staves, which alphaTab does not take from the file the way we need them. */
export function setInstrument(score: alphaTab.model.Score, instrument: Instrument, staves: PlaySettings['staves'] = 'both') {
    const isStrings = hasStrings(instrument);
    // Rests would run through the numbers of other voices. See also the player's settings.
    score.stylesheet.tabConfig.rests = { isVisible: false };
    for (const track of score.tracks) {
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

/** Reads a score for an instrument, with its staves. Also returns the file that was made for it. */
export function loadFor(source: string, instrument: Instrument, settings: alphaTab.Settings, staves: PlaySettings['staves'], strums: { hasMelody: boolean } | null): { score: alphaTab.model.Score; xml: string } {
    const xml = hasStrings(instrument) ? addStrings(source, instrument) : source;
    const score = loadScore(xml, settings);
    setInstrument(score, instrument, staves);
    if (strums) setStrumming(score, strums.hasMelody);
    placeWords(settings, !!strums && !strums.hasMelody);
    return { score, xml };
}

/** General MIDI programs, counted from 0. */
const programs: Record<Strings, number> = { nylon: 24, steel: 25 };

function setSound(track: alphaTab.model.Track, program: number) {
    track.playbackInfo.program = program;
    // The importer writes it into the first beat as well, and that one counts.
    const beats = track.staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats)));
    for (const automation of beats.flatMap(b => b.automations)) if (automation.type === alphaTab.model.AutomationType.Instrument) automation.value = program;
}

/** The sound of a guitar or ukulele. In a piece to strum, the melody keeps its own. */
export function setStringSound(score: alphaTab.model.Score, strings: Strings, isStrummed: boolean) {
    for (const track of isStrummed ? score.tracks.slice(0, 1) : score.tracks) if (track.staves.every(s => !s.isPercussion)) setSound(track, programs[strings]);
}

/** The layout of each score view before placeWords() changed it. */
const usualLayouts = new WeakMap<alphaTab.Settings, { left: number; between: number; least: number }>();

/** The invisible staff above the words of a piece without a melody needs no room, so it goes behind the strums. For all other pieces, the layout is the usual one again. */
function placeWords(settings: alphaTab.Settings, isOnlyWords: boolean) {
    const { display } = settings;
    const { engravingSettings } = display.resources;
    const usual = usualLayouts.get(settings) ?? { left: display.padding[0], between: display.trackStaffPaddingBetween, least: engravingSettings.staffContentPadding };
    usualLayouts.set(settings, usual);
    const closer = isOnlyWords ? 45 : 0;
    display.trackStaffPaddingBetween = usual.between - closer;
    // The least distance, which alphaTab would add again.
    engravingSettings.staffContentPadding = usual.least - closer;
    // Long words at the start of a line reach further to the left than the first note.
    display.padding[0] = usual.left + (isOnlyWords ? 16 : 0);
}

const showSlashes = (staff: alphaTab.model.Staff) => Object.assign(staff, { showSlash: true, showStandardNotation: false, showTablature: false });

/** Shows chords to strum as slashes with arrows, below their names and diagrams. The melody has a normal staff. Without a melody, there are only words in its place. */
export function setStrumming(score: alphaTab.model.Score, hasMelody: boolean) {
    const { None, BrushDown, BrushUp } = alphaTab.model.BrushType;
    const { Up } = alphaTab.model.PickStroke;
    score.stylesheet.globalDisplayChordDiagramsInScore = true;
    score.stylesheet.globalDisplayChordDiagramsOnTop = false;
    const [strummed, melody] = score.tracks;
    // From 0 to 16. See also applySound() in the player.
    strummed.playbackInfo.volume = 13;
    melody.playbackInfo.volume = 15;
    // A piano, so that the two can be told apart.
    setSound(melody, 0);
    const [staff] = strummed.staves;
    showSlashes(staff);
    for (const beat of staff.bars.flatMap(bar => bar.voices.flatMap(v => v.beats))) {
        if (beat.pickStroke === alphaTab.model.PickStroke.None) continue;
        const isUp = beat.pickStroke === Up;
        beat.text = isUp ? '↑' : '↓';
        Object.assign(beat, { pickStroke: alphaTab.model.PickStroke.None, brushType: beat.notes.length > 1 ? (isUp ? BrushUp : BrushDown) : None, brushDuration: 60 });
    }
    for (const staff of melody.staves) {
        if (hasMelody) Object.assign(staff, { showStandardNotation: true, showTablature: false });
        else showOnlyWords(staff);
    }
}

/** For a piece without a melody. Of all kinds of staves, this one takes the least room, and nothing of it is drawn. */
function showOnlyWords(staff: alphaTab.model.Staff) {
    const { BarStyle, BarSubElement, Color } = alphaTab.model;
    showSlashes(staff);
    for (const bar of staff.bars) {
        bar.style = new BarStyle();
        for (const element of Object.values(BarSubElement)) if (typeof element === 'number') bar.style.colors.set(element, new Color(0, 0, 0, 0));
        for (const beat of bar.voices.flatMap(v => v.beats)) hideRest(beat);
    }
}
