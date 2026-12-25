/**
 * Follows someone who strums the chords of a piece.
 *
 * Nobody strums exactly what is written, and many sing along. So this one does
 * not look for single notes. It knows the chord for every place, compares it
 * with the mix of all notes that are heard, whatever their octave, and expects
 * strums on the beats and between them, at a steady tempo. As in follower.ts,
 * it keeps a probability for every place and tempo (a hidden Markov model).
 */
import { BANDS, centred, dot, Ear, LOWEST, type Moment } from './ear';
import type { Heard, Piece } from './follower';

/** Tuned on recordings; see the "Following" part of the plan. */
export const strumTuning = {
    /** How much the mix of notes counts, and how much the beat. */
    chord: 0.8,
    beat: 1.6,
    /** How much a strum is expected on a beat, halfway between two, and on a sixteenth note. */
    onBeat: 1,
    onEighth: 0.75,
    onSixteenth: 0.3,
    /** Below this, a strum speaks against a place. */
    usual: 0.7,
    /** How loud the fifth and the third above each note are, as overtones. */
    fifth: 0.35,
    third: 0.15,
    /** How much high notes count. There the voice is stronger. */
    high: 0.6,
    /** Share of the sound that is kept from one moment to the next. */
    blur: 0.5,
    /** How much the tempo may be off at the start, as a factor, and how easily it changes. */
    spread: 0.15,
    change: 0.02,
    stop: 0.0025,
    /** The same after a strum is overdue. */
    halt: 0.2,
    resume: 0.15,
    /** A strum is overdue after this many times the longest of the usual gaps, but not before this many beats. */
    overdue: 2.2,
    atLeast: 1.2,
    /** The same number of beats as long as the usual gaps are not known. */
    atFirst: 4.5,
    /** Chance at each strum that the player leaves out or adds a beat, or a bar. */
    slip: 2e-5,
    /** Another place must be this many times as likely, for this many seconds. */
    convince: 3,
    patience: 1.4,
    /** The marker moves up to this many times as fast as the music. */
    catchUp: 4,
    /** A sound this clear is taken for a strum. */
    heard: 0.35,
    /** The first strum has to be this much like the first chord. Otherwise it is a noise, unless this many follow. */
    alike: 0.3,
    enough: 4,
    /** After the first strum, another one has to come within this many beats. */
    alone: 9
};

const CELL = 80;
const BEAT = 960 / CELL;
/** Less likely places are left out, to save time. */
const SMALL = 1e-14;
/** Tempos, compared with the expected one. The last row is standing still. */
const TEMPOS = Array.from({ length: 25 }, (_, i) => 1.05 ** (i - 12));
const USUAL = TEMPOS.indexOf(1);
const STILL = TEMPOS.length;

export class ChordFollower {
    private readonly ear: Ear;
    private readonly cells: number;
    /** Cells per moment for each tempo. */
    private readonly speeds: number[];
    /** For each cell, its chord as an index into "shapes", or -1 for none. */
    private readonly chordAt: Int32Array;
    /** How strong each of the twelve notes should be. */
    private readonly shapes: Float32Array[];
    /** For each cell, how much a strum is expected. */
    private readonly grid: Float64Array;
    private readonly first: number;
    private readonly bar: number;
    private rows: Float64Array[];
    private spare: Float64Array[];
    /** All possible cells lie between these two. */
    private from = 0;
    private to = 0;
    private start = 0;
    private hasBegun = false;
    /** The mix of notes that was heard last. */
    private mix: Float32Array | null = null;
    /** The moment of the last strum, and the moments between the strums before it. */
    private lastStrum = 0;
    private gaps: number[] = [];
    private tempo = USUAL;
    /** For how many moments another place has been better. */
    private doubt = 0;
    /** Where the marker is, in ticks. */
    private shown = 0;

