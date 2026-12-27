/**
 * Follows someone who plays a known piece, from the sound alone.
 *
 * For every place in the piece and every likely tempo it keeps a probability
 * (a hidden Markov model). Each new bit of sound makes the places that would
 * sound like it more likely. The player can wait anywhere, but the piece is
 * expected in order: a wrong note, a stumble or a noise in the room must not
 * move the score. Only when a place further back has fitted far better for some
 * seconds does it leap there. It never leaps ahead, except over a repeat.
 */

import { addTo, BANDS, centred, compress, dot, Ear, type Moment, shapeOfNote } from './ear';

/** A repeat that the player may leave out. */
export interface Skip {
    from: number;
    to: number;
}

/** All times are in ticks, 960 per quarter note. */
export interface Piece {
    /** The lowest staff is hand 1, all others are hand 0. */
    notes: { midi: number; start: number; end: number; hand: 0 | 1 }[];
    /** Where each bar starts. After a jump, playing goes on from one of these. */
    bars: number[];
    /** Places where the player may leave out a repeat. */
    skips: Skip[];
    end: number;
    /** Expected quarter notes per minute, from each of these places on. The real tempo may be from a third to about twice this. */
    tempos: { from: number; tempo: number }[];
    /** Only for chords to strum, which need a follower of their own. */
    strummed?: {
        /** From each of these places on: the notes, counted from C whatever their octave, or null where nothing is strummed. */
        chords: { from: number; notes: number[] | null }[];
        /** The length of a beat in each bar. */
        beats: number[];
    };
}

export interface Heard {
    tick: number;
    ticksPerSecond: number;
    /** How sure this place is, from 0 to 1. */
    certainty: number;
}

/** Tuned on recordings; see the "Following" part of the plan. */
export const tuning = {
    /** How much the sound of the held notes counts, and how much the start of new ones. */
    sound: 2,
    start: 6,
    /** The cost of hearing a new note where the piece has none. */
    surprise: 3,
    /** A new note is expected to stand out this much. */
    expected: 0.125,
    /** A note counts as new for this many seconds. */
    fresh: 0.15,
    tempoChange: 0.028,
    pause: 0.001,
    /** Share that waits for a note instead of playing on without hearing it. */
    wait: 0.3,
    resume: 0.16,
    /** Chance of a jump at each clear new note, to one of the last bars. Very small: people play in order, and their mistakes must not move the score. */
    near: 4e-9,
    handChange: 0.0005,
    handClarity: 0.3,
    oneHand: 0.05,
    /** How much the sound counts long after a new note, compared with just after it. */
    later: 0.5,
    skip: 0.013,
    /** Loudness of a note after its end, because of the pedal. */
    ring: 0.38,
    /** How fast held notes fade. */
    decay: 2.3,
    /** A sound this clear is taken for a new note. */
    heard: 0.2,
    /** The marker moves on only after a sound that is this much like one of the notes around it. */
    alike: 0.3,
    /** A place further on must be this many times as likely, for this many seconds. The marker then hurries there. */
    convince: 150,
    patience: 2,
    /** The same for a leap back. */
    convinceBack: 1e5,
    patienceBack: 3,
    /** Chance that a new sound is not from the piece at all. */
    noise: 0.12,
    /** Below the first, the sound fits nothing in the piece and does not count; from the second on it counts fully. */
    poor: 0.15,
    good: 0.5
};

/** For the marker of both followers. */
export const markerTuning = {
    /** Sound takes about this long to get here and to be recognised, in seconds. The marker is so much ahead of what was heard. */
    delay: 0.15,
    /** It moves up to this many times as fast as the music. */
    catchUp: 3,
    /** If it is ahead by less than so many ticks, it waits there for the player, for up to so many seconds. */
    ahead: 3840,
    patience: 3
};

/** What the player sees. It catches up instead of leaping, and waits instead of twitching back. */
export class Marker {
    private tick = 0;
    /** For how many results it has been ahead of the player. */
    private early = 0;

    /** "frame" is the time between two results, in seconds. */
    constructor(private readonly frame: number) {}

    putAt(tick: number) {
        this.tick = tick;
        this.early = 0;
    }

