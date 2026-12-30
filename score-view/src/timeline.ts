import type * as alphaTab from '@coderline/alphatab';

/** Where a moment in the music sits on the page. */
export interface Point {
    tick: number;
    x: number;
    line: number;
    /** The top of the highest note on the upper staff. If only the others play, that of the note before, or else of the staff. */
    top: number;
}

interface Line {
    left: number;
    top: number;
    height: number;
    right: number;
}

/** The last one that is not after this time, or -1. */
export function lastBefore(all: { tick: number }[], tick: number): number {
    let [low, high] = [-1, all.length - 1];
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (all[middle].tick <= tick) low = middle;
        else high = middle - 1;
    }
    return low;
}

/** Links playing time (in ticks, 960 per quarter note) to places in the drawn score. */
export class Timeline {
    readonly points: Point[] = [];
    readonly lines: Line[] = [];
    /** The first point of each line. */
    private readonly starts: Point[] = [];

    constructor(bounds: alphaTab.rendering.BoundsLookup, readonly endTick: number) {
        const byTick = new Map<number, Point>();
        const staffTops: number[] = [];
        bounds.staffSystems.forEach((system, line) => {
            const box = system.realBounds;
            this.lines.push({ left: box.x, top: box.y, height: box.h, right: box.x + box.w });
            for (const bar of system.bars) {
                const [upper] = bar.bars;
                staffTops[line] ??= upper?.visualBounds?.y ?? box.y;
                for (const beat of bar.bars.flatMap(b => b.beats)) {
                    // Grace notes share their time with the main note, so skip them.
                    if (beat.beat.graceType !== 0) continue;
                    const tick = beat.beat.absolutePlaybackStart;
                    const x = beat.onNotesX;
                    const top = beat.notes?.length && upper.beats.includes(beat) ? Math.min(...beat.notes.map(n => n.noteHeadBounds.y)) : Infinity;
                    const known = byTick.get(tick);
                    if (!known) byTick.set(tick, { tick, x, line, top });
                    else if (known.line === line) {
                        known.x = Math.min(known.x, x);
                        known.top = Math.min(known.top, top);
                    }
                }
            }
        });
        // Position must never go backwards within a line.
        for (const point of [...byTick.values()].sort((a, b) => a.tick - b.tick)) {
            const last = this.points.at(-1);
            if (last && (point.line < last.line || (point.line === last.line && point.x <= last.x))) continue;
            if (point.top === Infinity) point.top = last && last.line === point.line ? last.top : staffTops[point.line];
            this.points.push(point);
            if (point.line !== last?.line) this.starts.push(point);
        }
    }

    at(tick: number): Point {
        const { points, lines } = this;
        if (!points.length) return { tick, x: 0, line: 0, top: 0 };
        if (tick <= points[0].tick) return points[0];
        const low = lastBefore(points, tick);
        const from = points[low];
        const next = points[low + 1];
        const toTick = next?.tick ?? this.endTick;
        const toX = next && next.line === from.line ? next.x : lines[from.line].right;
        const share = toTick > from.tick ? Math.min(1, (tick - from.tick) / (toTick - from.tick)) : 0;
        return { tick, x: from.x + (toX - from.x) * share, line: from.line, top: from.top };
    }

    /** How many lines have been played: 2.5 is in the middle of the third line, counted in time. */
    linesAt(tick: number): number {
        const { line } = this.at(tick);
        const i = this.starts.findIndex(p => p.line === line);
        if (i < 0) return 0;
        const [from, to] = this.timeOf(i);
        return line + Math.max(0, Math.min(1, (tick - from) / (to - from || 1)));
    }

    /** The other way round. */
    tickAtLines(lines: number): number {
        const i = this.starts.findLastIndex(p => p.line <= lines);
        if (i < 0) return this.starts[0]?.tick ?? 0;
        const [from, to] = this.timeOf(i);
        return from + (to - from) * Math.min(1, lines - this.starts[i].line);
    }

    private timeOf = (i: number) => [this.starts[i].tick, this.starts[i + 1]?.tick ?? this.endTick];

    /**
     * Position averaged over the surrounding time. Notes are not evenly spaced
     * on paper, so following them exactly would make the ribbon speed up and
     * slow down on every beat.
     */
    smoothX(tick: number, reach: number): number {
        const steps = 16;
        // Continue at the usual speed before the start and after the end.
        const speed = (this.at(this.endTick).x - this.at(0).x) / (this.endTick || 1);
        let sum = 0;
        for (let i = 0; i <= steps; i++) {
            const t = tick + ((i / steps) * 2 - 1) * reach;
            const inside = Math.max(0, Math.min(this.endTick, t));
            sum += this.at(inside).x + (t - inside) * speed;
        }
        return sum / (steps + 1);
    }

    /** The other way round: the time at which smoothX() gives this position. */
    tickAt(x: number, reach: number): number {
        let [low, high] = [0, this.endTick];
        for (let i = 0; i < 24; i++) {
            const middle = (low + high) / 2;
            if (this.smoothX(middle, reach) < x) low = middle;
            else high = middle;
        }
        return high;
    }
}