    constructor(piece: Piece, rate: number) {
        this.ear = new Ear(rate);
        this.cells = Math.ceil(piece.end / CELL) + 1;
        const ticksPerSecond = (piece.tempos[0].tempo / 60) * 960;
        this.speeds = TEMPOS.map(t => t * (ticksPerSecond / CELL) * this.ear.frame);
        const [one, two = one] = piece.bars.slice(1).map(b => this.cellOf(b));
        this.bar = two > one ? two - one : 4 * BEAT;

        const strums = new Map<number, Set<number>>();
        for (const { start, midi } of piece.notes) {
            const cell = this.cellOf(start);
            strums.set(cell, (strums.get(cell) ?? new Set()).add(midi % 12));
        }
        const order = [...strums].sort((a, b) => a[0] - b[0]);
        this.first = order[0]?.[0] ?? 0;
        this.chordAt = new Int32Array(this.cells).fill(-1);
        const chords: Set<number>[] = [];
        for (const [cell, notes] of order) {
            // A stroke up has only some notes of the chord.
            const known = chords.at(-1);
            if (known && [...notes].every(n => known.has(n))) continue;
            chords.push(notes);
            this.chordAt.fill(chords.length - 1, cell);
        }
        const { fifth, third, onBeat, onEighth, onSixteenth } = strumTuning;
        this.shapes = chords.map(notes => {
            const shape = new Float32Array(12);
            for (const n of notes) {
                shape[n] += 1;
                shape[(n + 7) % 12] += fifth;
                shape[(n + 4) % 12] += third;
            }
            return centred(shape);
        });
        const near = (cell: number, every: number) => Math.exp(-((((cell + every / 2) % every) - every / 2) ** 2) / 2);
        this.grid = Float64Array.from({ length: this.cells }, (_, c) => Math.max(onBeat * near(c, BEAT), onEighth * near(c, BEAT / 2), onSixteenth * near(c, BEAT / 4)));
        const empty = () => Array.from({ length: STILL + 1 }, () => new Float64Array(this.cells));
        this.rows = empty();
        this.spare = empty();
        this.goTo(0);
    }

    /** Expect the player at this place. An upbeat without chords is left out. */
    goTo(tick: number) {
        this.start = Math.max(this.first, this.cellOf(tick));
        this.shown = this.start * CELL;
        this.hasBegun = false;
        this.lastStrum = 0;
        this.gaps = [];
    }

    push(samples: Float32Array): Heard | null {
        return this.ear.push(samples, moment => this.step(moment));
    }

    private cellOf(tick: number): number {
        return Math.max(0, Math.min(this.cells - 1, Math.round(tick / CELL)));
    }

    private begin() {
        this.hasBegun = true;
        for (const row of this.rows) row.fill(0);
        this.to = this.start;
        // Any of the last sounds may have been the first strum, and the player has gone on since then.
        let passed = this.ear.frames - this.lastStrum;
        for (const gap of [...this.gaps].reverse().concat(0)) {
            for (const [r, tempo] of TEMPOS.entries()) {
                const cell = Math.min(this.cells - 1, this.start + Math.round(passed * this.speeds[r]));
                this.rows[r][cell] += Math.exp(-((Math.log(tempo) / strumTuning.spread) ** 2) / 2);
                this.to = Math.max(this.to, cell);
            }
            passed += gap;
        }
        this.from = this.start;
        this.tempo = USUAL;
    }

    private step(moment: Moment): Heard {
        const { chord, beat, usual, high, blur, heard, alike, enough, alone } = strumTuning;
        const { now, clarity } = this.ear.compare(moment);
        const isOverdue = this.countStrums(clarity > heard);

        const mix = new Float32Array(12);
        // Four octaves. What is above them are mostly overtones.
        for (let b = 0; b < Math.min(48, BANDS); b++) mix[(LOWEST + b) % 12] += now[b] * (b < 24 ? 1 : high);
        this.mix = this.mix ? this.mix.map((v, i) => v * blur + mix[i] * (1 - blur)) : mix;
        const sound = centred(this.mix);
        const loudness = Math.min(1, moment.loudest / this.ear.peak / 0.1);
        const fits = this.shapes.map(shape => Math.exp(chord * loudness * dot(sound, shape)));

        const isAlone = !this.gaps.length && this.ear.frames - this.lastStrum > (alone * BEAT) / this.speeds[USUAL];
        if (this.hasBegun && isAlone) this.goTo(this.start * CELL);
        if (!this.hasBegun) {
            // Until something like the first chord stands out from the room, nobody plays yet.
            const first = this.shapes[this.chordAt[this.start]];
            const isStrum = this.lastStrum > 0 && !isAlone && moment.loudest > moment.room && (this.gaps.length >= enough || (!!first && dot(sound, first) > alike));
            if (!isStrum) return { tick: this.shown, ticksPerSecond: 0, certainty: 1 };
            this.begin();
        }

        this.move(clarity, isOverdue);
        const standing = isOverdue ? 1 : Math.exp(-beat * clarity * usual);
        let total = 0;
        for (const [r, row] of this.rows.entries()) {
            for (let c = this.from; c <= this.to; c++) {
                if (row[c] < SMALL) row[c] = 0;
                else {
                    const { [c]: index } = this.chordAt;
                    row[c] *= (index < 0 ? 1 : fits[index]) * (r === STILL ? standing : Math.exp(beat * clarity * (this.grid[c] - usual)));
                    total += row[c];
                }
            }
        }
        const sums = new Float64Array(this.cells + 1);
        for (let c = this.from; c <= this.to; c++) {
            for (const row of this.rows) sums[c + 1] += row[c] /= total;
        }
        while (this.from < this.to && !sums[this.from + 1]) this.from++;
        while (this.to > this.from && !sums[this.to + 1]) this.to--;
        for (let c = 0; c < this.cells; c++) sums[c + 1] += sums[c];
        return this.best(sums);
    }