    /** "usual" is how far the music is expected to go here from one result to the next, in ticks. */
    glide(heard: Heard, usual: number): Heard {
        const { delay, catchUp, ahead, patience } = markerTuning;
        const goal = heard.tick + heard.ticksPerSecond * delay;
        this.early = goal < this.tick ? this.early + 1 : 0;
        if (this.early && this.tick - goal < ahead && this.early * this.frame < patience) return { ...heard, tick: this.tick, ticksPerSecond: 0 };
        const most = catchUp * usual;
        this.tick = Math.max(this.tick - most, Math.min(this.tick + most, goal));
        return { ...heard, tick: this.tick };
    }
}

/** When to believe that the player is elsewhere, for both followers. */
export class Doubt {
    /** For how many results another place on the same side has been better. */
    private count = 0;
    private wasBack = false;

    /** Another place must be so many times as likely, for so many seconds. The last two are for places further back. */
    constructor(private readonly frame: number, private readonly skips: Skip[], private readonly tuned: { convince: number; patience: number; convinceBack: number; patienceBack: number }) {}

    reset(): 'stay' {
        this.count = 0;
        return 'stay';
    }

    /** Whether to stay near the last place, to hurry on to the other one, or to leap there: only back, or over a repeat. */
    judge(near: Stretch, other: Stretch): 'stay' | 'hurry' | 'leap' {
        const { convince, patience, convinceBack, patienceBack } = this.tuned;
        const isBack = other.at < near.at;
        if (isBack !== this.wasBack) this.count = 0;
        this.wasBack = isBack;
        this.count = other.certainty >= (isBack ? convinceBack : convince) * near.certainty ? this.count + 1 : 0;
        if (this.count * this.frame < (isBack ? patienceBack : patience)) return 'stay';
        this.count = 0;
        return isBack || this.isRepeatBetween(near.at, other.at) ? 'leap' : 'hurry';
    }

    /** Whether the player may have come from one cell to the other by leaving out a repeat, some seconds ago. */
    private isRepeatBetween(from: number, to: number): boolean {
        const beat = 960 / CELL;
        return this.skips.some(s => s.from >= from - 16 * beat && s.from <= from + 2 * beat && to >= s.to - 2 * beat && to <= s.to + 16 * beat);
    }
}

/** The length of one place, in ticks. */
export const CELL = 80;
export const cellAt = (tick: number, cells: number) => Math.max(0, Math.min(cells - 1, Math.round(tick / CELL)));
/** For each place, how much faster than at the start of the piece the music is expected to go. */
export function paceOf({ tempos }: Piece, cells: number): Float64Array {
    return Float64Array.from({ length: cells }, (_, cell) => (tempos.findLast(t => cellAt(t.from, cells) <= cell) ?? tempos[0]).tempo / tempos[0].tempo);
}

/** Less likely places are left out, to save time. */
const SMALL = 1e-15;
const TEMPOS = Array.from({ length: 13 }, (_, i) => 0.36 * 1.16 ** i);

interface Expected {
    /** For each event, the sound of all notes held from then on. */
    held: Float32Array[];
    /** The sound of the new notes alone, or null if this hand has none here. */
    struck: (Float32Array | null)[];
}

export class Follower {
    private readonly ear: Ear;
    private novelty = 0;
    /** The frame in which something was first heard, or 0. */
    private begun = 0;
    /** The certainty over the last seconds since then. */
    private trust = 0;
    /** The last frame that was louder than the room, and the last with a clear new note. */
    private lastSound = 0;
    private lastNote = 0;
    /** The cell where the player was expected to start. */
    private start = 0;
    /** The most likely place, in cells. It may lie between two of them. */
    private place = 0;
    /** The marker may not pass this tick yet. */
    private limit = Infinity;
    private readonly doubt: Doubt;
    private readonly marker: Marker;

