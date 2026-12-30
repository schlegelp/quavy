/** Moves music to another key, and gives keys their names. */
import { alterOf, isRest, lineOf, midiOfLine, remove, setPitch, staffOf, steps } from './bar';
import { inOctave, isInKey } from './chords';
import type { Key } from './messages';
import { clefStaff, isForDrums, isPercussion, semitonesIn, stateAtStart, writeSign } from './signs';
import { all, child, children, make, textOf } from './xml';

/** Null if there is no telling. */
export type Mode = 'major' | 'minor' | null;

/** With as few sharps or flats as possible. */
export const moveKey = (fifths: number, semitones: number) => (semitones % 12 ? inOctave(fifths + 7 * semitones + 5) - 5 : fifths);

function keyName(fifths: number, mode: Mode): string {
    const tonic = (f: number) => `${'FCGDAEB'[(f + 1 + 14) % 7]}${f > 5 ? '♯' : f < -1 ? '♭' : ''}`;
    const major = `${tonic(fifths)} major`;
    const minor = `${tonic(fifths + 3)} minor`;
    return mode === null ? `${major} / ${minor}` : mode === 'minor' ? minor : major;
}

/** The key of a piece after it has moved. */
export function keyAfter(was: number, semitones: number, mode: Mode): Key {
    const fifths = moveKey(was, semitones);
    return { semitones, name: keyName(fifths, mode), fifths };
}

/** "last" has the pitches of the last bar with notes, and "fifths" its key. */
export function findMode(first: Element, last: number[], fifths: number): Mode {
    const mode = all(first, 'mode')[0]?.textContent?.trim();
    if (mode === 'minor' || mode === 'major') return mode;
    if (!last.length) return null;
    // Most pieces end on their first step.
    const ending = Math.min(...last) % 12;
    const major = inOctave(fifths * 7);
    return ending === major ? 'major' : ending === (major + 9) % 12 ? 'minor' : null;
}

/** Moves a pitch by an interval, so that the notes keep their names in the new key. */
export function transpose(line: number, alter: number, fifths: number, semitones: number): { line: number; alter: number } {
    const change = moveKey(fifths, semitones) - fifths;
    const about = Math.round((semitones * 7) / 12);
    // One fifth is four steps up. Of all lines with that name, take the nearest.
    const lines = about + ((((4 * change - about + 3) % 7) + 7) % 7) - 3;
    return { line: line + lines, alter: midiOfLine(line) + alter + semitones - midiOfLine(line + lines) };
}

export function moveChordName(harmony: Element, fifths: number, semitones: number) {
    for (const name of ['root', 'bass']) {
        const el = child(harmony, name);
        const step = el && steps.indexOf(textOf(el, `${name}-step`));
        if (!el || step === null || step < 0) continue;
        const moved = transpose(28 + step, Number(textOf(el, `${name}-alter`)) || 0, fifths, semitones);
        el.replaceChildren(make(el, `${name}-step`, steps[moved.line % 7]));
        if (moved.alter) el.append(make(el, `${name}-alter`, String(moved.alter)));
    }
    // It shows how to hold the chord on a guitar.
    remove(harmony, 'frame');
}

const signNames = ['flat-flat', 'flat', 'natural', 'sharp', 'double-sharp'];

/** The small signs at a trill or a turn are for the note above or below, which moves too. */
function moveOrnaments(note: Element, line: number, fifths: number, semitones: number) {
    for (const mark of all(note, 'ornaments').flatMap(o => all(o, 'accidental-mark'))) {
        const alter = signNames.indexOf(mark.textContent?.trim() ?? '') - 2;
        const isBelow = mark.getAttribute('placement') === 'below' || mark.previousElementSibling?.tagName === 'mordent';
        const name = alter < -2 ? undefined : signNames[transpose(line + (isBelow ? -1 : 1), alter, fifths, semitones).alter + 2];
        if (name) mark.textContent = name;
        else mark.remove();
    }
}

