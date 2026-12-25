/** Reads from a score which notes to listen for. */
import type * as alphaTab from '@coderline/alphatab';
import type { Piece } from './follower';

/** "order" has the original bar for every bar shown, because repeats are written out. */
export function pieceOf(score: alphaTab.model.Score, order: number[], tempo: number): Piece {
    const notes: Piece['notes'] = [];
    const staves = score.tracks.flatMap(t => t.staves);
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
    const last = score.masterBars.at(-1)!;
    const end = last.start + last.calculateDuration();
    // Where the music goes back, the player may also go straight on.
    const skips: Piece['skips'] = [];
    for (let i = 0; i + 1 < order.length; i++) {
        if (order[i + 1] === order[i] + 1) continue;
        const next = order.indexOf(order[i] + 1, i + 1);
        if (next > 0) skips.push({ from: bars[i + 1], to: bars[next] });
    }
    return { notes, bars, skips, end, tempo };
}