    /** Moments at which notes start, as cells, and what they should sound like. */
    private readonly events: number[];
    private readonly expected: Expected[];
    /** How likely each of these is: both hands, or only one of them, as in practice. */
    private readonly chances: Float64Array;
    private readonly usual: Float64Array;
    /** For each cell, the last event (or the number of events before the first one) and the cells since then, at the pace of the start. */
    private readonly eventAt: Int32Array;
    private readonly since: Float64Array;
    /** The cell of the event after each cell. */
    private readonly nextEvent: Int32Array;
    private readonly cells: number;
    private readonly barCells: number[];
    private readonly skipCells: Skip[];
    /** Cells per frame for each tempo, at the start of the piece. The first row is standing still. */
    private readonly speeds: number[];
    /** For each cell, how much faster than at the start of the piece the music is expected to go. */
    private readonly pace: Float64Array;
    private rows: Float64Array[];
    private spare: Float64Array[];
    /** The cells that are possible at any tempo, in order. All others can be passed over. */
    private live: number[] = [];

    constructor(piece: Piece, rate: number) {
        this.ear = new Ear(rate);
        this.marker = new Marker(this.ear.frame);
        this.cells = Math.ceil(piece.end / CELL) + 1;
        const cellOf = (tick: number) => cellAt(tick, this.cells);
        this.barCells = [...new Set(piece.bars.map(cellOf))];
        this.skipCells = piece.skips.map(s => ({ from: cellOf(s.from), to: cellOf(s.to) }));
        this.doubt = new Doubt(this.ear.frame, this.skipCells, tuning);
        const ticksPerSecond = (piece.tempos[0].tempo / 60) * 960;
        this.pace = paceOf(piece, this.cells);
        this.speeds = [0, ...TEMPOS.map(t => t * (ticksPerSecond / CELL) * this.ear.frame)];

        const { notes } = piece;
        const starting = new Map<number, number[]>();
        for (const { start, midi } of notes) {
            const cell = cellOf(start);
            const others = starting.get(cell);
            if (others) others.push(midi);
            else starting.set(cell, [midi]);
        }
        this.events = [...starting.keys()].sort((a, b) => a - b);
        this.eventAt = new Int32Array(this.cells);
        this.since = new Float64Array(this.cells);
        this.nextEvent = new Int32Array(this.cells);
        for (let cell = 0, e = -1; cell < this.cells; cell++) {
            if (this.events[e + 1] === cell) e++;
            this.eventAt[cell] = e < 0 ? this.events.length : e;
            this.since[cell] = e < 0 ? 1e6 : (cell - this.events[e]) / this.pace[cell];
            this.nextEvent[cell] = this.events[e + 1] ?? 1e9;
        }
        const hands = [0, 1].map(hand => notes.filter(n => n.hand === hand)).filter(some => some.length && some.length < notes.length);
        const tones = new Map([...new Set(notes.map(n => n.midi))].map(midi => [midi, this.ear.tone(midi)]));
        this.expected = [notes, ...hands].map(some => this.expect(some, tones, ticksPerSecond));
        this.chances = Float64Array.from(this.expected, (_, i) => (i ? tuning.oneHand : 1 - tuning.oneHand * hands.length));
        this.usual = this.chances.slice();

        const empty = () => this.speeds.map(() => new Float64Array(this.cells));
        this.rows = empty();
        this.spare = empty();
        this.goTo(0);
    }

    /** Expect the player at this place, for example after a tap on the screen. */
    goTo(tick: number) {
        this.start = this.place = cellAt(tick, this.cells);
        this.marker.putAt(this.start * CELL);
        this.doubt.reset();
        for (const row of this.rows) row.fill(0);
        // Just before the note, so that it still has to be heard.
        const waiting = Math.max(0, this.start - 1);
        this.rows[0][waiting] = 1;
        this.live = [waiting];
        this.limit = (this.events.find(cell => cell >= this.start) ?? Infinity) * CELL;
    }

    /** Takes the next sound and gives the newest place, or null if there was too little sound for a new one. */
    push(samples: Float32Array): Heard | null {
        return this.ear.push(samples, moment => this.step(moment));
    }

    // ---------------------------------------------------- What to expect

