/**
 * Follows someone who strums the chords of a piece.
 *
 * Nobody strums exactly what is written, and many sing along. So this one does
 * not look for single notes. It knows the chord for every place, compares it
 * with the mix of all notes that are heard, whatever their octave, and expects
 * strums on the beats and between them, at a steady tempo. As in follower.ts,
 * it keeps a probability for every place and tempo (a hidden Markov model).
 */
import { centred, dot, Ear, LOWEST, type Moment } from './ear';
import { bestStretch, CELL, cellAt, type Heard, isRepeatBetween, Marker, paceOf, type Piece } from './follower';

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
    /** Chance to go straight on where a repeat may be left out. */
    skip: 0.013,
    /** Another place must be this many times as likely, for this many seconds. */
    convince: 3,
    patience: 1.4,
    /** The same for a leap back. */
    convinceBack: 100,
    patienceBack: 3,
    /** A sound this clear is taken for a strum. */
    heard: 0.35,
    /** The first strum has to be this much like the first chord. Otherwise it is a noise, unless this many follow. */
    alike: 0.3,
    enough: 4,
    /** After the first strum, another one has to come within this many beats. */
    alone: 9
};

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
    /** For each cell, how much faster than at the start of the piece the music is expected to go. */
    private readonly pace: Float64Array;
    /** For each cell, its chord as an index into "shapes", or -1 where nothing is strummed. */
    private readonly chordAt: Int32Array;
    /** The chord whose strings may still ring where nothing is strummed. */
    private readonly ringing: Int32Array;
    /** 1 for each cell in or shortly before a silence of the piece. There, a pause cannot be told apart, so the marker goes on. */
    private readonly isQuiet: Uint8Array;
    /** How strong each of the twelve notes should be. */
    private readonly shapes: Float32Array[];
    /** For each cell, how much a strum is expected. */
    private readonly grid: Float64Array;
    private readonly first: number;
    /** Of the usual lengths, in cells. */
    private readonly beat: number;
    private readonly bar: number;
    /** How far one moment can lead. */
    private readonly reach: number;
    private readonly skips: { from: number; to: number }[];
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
    /** The last moment at which the marker was where nothing is strummed. */
    private lastSilence = 0;
    private gaps: number[] = [];
    private tempo = USUAL;
    /** For how many moments another place has been better. */
    private doubt = 0;
    /** The most likely place, in ticks. */
    private place = 0;
    private readonly marker: Marker;

    constructor(piece: Piece, rate: number) {
        const { bars, end } = piece;
        const { chords, beats } = piece.strummed!;
        this.ear = new Ear(rate);
        this.marker = new Marker(this.ear.frame);
        this.cells = Math.ceil(end / CELL) + 1;
        this.pace = paceOf(piece, this.cells);
        const ticksPerSecond = (piece.tempos[0].tempo / 60) * 960;
        this.speeds = TEMPOS.map(t => t * (ticksPerSecond / CELL) * this.ear.frame);
        const [one, two = one] = bars.slice(1).map(b => cellAt(b, this.cells));
        this.bar = two > one ? two - one : 4 * BEAT;
        this.beat = Math.round((beats[1] ?? beats[0]) / CELL);
        this.reach = Math.max(this.beat, this.bar, Math.ceil(this.speeds.at(-1)! * this.pace.reduce((a, b) => Math.max(a, b))) + 1);
        this.skips = piece.skips.map(s => ({ from: cellAt(s.from, this.cells), to: cellAt(s.to, this.cells) }));

        this.chordAt = new Int32Array(this.cells).fill(-1);
        const different: number[][] = [];
        for (const { from, notes } of chords) {
            let index = notes ? different.findIndex(known => known.join() === notes.join()) : -1;
            if (notes && index < 0) index = different.push(notes) - 1;
            this.chordAt.fill(index, cellAt(from, this.cells));
        }
        this.ringing = this.chordAt.slice();
        for (let c = 1; c < this.cells; c++) if (this.ringing[c] < 0) this.ringing[c] = this.ringing[c - 1];
        // The marker can be late when a silence begins, because the strings still ring.
        this.isQuiet = Uint8Array.from(this.chordAt, (_, c) => Number(this.chordAt.subarray(c, c + 2 * BEAT).some(index => index < 0)));
        this.first = Math.max(0, this.chordAt.findIndex(index => index >= 0));
        const { fifth, third, onBeat, onEighth, onSixteenth } = strumTuning;
        this.shapes = different.map(notes => {
            const shape = new Float32Array(12);
            for (const n of notes) {
                shape[n] += 1;
                shape[(n + 7) % 12] += fifth;
                shape[(n + 4) % 12] += third;
            }
            return centred(shape);
        });
        const near = (cell: number, every: number) => Math.exp(-((((cell + every / 2) % every) - every / 2) ** 2) / 2);
        this.grid = new Float64Array(this.cells);
        for (const [i, from] of bars.entries()) {
            const to = bars[i + 1] ?? end;
            // The beats of an upbeat are counted back from the next bar.
            const start = i ? from : to - Math.ceil((to - from) / beats[i]) * beats[i];
            for (let c = cellAt(from, this.cells); c <= cellAt(to, this.cells); c++) {
                const at = c - start / CELL;
                if (this.chordAt[c] >= 0) this.grid[c] = Math.max(onBeat * near(at, beats[i] / CELL), onEighth * near(at, BEAT / 2), onSixteenth * near(at, BEAT / 4));
            }
        }
        const empty = () => Array.from({ length: STILL + 1 }, () => new Float64Array(this.cells));
        this.rows = empty();
        this.spare = empty();
        this.goTo(0);
    }

    /** Expect the player at this place, or at the next chord if nothing is strummed there, as in an upbeat. */
    goTo(tick: number) {
        const cell = cellAt(tick, this.cells);
        const next = this.chordAt.findIndex((index, c) => c >= cell && index >= 0);
        this.start = next < 0 ? cell : next;
        this.place = this.start * CELL;
        this.marker.putAt(this.place);
        this.doubt = 0;
        this.hasBegun = false;
        this.lastStrum = this.lastSilence = 0;
        this.gaps = [];
    }

    push(samples: Float32Array): Heard | null {
        return this.ear.push(samples, moment => this.step(moment));
    }

    private begin() {
        this.hasBegun = true;
        for (const row of this.rows) row.fill(0);
        this.to = this.start;
        // Any of the last sounds may have been the first strum, and the player has gone on since then.
        let passed = this.ear.frames - this.lastStrum;
        for (const gap of [...this.gaps].reverse().concat(0)) {
            for (const [r, tempo] of TEMPOS.entries()) {
                const cell = Math.min(this.cells - 1, this.start + Math.round(passed * this.speeds[r] * this.pace[this.start]));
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
        if (this.hasBegun && this.chordAt[Math.round(this.place / CELL)] < 0) this.lastSilence = this.ear.frames;
        const isOverdue = this.countStrums(clarity > heard);

        const mix = new Float32Array(12);
        // Four octaves. What is above them are mostly overtones.
        for (let b = 0; b < 48; b++) mix[(LOWEST + b) % 12] += now[b] * (b < 24 ? 1 : high);
        this.mix = this.mix ? this.mix.map((v, i) => v * blur + mix[i] * (1 - blur)) : mix;
        const sound = centred(this.mix);
        const loudness = Math.min(1, moment.loudest / this.ear.peak / 0.1);
        const fits = this.shapes.map(shape => Math.exp(chord * loudness * dot(sound, shape)));

        const isAlone = !this.gaps.length && this.ear.frames - Math.max(this.lastStrum, this.lastSilence) > alone * this.inBeat();
        if (this.hasBegun && isAlone) this.goTo(this.start * CELL);
        if (!this.hasBegun) {
            // Until something like the first chord stands out from the room, nobody plays yet.
            const first = this.shapes[this.chordAt[this.start]];
            const isStrum = this.lastStrum > 0 && !isAlone && moment.loudest > moment.room && (this.gaps.length >= enough || (!!first && dot(sound, first) > alike));
            if (!isStrum) return { tick: this.place, ticksPerSecond: 0, certainty: 1 };
            this.begin();
        }

        this.move(clarity, isOverdue);
        const standing = isOverdue ? 1 : Math.exp(-beat * clarity * usual);
        // The same for all tempos.
        const fit = new Float64Array(this.cells);
        const onGrid = new Float64Array(this.cells);
        for (let c = this.from; c <= this.to; c++) {
            const still = fits[this.ringing[c]] ?? 1;
            fit[c] = this.chordAt[c] < 0 ? Math.max(1, still) : still;
            onGrid[c] = Math.exp(beat * clarity * (this.grid[c] - usual));
        }
        let total = 0;
        for (const [r, row] of this.rows.entries()) {
            for (let c = this.from; c <= this.to; c++) {
                if (row[c] < SMALL) row[c] = 0;
                else {
                    row[c] *= fit[c] * (r === STILL ? standing : onGrid[c]);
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

    /** The moments in a quarter note where the marker is. */
    private inBeat(): number {
        return BEAT / (this.speeds[USUAL] * this.pace[Math.round(this.place / CELL)]);
    }

    /** Whether nothing had to be strummed since the last strum. The marker can be a little late, so a short time does not count. */
    private isAfterSilence(): boolean {
        return this.lastSilence > this.lastStrum + this.inBeat();
    }

    /** Returns whether the next strum should have come long ago, so that this must be a pause. */
    private countStrums(isStrum: boolean): boolean {
        const { overdue, atLeast, atFirst } = strumTuning;
        const { frames, frame } = this.ear;
        if (isStrum && (frames - this.lastStrum) * frame > 0.11) {
            if (this.lastStrum && !this.isAfterSilence()) this.gaps.push(frames - this.lastStrum);
            if (this.gaps.length > 6) this.gaps.shift();
            this.lastStrum = frames;
        }
        const inBeat = this.inBeat();
        // After a silence, the first strum should come at once.
        if (this.isAfterSilence()) return frames - this.lastSilence > atLeast * inBeat;
        // The longest one may have been a pause itself.
        const longest = [...this.gaps].sort((a, b) => b - a)[1];
        return frames - this.lastStrum > Math.max(atLeast * inBeat, this.gaps.length < 3 ? atFirst * inBeat : overdue * longest);
    }

    /** Moves every possibility on by one moment. */
    private move(clarity: number, isOverdue: boolean) {
        const { change, stop, halt, resume, slip, skip } = strumTuning;
        const { rows, spare, speeds, pace, isQuiet, cells } = this;
        for (const row of spare) row.fill(0);
        const slips = clarity > 0.3 ? [this.beat, -this.beat, this.bar, -this.bar] : [];
        for (const r of speeds.keys()) {
            const to = [spare[r], spare[Math.max(0, r - 1)], spare[Math.min(STILL - 1, r + 1)]];
            for (let c = this.from; c <= this.to; c++) {
                const p = rows[r][c];
                if (p === 0) continue;
                const speed = speeds[r] * pace[c];
                const whole = Math.floor(speed);
                const pause = isQuiet[c] ? 0 : isOverdue ? halt : stop;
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
        const usually = isOverdue ? 0 : resume * clarity;
        for (let c = this.from; c <= this.to; c++) {
            const p = rows[STILL][c];
            if (p === 0) continue;
            const goes = isQuiet[c] ? resume : usually;
            spare[STILL][c] += p * (1 - goes);
            for (let d = -3; d <= 3; d++) spare[Math.max(0, Math.min(STILL - 1, this.tempo + d))][c] += (p * goes) / 7;
        }
        let furthest = 0;
        for (const { from, to } of this.skips) {
            for (let r = 0; r < STILL; r++) {
                for (let c = from; c < Math.min(cells, from + Math.ceil(speeds[r] * pace[from])); c++) {
                    const p = spare[r][c] * skip;
                    if (p === 0) continue;
                    spare[r][c] -= p;
                    spare[r][to] += p;
                    furthest = Math.max(furthest, to);
                }
            }
        }
        this.from = Math.max(0, this.from - this.reach);
        this.to = Math.min(cells - 1, Math.max(this.to + this.reach, furthest));
        this.rows = spare;
        this.spare = rows;
    }

    /** The most likely place near the marker. "sums" has the probability of all cells before each one. */
    private best(sums: Float64Array): Heard {
        const { convince, patience, convinceBack, patienceBack } = strumTuning;
        const { cells, rows, speeds } = this;
        const { frame } = this.ear;
        const bestIn = (from: number, to: number) => bestStretch(sums, BEAT, from, to);
        const here = Math.round(this.place / CELL);
        const anywhere = bestIn(0, cells);
        let found = bestIn(here - 2 * BEAT, here + 4 * BEAT);
        const isBack = anywhere.at < found.at;
        this.doubt = anywhere.certainty > (isBack ? convinceBack : convince) * found.certainty ? this.doubt + 1 : 0;
        const isElsewhere = this.doubt * frame > (isBack ? patienceBack : patience);
        const isLeap = isElsewhere && (isBack || isRepeatBetween(this.skips, found.at, anywhere.at));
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
        const certainty = Math.max(0, found.certainty);
        if (certainty > 1e-9) this.place = (place / certainty) * CELL;
        if (isLeap) this.marker.putAt(this.place);
        const usual = (speeds[USUAL] * this.pace[here] * CELL) / frame;
        return this.marker.glide({ tick: this.place, ticksPerSecond: ((speed / (certainty || 1)) * CELL) / frame, certainty }, usual);
    }
}