/** Moves the bars of a part, with their keys and chord names. With "transposed", the distance changes wherever the file says that the notes sound elsewhere than written. */
function move(measures: Element[], semitones: number, transposed: boolean) {
    /** As written. */
    let fifths = 0;
    /** Staves where the pitches only tell which drum it is. */
    const drums = new Set<number>();
    for (const el of measures.flatMap(m => [...m.getElementsByTagName('*')])) {
        if (el.tagName === 'attributes' && transposed) {
            // The standard puts the key first, which already needs this.
            const [sign] = children(el, 'transpose');
            if (sign) semitones = semitonesIn(sign);
        } else if (el.tagName === 'fifths') {
            fifths = Number(el.textContent) || 0;
            el.textContent = String(moveKey(fifths, semitones));
            // It names the signs of the key before, which has moved too.
            if (semitones) remove(el.parentElement!, 'cancel');
        } else if (el.tagName === 'clef') {
            if (isPercussion(el)) drums.add(clefStaff(el));
            else drums.delete(clefStaff(el));
        } else if (el.tagName === 'note' && semitones && !isRest(el) && !drums.has(staffOf(el))) {
            const was = lineOf(el)!;
            const { line, alter } = transpose(was, alterOf(el), fifths, semitones);
            setPitch(el, line, alter);
            moveOrnaments(el, was, fifths, semitones);
        } else if (el.tagName === 'harmony' && semitones) moveChordName(el, fifths, semitones);
    }
}

/** Writes the notes of a clarinet, for example, as they sound. "shift" counts until the file gives another one. */
export const soundAsWritten = (measures: Element[], shift: number) => move(measures, shift, true);

/** Moves all parts of a piece to another key. "was" is the key at the beginning, for parts that do not have one. */
export function moveScore(bars: Element[][], semitones: number, was: number) {
    if (!semitones) return;
    for (const measures of bars) {
        if (!stateAtStart(measures[0]).has('key#') && !isForDrums(measures)) {
            const key = make(measures[0], 'key');
            const [sign] = all(measures[0], 'transpose');
            key.append(make(key, 'fifths', String(sign ? moveKey(was, -semitonesIn(sign)) : was)));
            writeSign(measures[0], key, null);
        }
        move(measures, semitones, false);
        // The signs follow from the pitches. Stems can point the other way now, and fingers fall on other keys.
        for (const note of measures.flatMap(m => all(m, 'note')).filter(n => !isRest(n))) {
            remove(note, 'accidental', 'stem');
            for (const el of all(note, 'fingering')) el.remove();
        }
    }
}

/** How many easier keys there are to choose from. */
const MOST_KEYS = 2;
/** So much less of the notes has to be on black keys. */
const WORTH_IT = 0.03;
/** The lowest and the highest key of a piano. */
const PIANO = [21, 108];
const isBlack = (pitch: number) => !isInKey(pitch, 0);

/** Keys with clearly fewer sharps or flats, the easiest first, and at the end the original. "fifths" has the key of each bar, and "pitches" are all that have to stay on the piano. */
export function easierKeys(fifths: number[], pitches: number[], mode: Mode): Key[] {
    const [low, high] = [Math.min(...pitches), Math.max(...pitches)];
    const choices = Array.from({ length: 12 }, (_, i) => i - 5).map(semitones => ({
        semitones,
        signs: fifths.reduce((sum, f) => sum + Math.abs(moveKey(f, semitones)), 0) / fifths.length,
        black: pitches.filter(p => isBlack(p + semitones)).length / pitches.length
    }));
    const original = choices.find(k => !k.semitones)!;
    // Between keys that are about as easy, the one that sounds most like the original wins.
    const effort = ({ signs, black, semitones }: typeof original) => signs + 2 * black + Math.abs(semitones) * 0.05;
    const easier = choices
        .filter(k => k.signs <= original.signs - 1 && k.black <= original.black - WORTH_IT && low + k.semitones >= PIANO[0] && high + k.semitones <= PIANO[1])
        .sort((a, b) => effort(a) - effort(b))
        .slice(0, MOST_KEYS);
    return [...easier, original].map(k => keyAfter(fifths[0], k.semitones, mode));
}