    /** What these notes should sound like at each event. */
    private expect(notes: Piece['notes'], tones: Map<number, Float32Array>, ticksPerSecond: number): Expected {
        const sorted = [...notes].sort((a, b) => a.start - b.start);
        const result: Expected = { held: [], struck: [] };
        let from = 0;
        for (const cell of this.events) {
            const now = cell * CELL;
            const perSecond = ticksPerSecond * this.pace[cell];
            const held = new Float32Array(BANDS);
            const struck = new Float32Array(BANDS);
            let isNew = false;
            while (sorted[from] && now - sorted[from].start > 8 * perSecond) from++;
            for (let i = from; i < sorted.length && cellAt(sorted[i].start, this.cells) <= cell; i++) {
                const { midi, start, end } = sorted[i];
                const tone = tones.get(midi)!;
                if (cellAt(start, this.cells) === cell) {
                    addTo(struck, tone, 1);
                    isNew = true;
                }
                const age = Math.max(0, now - start) / perSecond;
                // After its end a note may still sound a little, because of the pedal.
                const over = Math.max(0, now - end + 1) / perSecond;
                const loudness = Math.exp(-age * tuning.decay * 2 ** ((midi - 60) / 24)) * (over > 0 ? tuning.ring * Math.exp(-over * 2) : 1);
                if (loudness > 0.02) addTo(held, tone, loudness ** 2);
            }
            result.held.push(centred(compress(held.map(Math.sqrt), Math.sqrt(Math.max(...held)))));
            result.struck.push(isNew ? centred(compress(struck.map(Math.sqrt), Math.sqrt(Math.max(...struck)))) : null);
        }
        return result;
    }

    // ------------------------------------------------------------- Place

    private step(moment: Moment): Heard {
        const { sound, start, surprise, expected, fresh, later, noise } = tuning;
        const { loudest, room } = moment;
        const { frame, frames } = this.ear;
        if (!this.begun) {
            // Until something stands out from the room, nobody plays yet.
            if (loudest <= room) return { tick: this.place * CELL, ticksPerSecond: 0, certainty: 1 };
            this.begun = this.lastNote = frames;
            this.trust = 0;
        } else if ((this.lastNote - this.begun) * frame < 0.5 && (frames - this.lastSound) * frame > 2) {
            // One short sound and then silence: it was only a page or a chair.
            this.begun = 0;
            this.goTo(this.start * CELL);
            return { tick: this.place * CELL, ticksPerSecond: 0, certainty: 1 };
        } else if ((frames - this.begun) * frame < 10 && loudest > this.ear.peak * 6 && this.trust < 0.8) {
            // Something far louder soon after that is the real beginning, unless the notes before it fitted well.
            this.goTo(this.start * CELL);
        }
        if (loudest > room) this.lastSound = frames;
        const { now, rise, clarity } = this.ear.compare(moment);
        this.novelty = Math.max(clarity, this.novelty * 0.9);
        const loudness = Math.min(1, loudest / this.ear.peak / 0.03);
        const shape = centred(now);
        const riseShape = shapeOfNote(rise);

        const { cells, eventAt, since, chances } = this;
        const count = this.events.length;
        this.move(clarity);
        const { poor, good } = tuning;
        const trusted = Math.max(0, Math.min(1, (this.closest(shape, good) - poor) / (good - poor)));
        const weight = sound * loudness * (later + (1 - later) * this.novelty) * trusted;
        // Add up the places for each event, because all of them share the same fit.
        const freshPlaces = new Float64Array(count + 1);
        const oldPlaces = new Float64Array(count + 1);
        const reaches = this.speeds.map(speed => (speed ? Math.max(1, Math.round((fresh / frame) * speed)) : 0));
        const possible = new Uint8Array(cells);
        for (const [r, row] of this.rows.entries()) {
            const reach = reaches[r];
            for (let cell = 0; cell < cells; cell++) {
                const p = row[cell];
                if (p === 0) continue;
                if (p < SMALL) row[cell] = 0;
                else {
                    (since[cell] < reach ? freshPlaces : oldPlaces)[eventAt[cell]] += p;
                    possible[cell] = 1;
                }
            }
        }
        this.live = [];
        for (let cell = 0; cell < cells; cell++) if (possible[cell]) this.live.push(cell);
        const silent = noise + (1 - noise) * Math.exp(-surprise * clarity);
        // How well each event fits, just after its notes start and later on.
        const fits = this.expected.map(({ held, struck }) => {
            const whenFresh = new Float64Array(count + 1);
            const whenOld = new Float64Array(count + 1);
            let sumFresh = 0;
            let sumOld = 0;
            for (let e = 0; e < count; e++) {
                if (!freshPlaces[e] && !oldPlaces[e]) continue;
                const fit = Math.exp(weight * dot(shape, held[e]));
                const notes = struck[e];
                whenOld[e] = fit * silent;
                whenFresh[e] = notes ? fit * Math.exp(start * (clarity * dot(riseShape, notes) - expected)) : whenOld[e];
                sumFresh += freshPlaces[e] * whenFresh[e];
                sumOld += oldPlaces[e] * whenOld[e];
            }
            // Before the first note there should be silence.
            whenFresh[count] = whenOld[count] = silent;
            const all = sumFresh + freshPlaces[count] * silent + (sumOld + oldPlaces[count] * silent);
            return { whenFresh, whenOld, all };
        });
        const all = fits.map(fit => fit.all);
        const total = all.reduce((sum, v, i) => sum + v * chances[i], 0);
        const freshFit = new Float64Array(count + 1);
        const oldFit = new Float64Array(count + 1);
        for (const [i, { whenFresh, whenOld }] of fits.entries()) {
            addTo(freshFit, whenFresh, chances[i] / total);
            addTo(oldFit, whenOld, chances[i] / total);
        }
        for (const [r, row] of this.rows.entries()) {
            const reach = reaches[r];
            for (const cell of this.live) {
                row[cell] *= (since[cell] < reach ? freshFit : oldFit)[eventAt[cell]];
            }
        }
        // The player may change between one hand and both at any time.
        // Silence says nothing about the hands, so only clear new notes count.
        if (clarity > tuning.handClarity) {
            const { handChange } = tuning;
            for (let i = 0; i < chances.length; i++) chances[i] = ((chances[i] * all[i]) / total) * (1 - handChange) + handChange * this.usual[i];
        }
        const heard = this.best();
        this.trust += (heard.certainty - this.trust) * 0.04;
        if (clarity > tuning.heard) this.lastNote = frames;
        // In a pause the likely places slowly run ahead. Show no more than the next note until a new one is heard.
        if ((clarity > tuning.heard && this.isExpected(riseShape)) || this.limit === Infinity) {
            this.limit = this.nextEvent[Math.round(this.place)] * CELL;
        }
        const usual = this.speeds[this.speeds.length >> 1] * this.pace[Math.round(this.place)] * CELL;
        return this.marker.glide(heard.tick < this.limit ? heard : { ...heard, tick: this.limit, ticksPerSecond: 0 }, usual);
    }