    /** Returns whether the next strum should have come long ago, so that this must be a pause. */
    private countStrums(isStrum: boolean): boolean {
        const { overdue, atLeast, atFirst } = strumTuning;
        const { frames, frame } = this.ear;
        if (isStrum && (frames - this.lastStrum) * frame > 0.11) {
            if (this.lastStrum) this.gaps.push(frames - this.lastStrum);
            if (this.gaps.length > 6) this.gaps.shift();
            this.lastStrum = frames;
        }
        const inBeat = BEAT / this.speeds[USUAL];
        // The longest one may have been a pause itself.
        const longest = [...this.gaps].sort((a, b) => b - a)[1];
        return frames - this.lastStrum > Math.max(atLeast * inBeat, this.gaps.length < 3 ? atFirst * inBeat : overdue * longest);
    }

    /** Moves every possibility on by one moment. */
    private move(clarity: number, isOverdue: boolean) {
        const { change, stop, halt, resume, slip } = strumTuning;
        const { rows, spare, speeds, cells } = this;
        for (const row of spare) row.fill(0);
        const pause = isOverdue ? halt : stop;
        const slips = clarity > 0.3 ? [BEAT, -BEAT, this.bar, -this.bar] : [];
        for (const [r, speed] of speeds.entries()) {
            const whole = Math.floor(speed);
            const to = [spare[r], spare[Math.max(0, r - 1)], spare[Math.min(STILL - 1, r + 1)]];
            for (let c = this.from; c <= this.to; c++) {
                const p = rows[r][c];
                if (p === 0) continue;
                spare[STILL][c] += p * pause;
                for (let i = 0; i < 2; i++) {
                    const next = Math.min(cells - 1, c + whole + i);
                    const q = p * (1 - pause) * (i ? speed - whole : 1 - speed + whole);
                    to[0][next] += q * (1 - 2 * change);
                    to[1][next] += q * change;
                    to[2][next] += q * change;
                }
                for (const by of slips) if (c + by >= this.first && c + by < cells) spare[r][c + by] += p * slip;
            }
        }
        // After a pause, people go on at about the same tempo.
        const goes = isOverdue ? 0 : resume * clarity;
        for (let c = this.from; c <= this.to; c++) {
            const p = rows[STILL][c];
            if (p === 0) continue;
            spare[STILL][c] += p * (1 - goes);
            for (let d = -3; d <= 3; d++) spare[Math.max(0, Math.min(STILL - 1, this.tempo + d))][c] += (p * goes) / 7;
        }
        const reach = Math.max(this.bar, BEAT, Math.ceil(speeds.at(-1)!) + 1);
        this.from = Math.max(0, this.from - reach);
        this.to = Math.min(cells - 1, this.to + reach);
        this.rows = spare;
        this.spare = rows;
    }

    /** The most likely place near the marker. "sums" has the probability of all cells before each one. */
    private best(sums: Float64Array): Heard {
        const { convince, patience, catchUp } = strumTuning;
        const { cells, rows, speeds } = this;
        const { frame } = this.ear;
        const bestIn = (from: number, to: number) => {
            let at = Math.max(0, from);
            let certainty = -1;
            for (let c = at; c <= Math.min(cells - BEAT, to); c++) {
                const p = sums[c + BEAT] - sums[c];
                if (p > certainty) [at, certainty] = [c, p];
            }
            return { at, certainty };
        };
        const here = Math.round(this.shown / CELL);
        const anywhere = bestIn(0, cells);
        let found = bestIn(here - 2 * BEAT, here + 4 * BEAT);
        this.doubt = anywhere.certainty > convince * found.certainty ? this.doubt + 1 : 0;
        const isElsewhere = this.doubt * frame > patience;
        if (isElsewhere) {
            this.doubt = 0;
            found = anywhere;
        }
        let place = 0;
        let speed = 0;
        let tempo = 0;
        let moving = 0;
        for (let c = found.at; c < Math.min(cells, found.at + BEAT); c++) {
            for (const [r, row] of rows.entries()) {
                place += c * row[c];
                if (r === STILL) continue;
                speed += speeds[r] * row[c];
                tempo += r * row[c];
                moving += row[c];
            }
        }
        if (moving > 1e-6) this.tempo = Math.round(tempo / moving);
        const goal = found.certainty > 1e-9 ? (place / found.certainty) * CELL : this.shown;
        const most = catchUp * speeds[USUAL] * CELL;
        this.shown = isElsewhere ? goal : Math.max(this.shown - most, Math.min(this.shown + most, goal));
        return { tick: this.shown, ticksPerSecond: ((speed / (found.certainty || 1)) * CELL) / frame, certainty: Math.max(0, found.certainty) };
    }
}
