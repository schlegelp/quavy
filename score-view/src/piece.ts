/** Reads from a score which notes to listen for. */
import type * as alphaTab from '@coderline/alphatab';
import type { Piece } from './follower';

/** "order" has the original bar for every bar shown, because repeats are written out. */
export function pieceOf(score: alphaTab.model.Score, order: number[], tempo: number): Piece {
    const notes: Piece['notes'] = [];
    const staves = score.tracks.flatMap(t => t.staves);
    for (const [i, bar] of staves.flatMap((s, i) => s.bars.map(bar => [i, bar] as const))) {
        const hand = i > 0 && i === staves.length - 1 ? 1 : 0;
        for (const beat of bar.voices.flatMap(v => v.beats)) {
            const start = beat.absolutePlaybackStart;
            const end = start + beat.playbackDuration;
            for (const note of beat.notes) {
                // A tied note goes on sounding, so it belongs to the note it is tied to.
                if (note.isTieDestination && note.tieOrigin) {
                    let first = note.tieOrigin;
                    while (first.isTieDestination && first.tieOrigin) first = first.tieOrigin;
                    const known = notes.find(n => n.midi === first.realValue && n.start === first.beat.absolutePlaybackStart);
                    if (known) known.end = Math.max(known.end, end);
                } else notes.push({ midi: note.realValue, start, end, hand });
            }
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