    /** How much a sound is like the most similar place of the piece. The search ends when that is "enough". */
    private closest(shape: Float32Array, enough: number): number {
        const { held } = this.expected[0];
        // It is mostly found near the marker.
        const here = this.eventAt[Math.round(this.place)];
        let most = -Infinity;
        for (let i = 0; i < held.length && most < enough; i++) most = Math.max(most, dot(shape, held[(here + i) % held.length]));
        return most;
    }

    /** Whether a new sound is like one of the notes around the marker, and not a noise in the room. */
    private isExpected(rise: Float32Array): boolean {
        const next = this.events.findIndex(cell => cell >= Math.round(this.place));
        const from = next < 0 ? this.events.length : next;
        return this.expected[0].struck.slice(Math.max(0, from - 2), from + 3).some(notes => notes && dot(rise, notes) > tuning.alike);
    }

    /** Moves every possibility on by one frame. */
    private move(clarity: number) {
        const { tempoChange, pause, wait, resume, near, skip } = tuning;
        const { rows, spare, cells, speeds, pace, live } = this;
        for (const row of spare) row.fill(0);
        const still = spare[0];
        const playing = speeds.length - 1;
        for (let r = 1; r <= playing; r++) {
            const row = rows[r];
            const to = spare[r];
            const slower = spare[Math.max(1, r - 1)];
            const faster = spare[Math.min(playing, r + 1)];
            for (const cell of live) {
                const p = row[cell];
                if (p === 0) continue;
                const speed = speeds[r] * pace[cell];
                const whole = Math.floor(speed);
                const part = speed - whole;
                still[cell] += p * pause;
                const next = this.nextEvent[cell];
                for (let i = 0; i < 2; i++) {
                    let q = p * (1 - pause) * (i ? part : 1 - part);
                    const step = Math.min(cells - 1, cell + whole + i);
                    // A new note on the way: some wait in front of it until it is heard.
                    if (step >= next) {
                        still[next - 1] += q * wait;
                        q *= 1 - wait;
                    }
                    to[step] += q * (1 - 2 * tempoChange);
                    slower[step] += q * tempoChange;
                    faster[step] += q * tempoChange;
                }
            }
        }
        const row = rows[0];
        for (let cell = 0; cell < cells; cell++) {
            const p = row[cell];
            if (p === 0) continue;
            still[cell] += p * (1 - resume);
            // The first cell has no cell before it to wait in, so waiting there needs a note of its own.
            const next = Math.min(cells - 1, this.start === 0 && cell === 0 ? 0 : cell + 1);
            for (let r = 1; r <= playing; r++) spare[r][next] += (p * resume) / playing;
        }
        for (const { from, to } of this.skipCells) {
            for (let r = 1; r <= playing; r++) {
                for (let cell = from; cell < Math.min(cells, from + Math.ceil(speeds[r] * pace[from])); cell++) {
                    const p = spare[r][cell] * skip;
                    spare[r][cell] -= p;
                    spare[r][to] += p;
                }
            }
        }
        // Jumps go to one of the bars nearby, mostly back, to try it again.
        const here = this.barCells.findLastIndex(cell => cell <= this.place);
        const chance = (Math.max(0, clarity - 0.3) * near) / playing / 11;
        for (const cell of this.barCells.slice(Math.max(0, here - 8), here + 3)) {
            for (let r = 1; r <= playing; r++) spare[r][cell] += chance;
        }
        this.rows = spare;
        this.spare = rows;
    }

