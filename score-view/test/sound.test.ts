/// <reference types="node" />
import { readFileSync } from 'node:fs';
import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { playedNotes, recordingsFor, volumeFor, withOnly } from '../src/sounds';
import { readMusicXml } from '../src/musicxml';

const { DynamicValue } = alphaTab.model;

/** One part for each list of markings, with a note for each. */
function tracks(...parts: alphaTab.model.DynamicValue[][]) {
    const notes = (dynamics: alphaTab.model.DynamicValue[]) => dynamics.map(() => `<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`).join('');
    const list = parts.map((_, i) => `<score-part id="P${i}"><part-name/></score-part>`).join('');
    const xml = `<score-partwise><part-list>${list}</part-list>${parts.map((p, i) => `<part id="P${i}"><measure><attributes><divisions>1</divisions></attributes>${notes(p)}</measure></part>`).join('')}</score-partwise>`;
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml));
    score.tracks.forEach((track, i) => track.staves[0].bars[0].voices[0].beats.flatMap(b => b.notes).forEach((note, k) => (note.dynamics = parts[i][k])));
    return score.tracks;
}

describe('the volume of a piece', () => {
    const { PP, P, F, FFF, FFFF, SF, PPPP } = DynamicValue;
    it('goes by its loudest marking', () => {
        expect(volumeFor(tracks([P, F, PP]))).toBe(1);
        expect(volumeFor(tracks([PP, P]))).toBeCloseTo(2.02);
        expect(volumeFor(tracks([PP]))).toBe(3);
        expect(volumeFor(tracks([F, FFF]))).toBeCloseTo(0.75);
    });
    it('is the same for all parts together', () => {
        expect(volumeFor(tracks([P], [F]))).toBe(1);
    });
    it('knows the rare markings', () => {
        expect(volumeFor(tracks([PP, SF]))).toBe(1);
        expect(volumeFor(tracks([PP, PPPP]))).toBe(3);
        expect(volumeFor(tracks([PPPP]))).toBe(3);
        expect(volumeFor(tracks([F, FFFF]))).toBeCloseTo(0.75);
        expect(volumeFor([])).toBe(1);
    });
});

describe('the piano', () => {
    /** Its size decides how long it takes until a piece can be played. */
    const file = readFileSync('sounds/piano.sf3');
    it('is small', () => expect(file.length).toBeLessThan(3_500_000));
    const load = (name: string) => alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(readMusicXml(readFileSync(`../app/assets/examples/${name}.mxl`))));
    it('has a recording for each key and each loudness', () => {
        for (let key = 21; key <= 108; key++) for (const velocity of [1, 31, 80, 81, 95, 104, 105, 127]) expect(recordingsFor(file, [{ key, velocity }]), `${key} ${velocity}`).toHaveLength(1);
    });
    it('is needed only in part', () => {
        const used = (name: string) => recordingsFor(file, playedNotes(load(name), new alphaTab.Settings()).get(0)!).length;
        expect(used('fur-elise')).toBeGreaterThan(10);
        expect(used('fur-elise')).toBeLessThanOrEqual(30);
        expect(used('minuet')).toBeLessThanOrEqual(20);
    });
    it('keeps the recordings that are needed, and points the others to one of them', () => {
        const some = withOnly(file, new Set([3, 40]));
        expect(some.length).toBe(file.length);
        const places = (data: Uint8Array) => {
            const buffer = Buffer.from(data);
            const at = buffer.lastIndexOf('shdr') + 8;
            return Array.from({ length: 90 }, (_, i) => buffer.readUInt32LE(at + i * 46 + 20));
        };
        const [before, after] = [places(file), places(some)];
        expect(new Set(after)).toEqual(new Set([before[3], before[40]]));
        expect([after[3], after[40]]).toEqual([before[3], before[40]]);
    });
    it('has an even length of sounds, because alphaTab does not skip the byte after an odd one', () => {
        expect(file.readUInt32LE(file.indexOf('smpl') + 4) % 2).toBe(0);
    });
});

describe.each([['nylon', 24], ['steel', 25], ['ukulele', 24]])('the sound of %s', (name, program) => {
    const file = readFileSync(`sounds/${name}.sf3`);
    it('has one recording for each key, however hard it is played', () => {
        for (let key = 0; key <= 127; key++) for (const velocity of [1, 95, 127]) expect(recordingsFor(file, [{ key, velocity }]), `${key}`).toHaveLength(1);
    });
    it('is for the right instrument', () => {
        expect(file.readUInt16LE(file.indexOf('phdr') + 8 + 20)).toBe(program);
        expect(file.readUInt32LE(file.indexOf('smpl') + 4) % 2).toBe(0);
    });
});
