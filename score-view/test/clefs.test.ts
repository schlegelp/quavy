import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { beatAfter } from '../src/clef-drawing';
import { loadScore } from '../src/alphatab';
import '../src/drawing';
import { sentChanges } from '../src/send-changes';
import { unfold } from '../src/unfold';
import { scoreOf } from './scores';

const { Clef, Ottavia } = alphaTab.model;
const clef = (sign: string, line: number, { staff = 1, octaves = 0 } = {}) =>
    `<attributes><clef number="${staff}"><sign>${sign}</sign><line>${line}</line>${octaves ? `<clef-octave-change>${octaves}</clef-octave-change>` : ''}</clef></attributes>`;
const [treble, bass] = [clef('G', 2), clef('F', 4)];
const half = (step: string, octave: number, isGrace = false) =>
    `<note>${isGrace ? '<grace/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch>${isGrace ? '' : '<duration>2</duration>'}<voice>1</voice><type>half</type><staff>1</staff></note>`;
const first = `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${bass}`;

/** As in the player. */
function read(...bars: string[]) {
    const { xml } = unfold(scoreOf(bars));
    const score = loadScore(xml, new alphaTab.Settings());
    return { bars: score.tracks[0].staves[0].bars, changes: sentChanges(score) };
}
const names = (bars: alphaTab.model.Bar[]) => bars.map(b => Clef[b.clef]);

describe('clefs within a bar', () => {
    const change = first + half('G', 3) + treble + half('D', 5);
    const plain = half('C', 5) + half('C', 5);
    it('stay in force in the bars after it', () => {
        const { bars, changes } = read(change, plain, plain, bass + half('C', 3) + half('C', 3));
        expect(names(bars)).toEqual(['F4', 'G2', 'G2', 'F4']);
        expect(changes).toEqual([{ track: 0, staff: 0, bar: 0, at: 1920, clef: Clef.G2, clefOttava: Ottavia.Regular }]);
    });
    it('go back to the first clef when the bar is repeated', () => {
        const { bars, changes } = read(change, `${plain}<barline location="right"><repeat direction="backward"/></barline>`, plain);
        expect(names(bars)).toEqual(['F4', 'G2', 'F4', 'G2', 'G2']);
        expect(changes.map(c => c.bar)).toEqual([0, 2]);
    });
    it('can have an 8', () => {
        const { bars, changes } = read(first + half('G', 3) + clef('G', 2, { octaves: -1 }) + half('C', 4), plain);
        expect(changes[0].clefOttava).toBe(Ottavia._8vb);
        expect(bars[1].clefOttava).toBe(Ottavia._8vb);
    });
    it('leave other scores alone', () => {
        const { bars, changes } = read(first + half('G', 3) + half('G', 3), treble + plain);
        expect(names(bars)).toEqual(['F4', 'G2']);
        expect(changes).toEqual([]);
        // The same clef once more is no change.
        expect(read(first + half('G', 3) + bass + half('G', 3)).changes).toEqual([]);
    });
    it('stand before the first note after them, and before its grace notes', () => {
        const { bars } = read(first + half('G', 3) + treble + half('B', 4, true) + half('C', 5), plain);
        const [voice] = bars[0].voices;
        expect(voice.beats.length).toBe(3);
        expect(beatAfter(bars[0], 1920)).toBe(voice.beats[1]);
        expect(beatAfter(bars[0], 3840)).toBeUndefined();
    });
});

/** alphaTab doesn't promise to keep these. Without them, clefs within a bar would be missing, rests would cover notes, or the score would not be drawn. */
it('finds what it needs in the drawing code of alphaTab', () => {
    const { defaultRenderers } = alphaTab.Environment as unknown as { defaultRenderers: { staffId: string; create: (...given: unknown[]) => any }[] };
    const factory = defaultRenderers.find(f => f.staffId === 'score')!;
    const { bars } = read(first + half('G', 3) + treble + half('D', 5), half('C', 5) + half('C', 5));
    const renderer = factory.create({ settings: new alphaTab.Settings() }, bars[0]);
    const base = Object.getPrototypeOf(renderer);
    for (const name of ['completeBeamingHelper', 'addBeatGlyph', 'createLinePreBeatGlyphs', 'buildLineHeaderKey', 'getScoreY', 'emitBeatSkyline', 'insertSkylineTop', 'insertSkylineBottom']) expect(typeof base[name], name).toBe('function');
    // Here, this bar has changes and the next one compares itself with it.
    for (const name of ['completeBeamingHelper', 'addBeatGlyph']) expect(Object.hasOwn(renderer, name), name).toBe(true);
    expect(Object.hasOwn(factory.create({ settings: new alphaTab.Settings() }, bars[1]), 'createLinePreBeatGlyphs')).toBe(true);
    for (const name of ['reserveBeatSlot', 'applyRestCollisionOffset']) expect(typeof Object.getPrototypeOf(renderer.collisionHelper)[name], name).toBe('function');
    const glyphs: any[] = [];
    renderer.addBeatGlyph = (glyph: unknown) => glyphs.push(glyph);
    for (const effects of [renderer.topEffects, renderer.bottomEffects]) effects.createVoiceGlyphs = () => {};
    renderer.createVoiceGlyphs(bars[0].voices[0]);
    expect(glyphs[0].beat).toBe(bars[0].voices[0].beats[0]);
    for (const name of ['beginPlacement', 'placeNormal', 'placeSpacing']) expect(typeof glyphs[0].preNotes[name], name).toBe('function');
    const helper = Object.getPrototypeOf(renderer.accidentalHelper);
    for (const name of ['getNoteSteps', 'getMinSteps', 'getMaxSteps']) expect(typeof helper[name], name).toBe('function');
});