    /**
     * The most likely place. Music repeats itself, so for a moment another
     * place may fit just as well. The result therefore stays near the last one
     * until another place has been clearly better for a while.
     */
    private best(): Heard {
        const { cells, rows } = this;
        const sum = new Float64Array(cells + 1);
        for (const row of rows) for (const cell of this.live) sum[cell + 1] += row[cell];
        for (let cell = 0; cell < cells; cell++) sum[cell + 1] += sum[cell];
        // The stretch of one quarter note with the highest probability.
        const reach = Math.min(cells, 960 / CELL);
        const bestIn = (from: number, to: number) => bestStretch(sum, reach, from, to);
        let found = bestIn(0, cells - reach);
        const near = bestIn(Math.round(this.place) - 2 * reach, Math.round(this.place) + reach);
        const elsewhere = Math.abs(found.at - near.at) > reach;
        const verdict = elsewhere ? this.doubt.judge(near, found) : this.doubt.reset();
        if (verdict !== 'stay') {
            // The limit was for the old place.
            this.limit = Infinity;
        } else if (elsewhere) {
            // With nothing left nearby, stand still.
            if (near.certainty < 1e-9) return { tick: this.place * CELL, ticksPerSecond: 0, certainty: 0 };
            found = near;
        }

        let place = 0;
        let speed = 0;
        for (let cell = found.at; cell < found.at + reach; cell++) {
            for (let r = 0; r < rows.length; r++) {
                place += cell * rows[r][cell];
                speed += this.speeds[r] * this.pace[cell] * rows[r][cell];
            }
        }
        const scale = found.certainty || 1;
        this.place = place / scale;
        if (verdict === 'leap') this.marker.putAt(this.place * CELL);
        return { tick: this.place * CELL, ticksPerSecond: ((speed / scale) * CELL) / this.ear.frame, certainty: found.certainty };
    }
}

/** Some cells in a row, and how likely the player is in one of them. */
interface Stretch {
    at: number;
    certainty: number;
}

/** The most likely stretch of this many cells that begins between two places. "sums" has the probability of all cells before each one. */
export function bestStretch(sums: Float64Array, length: number, from: number, to: number): Stretch {
    let at = Math.max(0, from);
    let certainty = -1;
    for (let c = at; c <= Math.min(sums.length - 1 - length, to); c++) {
        const p = sums[c + length] - sums[c];
        if (p > certainty) [at, certainty] = [c, p];
    }
    return { at, certainty };
}
