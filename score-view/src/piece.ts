/** Reads from a score which notes to listen for. */
import * as alphaTab from '@coderline/alphatab';
import { QUARTER } from './bar';
import { beatOf } from './chords';
import type { Piece } from './follower';
import type { Hand } from './messages';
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
    // The chosen tempo is for the start; later changes in the score are in proportion.
    const tempos = score.masterBars.flatMap(b => b.tempoAutomations.map(t => ({ from: b.start + t.ratioPosition * b.calculateDuration(), tempo: (t.value / score.tempo) * tempo })));
    if (!tempos.length || tempos[0].from > 0) tempos.unshift({ from: 0, tempo });
    return { notes, bars, skips, end, tempos, ...(isStrummed && { strummed: chordsIn(score, staves[0]) }) };
}

export function endOf(score: alphaTab.model.Score): number {
    const last = score.masterBars.at(-1)!;
    return last.start + last.calculateDuration();
}

/** The staves that one player reads: those of the piano if someone sings or plays along with it, and otherwise all. */
export function playedStaves(score: alphaTab.model.Score): alphaTab.model.Staff[] {
    const pianos = score.tracks.filter(t => t.staves.length > 1);
    if (pianos.length) return pianos.flatMap(t => t.staves.slice(-2));
    // Some files have a part for each hand.
    const named = score.tracks.filter(t => /piano|klavier/i.test(t.name));
    return (named.length > 1 ? named : score.tracks).flatMap(t => t.staves);
}

/** The notes to wait for. The first staff is for the right hand, and the last one for the left. */
export function practiceOf(score: alphaTab.model.Score, hand?: Hand): Practice {
    const all = playedStaves(score);
    const staves = hand && all.length > 1 ? [hand === 'right' ? all[0] : all.at(-1)!] : all;
    /** By where they are written, because grace notes delay the note after them in one hand only. */
    const steps = new Map<number, Step>();
    for (const beat of staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats)))) {
        // Grace notes are too quick to insist on them.
        if (beat.graceType !== alphaTab.model.GraceType.None) continue;
        for (const note of beat.notes) {
            if (note.isTieDestination || !note.isVisible || !isAudible(note.realValue)) continue;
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
