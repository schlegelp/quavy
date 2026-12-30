/** Reads from a score which notes to listen for. */
import * as alphaTab from '@coderline/alphatab';
import { QUARTER } from './bar';
import { beatOf } from './chords';
import type { Piece } from './follower';
import { type Hand, hasStrings, type Instrument } from './messages';
import { isAudible, type Practice, type Step } from './waiter';

/** "order" has the original bar for every bar shown, because repeats are written out. Of a strummed piece, only the first part is played. */
export function pieceOf(score: alphaTab.model.Score, order: number[], tempo: number, isStrummed = false): Piece {
    const notes: Piece['notes'] = [];
    const staves = (isStrummed ? score.tracks.slice(0, 1) : score.tracks).flatMap(t => t.staves);
    for (const [i, staff] of staves.entries()) {
        const hand = i > 0 && i === staves.length - 1 ? 1 : 0;
        for (const note of staff.bars.flatMap(b => b.voices.flatMap(v => v.beats.flatMap(beat => beat.notes)))) {
            // A tied note goes on sounding, so it belongs to the note it is tied to.
            if (note.isTieDestination && note.tieOrigin) continue;
            let last = note;
            while (last.tieDestination) last = last.tieDestination;
            notes.push({ midi: note.realValue, start: note.beat.absolutePlaybackStart, end: last.beat.absolutePlaybackStart + last.beat.playbackDuration, hand });
        }
    }
    const bars = score.masterBars.map(b => b.start);
    const end = endOf(score);
    // Where the music goes back, the player may also go straight on.
    const skips: Piece['skips'] = [];
    for (let i = 0; i + 1 < order.length; i++) {
        if (order[i + 1] > order[i]) continue;
        // Straight on is what follows the last time through, or a later ending.
        const again = order.findIndex((bar, j) => j > i + 1 && order[j - 1] === order[i] && bar !== order[i + 1]);
        const later = order.indexOf(order[i] + 1, i + 1);
        const next = Math.min(...[again, later].filter(j => j > 0));
        if (next === Infinity) continue;
        // With a first and second ending, this is where the first ending starts: as
        // many bars into this time through as "next" is into the last one.
        const ending = order.lastIndexOf(order[i + 1], i) + next - order.lastIndexOf(order[i + 1], next - 1);
        for (const from of new Set([ending, i + 1])) skips.push({ from: bars[from], to: bars[next] });
    }
    const tempos = temposOf(score, tempo);
    return { notes, bars, skips, end, tempos, ...(isStrummed && { strummed: chordsIn(score, staves[0]) }) };
}

/** How fast the piece goes from which time on. The chosen tempo is for the start, and later changes in the score are in proportion. */
export function temposOf(score: alphaTab.model.Score, tempo: number): Piece['tempos'] {
    const tempos = score.masterBars.flatMap(b => b.tempoAutomations.map(t => ({ from: b.start + t.ratioPosition * b.calculateDuration(), tempo: (t.value / score.tempo) * tempo })));
    if (!tempos.length || tempos[0].from > 0) tempos.unshift({ from: 0, tempo });
    return tempos;
}

export function endOf(score: alphaTab.model.Score): number {
    const last = score.masterBars.at(-1)!;
    return last.start + last.calculateDuration();
}

/** The staves that a player of this instrument reads. If someone sings or plays along, their parts are left out as far as they can be told apart. */
export function playedStaves({ tracks }: alphaTab.model.Score, instrument: Instrument): alphaTab.model.Staff[] {
    const isStrings = hasStrings(instrument);
    const some = [
        // A piano has several staves, or in some files a part for each hand.
        tracks.filter(t => !isStrings && t.staves.length > 1),
        tracks.filter(t => (isStrings ? /guitar|gitarre|ukulele/i : /piano|klavier/i).test(t.name)),
        tracks.filter(t => isStrings && t.staves.length === 1),
        tracks
    ].find(found => found.length)!;
    return some.flatMap(({ staves }) => (staves.length > 2 && isSung(staves[0]) ? staves.slice(1) : staves));
}

const isSung = (staff: alphaTab.model.Staff) => staff.bars.some(b => b.voices.some(v => v.beats.some(beat => beat.lyrics?.length)));

/** The notes to wait for. The first staff is for the right hand, and the last one for the left. */
export function practiceOf(score: alphaTab.model.Score, instrument: Instrument, hand?: Hand): Practice {
    const all = playedStaves(score, instrument);
    const staves = hand && all.length > 1 ? [hand === 'right' ? all[0] : all.at(-1)!] : all;
    /** By where they are written, because grace notes delay the note after them in one hand only. */
    const steps = new Map<number, Step>();
    for (const beat of staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats)))) {
        // Grace notes are too quick to insist on them.
        if (beat.graceType !== alphaTab.model.GraceType.None) continue;
        for (const note of beat.notes) {
            // A tied note goes on sounding, unless it is tied to a grace note.
            const isHeld = note.isTieDestination && note.tieOrigin?.beat.graceType === alphaTab.model.GraceType.None;
            if (isHeld || !note.isVisible || !isAudible(note.realValue)) continue;
            // Groups such as septuplets end a tiny bit beside the next beat.
            const written = Math.round(beat.absoluteDisplayStart);
            const tick = beat.absolutePlaybackStart;
            const step = steps.get(written) ?? { tick, midis: [] };
            steps.set(written, { tick: Math.min(step.tick, tick), midis: [...new Set([...step.midis, note.realValue])] });
        }
    }
    return { steps: [...steps.values()].sort((a, b) => a.tick - b.tick), end: endOf(score) };
}

function chordsIn(score: alphaTab.model.Score, staff: alphaTab.model.Staff): Piece['strummed'] {
    const beats = score.masterBars.map(({ timeSignatureNumerator: beats, timeSignatureDenominator: beatType }) => {
        const beat = beatOf({ beats, beatType });
        // A bar of 3/8 is a single beat, and there are strums within it.
        return beats === 3 && beatType === 8 ? 960 : (beat * 960) / QUARTER;
    });
    // The name of a chord is written wherever it begins, always with a stroke down, which has all its notes.
    const chords = staff.bars.flatMap(bar =>
        bar.voices[0].beats
            .filter(beat => beat.isRest || beat.hasChord)
            .map(beat => ({ from: beat.absolutePlaybackStart, notes: beat.isRest ? null : [...new Set(beat.notes.map(n => n.realValue % 12))].sort((a, b) => a - b) }))
    );
    return { chords, beats };
}
