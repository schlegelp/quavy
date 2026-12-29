/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import { isBarRest, QUARTER, restLength } from '../src/bar';
import { placeAllNames } from '../src/chords';
import { Correction, type Place } from '../src/correct';
import { syllablesIn, wordText } from '../src/lyrics';
import { readMusicXml } from '../src/musicxml';
import { nameKinds, nameText } from '../src/names';
import { clefTimes } from '../src/signs';
import { unfold } from '../src/unfold';
import { findOnPhoto } from '../src/photo';
import { all, textOf } from '../src/xml';

/** Notes are written as "C4/2": pitch, then length in eighths. "#" and "b" follow the step, "r" is a rest, "+" joins a chord. */
function voice(text: string, number: number, staff: number) {
    const types: Record<string, string> = { 1: 'eighth', 2: 'quarter', 3: 'quarter', 4: 'half', 6: 'half', 8: 'whole' };
    return text
        .split(' ')
        .map(n => {
            const [, chord, step, alter, octave, length] = /^(\+?)([A-Gr])([#b]?)(\d?)\/(\d)$/.exec(n)!;
            const pitch = `<pitch><step>${step}</step>${alter ? `<alter>${alter === '#' ? 1 : -1}</alter>` : ''}<octave>${octave}</octave></pitch>`;
            return `<note>${chord && '<chord/>'}${step === 'r' ? '<rest/>' : pitch}<duration>${length}</duration><voice>${number}</voice><type>${types[length]}</type>${length === '3' || length === '6' ? '<dot/>' : ''}<staff>${staff}</staff></note>`;
        })
        .join('');
}
const backup = '<backup><duration>8</duration></backup>';
const bar = (upper: string, lower = 'C3/8', extra = '') => `<measure>${extra}${voice(upper, 1, 1)}${backup}${voice(lower, 5, 2)}</measure>`;
const header = (fifths = 0) =>
    `<attributes><divisions>2</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>` +
    '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
const score = (...bars: string[]) => new Correction(`<score-partwise><part-list/><part id="P1">${bars.join('')}</part></score-partwise>`);
const at = (event: number, note = 0, voice = 0): Place => ({ part: 0, voice, event, note });

const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
/** The notes of one hand: pitch and start in eighths. */
const hand = (c: Correction, b: number, staff = 1) =>
    c
        .notes(b)
        .filter(n => n.staff === staff)
        .map(n => `${n.midi === null ? 'r' : names[n.midi % 12] + (Math.floor(n.midi / 12) - 1)}@${n.start / (QUARTER / 2)}`)
        .join(' ');
const signs = (c: Correction, b: number) =>
    [...new DOMParser().parseFromString(c.toXml(), 'application/xml').getElementsByTagName('measure')[b].getElementsByTagName('note')].map(
        n => n.getElementsByTagName('accidental')[0]?.textContent ?? '-'
    );

describe('pitch', () => {
    it('moves by lines and follows the key', () => {
        const c = score(bar('E4/4 E4/4', undefined, header(1)));
        c.movePitch(0, at(0), 1);
        expect(hand(c, 0)).toBe('F#4@0 E4@4');
        expect(signs(c, 0)[0]).toBe('-');
    });
    it('follows an earlier sharp in the bar, in the same octave only', () => {
        const c = score(bar('C#4/2 D4/2 D5/4', undefined, header()));
        c.movePitch(0, at(1), -1);
        c.movePitch(0, at(2), -1);
        expect(hand(c, 0)).toBe('C#4@0 C#4@2 C5@4');
        expect(signs(c, 0).slice(0, 3)).toEqual(['sharp', '-', '-']);
    });
    it('forgets where a note was played on a guitar when its pitch changes', () => {
        const position = '<notations><technical><string>1</string><fret>0</fret></technical></notations>';
        const c = score(`<measure>${header()}${voice('E4/4 E4/4', 1, 1).replaceAll('</note>', `${position}</note>`)}</measure>`);
        c.movePitch(0, at(0), 1);
        expect(c.toXml().match(/<fret>/g)).toHaveLength(1);
    });
    it('applies a new sharp until the end of the bar', () => {
        const c = score(bar('F4/2 G4/2 F4/2 F5/2', undefined, header()), bar('F4/8'));
        c.setAlter(0, at(0), 1);
        expect(hand(c, 0)).toBe('F#4@0 G4@2 F#4@4 F5@6');
        expect(hand(c, 1)).toBe('F4@0');
        expect(signs(c, 0).slice(0, 4)).toEqual(['sharp', '-', '-', '-']);
    });
    it('stops at a note with its own sign', () => {
        const c = score(bar('F4/2 F#4/2 F4/4', undefined, header()));
        c.setAlter(0, at(2), 1);
        c.setAlter(0, at(1), 0);
        expect(hand(c, 0)).toBe('F4@0 F4@2 F4@4');
        expect(signs(c, 0).slice(0, 3)).toEqual(['-', '-', '-']);
    });
    it('changes tied notes together', () => {
        const c = score(bar('C4/4 A4/4', undefined, header()), bar('A4/8'), bar('A4/8'));
        expect(c.toggleTie(0, at(1))).toBe(true);
        expect(c.toggleTie(1, at(0))).toBe(true);
        c.setAlter(1, at(0), -1);
        expect([hand(c, 0), hand(c, 1), hand(c, 2)]).toEqual(['C4@0 G#4@4', 'G#4@0', 'G#4@0']);
        expect(signs(c, 1)[0]).toBe('-');
        c.toggleTie(0, at(1));
        expect(c.describe(0, at(1))!.isTied).toBe(false);
        expect(signs(c, 1)[0]).toBe('flat');
    });
    it('still shows a tie within a bar when another one leads into it', () => {
        const c = score(bar('A4/4 C4/4', undefined, header()), bar('C4/4 C4/4'));
        c.toggleTie(0, at(1));
        c.toggleTie(1, at(0));
        const ties = [...c.barXml(1).matchAll(/<(tied?) type="(\w+)"/g)].map(m => `${m[1]} ${m[2]}`);
        expect(ties).toEqual(['tie start', 'tied start', 'tie stop', 'tied stop']);
    });
    it('shows the sharp of a note again when its tie is gone', () => {
        const c = score(bar('F#4/8', undefined, header()), bar('F#4/8'));
        c.toggleTie(0, at(0));
        expect(signs(c, 1)[0]).toBe('-');
        c.toggleRest(0, at(0));
        expect(signs(c, 1)[0]).toBe('sharp');
        c.undo();
        c.addAfter(0, at(0));
        expect(signs(c, 1)[0]).toBe('sharp');
    });
    it('does not tie different notes', () => {
        const c = score(bar('C4/4 D4/4', undefined, header()));
        expect(c.toggleTie(0, at(0))).toBe(false);
        expect(c.canUndo).toBe(false);
    });
});

describe('length', () => {
    it('moves later notes of the same voice only', () => {
        const c = score(bar('C4/4 D4/2 E4/2', 'C3/4 D3/4', header()));
        c.changeLength(0, at(0), { kind: 'quarter' });
        expect(hand(c, 0)).toBe('C4@0 D4@2 E4@4');
        expect(hand(c, 0, 2)).toBe('C3@0 D3@4');
        expect(c.problems().get(0)).toBe('Right hand: 3 beats instead of 4');
        c.changeLength(0, at(0), { dots: 1 });
        expect(hand(c, 0)).toBe('C4@0 D4@3 E4@5');
    });
    it('turns a grace note into a normal one', () => {
        const grace = '<note><grace/><pitch><step>G</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><staff>1</staff></note>';
        const c = score(`<measure>${header()}${voice('A4/4', 1, 1)}${grace}${voice('F4/3', 1, 1)}${backup.replace('8', '7')}${voice('C3/8', 5, 2)}</measure>`, bar('C4/8'), bar('C4/8'));
        c.insertBar(0);
        c.deleteBar(1);
        expect(c.describe(0, at(1))!.isGrace).toBe(true);
        c.changeLength(0, at(1), { kind: 'eighth' });
        expect(hand(c, 0)).toBe('A4@0 G4@4 F4@5');
        expect(c.problems().size).toBe(0);
    });
    it('writes triplets', () => {
        const c = score(bar('C4/1 D4/1 E4/1 r/1 C4/4', undefined, header()));
        for (const i of [0, 1, 2]) c.changeLength(0, at(i), { isTriplet: true });
        c.deleteNote(0, at(3));
        expect(c.notes(0).filter(n => n.staff === 1).map(n => (n.start * 3) / QUARTER)).toEqual([0, 1, 2, 3]);
        c.changeLength(0, at(1), { isTriplet: false });
        expect(c.describe(0, at(1))).toMatchObject({ kind: 'eighth', isTriplet: false });
    });
    it('beams short notes within a beat', () => {
        const c = score(bar('C4/2 D4/2 E4/4', undefined, header()));
        c.changeLength(0, at(0), { kind: 'eighth' });
        c.addAfter(0, at(0));
        const beams = [...c.toXml().matchAll(/<beam number="1">(\w+)/g)].map(m => m[1]);
        expect(beams).toEqual(['begin', 'end']);
    });
});

describe('adding and removing', () => {
    it('deletes a note from a chord', () => {
        const c = score(bar('C4/4 +E4/4 +G4/4 D4/4', undefined, header()));
        expect(c.deleteNote(0, at(0))).toMatchObject(at(0));
        expect(hand(c, 0)).toBe('E4@0 G4@0 D4@4');
        expect(c.toXml().match(/<chord\/>/g)!.length).toBe(1);
    });
    it('closes the gap after a single note', () => {
        const c = score(bar('C4/2 D4/2 E4/4', undefined, header()));
        c.deleteNote(0, at(0));
        expect(hand(c, 0)).toBe('D4@0 E4@2');
    });
    it('leaves a rest in an empty hand', () => {
        const c = score(bar('C4/8', undefined, header()));
        expect(c.deleteNote(0, at(0))).toMatchObject(at(0));
        expect(hand(c, 0)).toBe('r@0');
        expect(hand(c, 0, 2)).toBe('C3@0');
        expect(c.problems().size).toBe(0);
        c.toggleRest(0, at(0));
        expect(hand(c, 0)).toBe('B4@0');
    });
    it('turns a whole rest that fills a 3/4 bar into a note of three beats', () => {
        const rest = '<note><rest measure="yes"/><duration>6</duration><voice>1</voice><type>whole</type><staff>1</staff></note>';
        const time = header().replace('<beats>4', '<beats>3');
        const c = score(`<measure>${time}${rest}<backup><duration>6</duration></backup>${voice('C3/6', 5, 2)}</measure>`, bar('C4/6', 'C3/6'));
        c.toggleRest(0, at(0));
        expect(c.describe(0, at(0))).toMatchObject({ kind: 'half', dots: 1, isRest: false });
        expect(c.notes(0).length).toBe(2);
        c.undo();
        c.addAfter(0, at(0));
        expect(c.describe(0, at(1))).toMatchObject({ kind: 'half', dots: 1, isRest: true });
    });
    it('turns a chord into a rest and back', () => {
        const c = score(bar('E4/4 C4/4 +E4/4', undefined, header()));
        c.toggleRest(0, at(1, 1));
        expect(hand(c, 0)).toBe('E4@0 r@4');
        c.toggleRest(0, at(1));
        expect(hand(c, 0)).toBe('E4@0 E4@4');
    });
    it('adds to a chord', () => {
        const c = score(bar('C4/8', undefined, header()));
        const added = c.addToChord(0, at(0))!;
        expect(hand(c, 0)).toBe('C4@0 E4@0');
        c.movePitch(0, added, 1);
        expect(hand(c, 0)).toBe('C4@0 F4@0');
    });
    it('undoes and redoes', () => {
        const c = score(bar('C4/8', undefined, header()));
        const before = c.toXml();
        c.addAfter(0, at(0));
        const after = c.toXml();
        c.undo();
        expect(c.toXml()).toBe(before);
        c.redo();
        expect(c.toXml()).toBe(after);
        expect(c.canRedo).toBe(false);
    });
});

describe('bars', () => {
    it('corrects the clef without moving notes on the page', () => {
        const c = score(bar('C4/8', 'E4/4 F#4/4', header(-1)), bar('C4/8', 'B4/8'));
        c.setClef(0, 0, 2, 'treble');
        // E4 in the bass clef sits where C6 is in the treble clef.
        expect([hand(c, 0, 2), hand(c, 1, 2)]).toEqual(['C6@0 D#6@4', 'G6@0']);
        expect(c.signs(1).clefs).toEqual([['treble', 'treble']]);
        c.setClef(0, 0, 2, 'bass');
        expect(hand(c, 0, 2)).toBe('E4@0 F#4@4');
    });
    it('corrects a clef from a later bar on', () => {
        const c = score(bar('C4/8', 'C3/8', header()), bar('C4/8', 'C3/8'), bar('C4/8', 'C3/8'));
        c.setClef(1, 0, 2, 'treble');
        expect([0, 1, 2].map(b => hand(c, b, 2))).toEqual(['C3@0', 'A4@0', 'A4@0']);
        c.setClef(2, 0, 2, 'bass');
        expect([0, 1, 2].map(b => hand(c, b, 2))).toEqual(['C3@0', 'A4@0', 'C3@0']);
        c.setClef(1, 0, 2, 'bass');
        expect([0, 1, 2].map(b => hand(c, b, 2))).toEqual(['C3@0', 'C3@0', 'C3@0']);
        expect(c.toXml().match(/<clef/g)!.length).toBe(3);
    });
    it('corrects the key but keeps notes with their own sign', () => {
        const c = score(bar('F4/2 B4/2 F4/4', undefined, header()), bar('F4/4 F#4/4'));
        c.setKey(0, 2);
        expect(hand(c, 0)).toBe('F#4@0 B4@2 F#4@4');
        expect(hand(c, 1)).toBe('F#4@0 F#4@4');
        expect(hand(c, 0, 2)).toBe('C#3@0');
        expect(signs(c, 1).slice(0, 2)).toEqual(['-', '-']);
    });
    it('changes the time signature and the rests that fill a bar', () => {
        const c = score(bar('C4/6', undefined, header()), `<measure>${voice('C4/6', 1, 1)}</measure>`);
        c.setTime(0, 3, 4);
        expect([...c.problems().values()]).toEqual(['Left hand: 4 beats instead of 3']);
    });
    it('keeps the key when the first bar is deleted', () => {
        const c = score(bar('F#4/8', undefined, header(1)), bar('G4/8'));
        c.deleteBar(0);
        expect(c.count).toBe(1);
        expect(c.signs(0)).toMatchObject({ fifths: 1, beats: 4, clefs: [['treble', 'bass']] });
        expect(c.deleteBar(0)).toBe(false);
    });
    it('inserts an empty bar', () => {
        const c = score(bar('C4/8', undefined, header()), bar('D4/8'));
        c.insertBar(0);
        expect([0, 1, 2].map(b => hand(c, b))).toEqual(['C4@0', 'r@0', 'D4@0']);
        expect(c.problems().size).toBe(0);
        expect(c.toXml()).toContain('<measure number="3">');
    });
    it('gets the old bar numbers back after undoing an inserted bar', () => {
        const numbered = (n: number) => bar('C4/8', undefined, n ? '' : header()).replace('<measure>', `<measure number="${n}">`);
        const c = score(numbered(0), numbered(1), numbered(2));
        const before = c.toXml();
        c.insertBar(0);
        expect(c.toXml()).toContain('<measure number="4">');
        c.undo();
        expect(c.toXml()).toBe(before);
    });
    it('keeps an ending when its first or last bar is deleted', () => {
        const start = '<barline location="left"><ending number="1" type="start"/></barline>';
        const stop = '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>';
        const make = () => score(bar('C4/8', undefined, header()), bar('C4/8', undefined, start), bar('C4/8'), bar('C4/8').replace('</measure>', `${stop}</measure>`), bar('C4/8'));
        const c = make();
        c.deleteBar(1);
        expect(unfold(c.toXml()).order).toEqual([0, 1, 2, 0, 3]);
        const d = make();
        d.deleteBar(3);
        expect(d.toXml().match(/<ending[^>]*>/g)).toEqual(['<ending number="1" type="start"/>', '<ending number="1" type="stop"/>']);
    });
    it('removes ties across an inserted bar', () => {
        const c = score(bar('C4/8', undefined, header()), bar('C4/8'));
        c.toggleTie(0, at(0));
        c.insertBar(0);
        expect(c.toXml()).not.toMatch(/<tied? /);
    });
    const repeated = (side: 'left' | 'right', inside: string) => `<barline location="${side}">${inside}</barline>`;
    const back = '<repeat direction="backward"/>';
    const played = (c: Correction) => unfold(c.toXml()).order.map(b => hand(c, b).split('@')[0]);
    it('still plays both endings after the last bar of the first one is deleted', () => {
        const end = (n: number, type: string) => `<ending number="${n}" type="${type}"/>`;
        const c = score(
            bar('C4/8', undefined, header()),
            bar('D4/8', undefined, repeated('left', end(1, 'start'))),
            bar('E4/8', undefined, repeated('right', end(1, 'stop') + back)),
            bar('F4/8', undefined, repeated('left', end(2, 'start')) + repeated('right', end(2, 'stop'))),
            bar('G4/8')
        );
        expect(played(c)).toEqual(['C4', 'D4', 'E4', 'C4', 'F4', 'G4']);
        c.deleteBar(2);
        expect(played(c)).toEqual(['C4', 'D4', 'C4', 'F4', 'G4']);
    });
    it('keeps a repeat when its first or last bar is deleted', () => {
        const c = score(
            bar('C4/8', undefined, header()),
            bar('D4/8', undefined, repeated('left', '<repeat direction="forward"/>')),
            bar('E4/8'),
            bar('F4/8', undefined, repeated('right', back))
        );
        c.deleteBar(3);
        expect(played(c)).toEqual(['C4', 'D4', 'E4', 'D4', 'E4']);
        c.undo();
        c.deleteBar(1);
        expect(played(c)).toEqual(['C4', 'E4', 'F4', 'E4', 'F4']);
    });
    it('ends an octave line in the bar before when its last bar is deleted', () => {
        const shift = (type: string) => `<direction><direction-type><octave-shift type="${type}" size="8" number="1"/></direction-type><staff>1</staff></direction>`;
        const c = score(bar('C6/8', undefined, header() + shift('down')), bar('C6/8', undefined, shift('stop')), bar('C5/8'), bar('C5/8'));
        c.deleteBar(1);
        expect(c.toXml().match(/type="stop"/g)!.length).toBe(1);
        expect(c.barXml(1)).not.toContain('octave-shift');
        c.undo();
        c.deleteBar(0);
        expect(c.barXml(0)).toMatch(/type="down"[^]*type="stop"/);
        expect(c.barXml(1)).not.toContain('octave-shift');
    });
    it('shows gaps only in bars that do not add up, and lets them be corrected', () => {
        const forward = (length: number) => `<forward><duration>${length}</duration></forward>`;
        const make = (upper: string, length = 10) => score(`<measure>${header()}${upper}<backup><duration>${length}</duration></backup>${voice('C3/8', 5, 2)}</measure>`);
        // A second voice that begins later is no mistake.
        const right = make(voice('C5/8', 1, 1) + backup + forward(4) + voice('E4/4', 2, 1), 8);
        expect(right.gaps(0)).toEqual([]);
        const long = () => make(voice('r/2', 1, 1) + forward(2) + voice('D4/2 E4/4', 1, 1));
        const [gap] = long().gaps(0);
        expect(gap).toMatchObject({ voice: 0, event: 1, staff: 1, start: QUARTER, length: { kind: 'quarter', dots: 0 } });
        expect(long().describe(0, gap)).toMatchObject({ isGap: true, isRest: true, kind: 'quarter' });

        const gone = long();
        gone.deleteNote(0, gap);
        expect([hand(gone, 0), gone.problems().size]).toEqual(['r@0 D4@2 E4@4', 0]);
        gone.undo();
        expect(gone.gaps(0).length).toBe(1);

        const rest = long();
        rest.toggleRest(0, gap);
        expect(hand(rest, 0)).toBe('r@0 r@2 D4@4 E4@6');
        expect([rest.gaps(0), rest.describe(0, gap)]).toMatchObject([[], { isGap: false, isRest: true }]);

        const shorter = long();
        shorter.changeLength(0, gap, { kind: 'eighth' });
        expect(hand(shorter, 0)).toBe('r@0 r@2 D4@3 E4@5');

        const note = long();
        note.addToChord(0, gap);
        expect(hand(note, 0)).toBe('r@0 B4@2 D4@4 E4@6');

        // The left hand is short. The second voice of the right hand begins later, which is right.
        const other = make(voice('C5/8', 1, 1) + backup + forward(4) + voice('E4/4', 2, 1), 8);
        other.deleteNote(0, at(0, 0, 2));
        other.changeLength(0, other.notes(0).find(n => n.staff === 2)!, { kind: 'half' });
        expect([other.problems().size, other.gaps(0)]).toEqual([1, []]);

        // Notes after a gap stay where they are, also if it takes several rests, or a triplet.
        const odd = make(voice('r/2', 1, 1) + forward(5) + voice('D4/2', 1, 1), 9);
        odd.toggleRest(0, odd.gaps(0)[0]);
        expect(hand(odd, 0)).toBe('r@0 r@2 r@6 D4@7');
        const oddNote = make(voice('r/2', 1, 1) + forward(5) + voice('D4/2', 1, 1), 9);
        oddNote.addToChord(0, oddNote.gaps(0)[0]);
        expect(hand(oddNote, 0)).toBe('r@0 B4@2 r@6 D4@7');
        expect(restLength(QUARTER / 3)).toMatchObject({ kind: 'eighth', dots: 0, isTriplet: true, isExact: true });
        expect(restLength(QUARTER * 0.75)).toMatchObject({ kind: 'eighth', dots: 1, isTriplet: false, isExact: true });
        expect(restLength(QUARTER * 1.25).isExact).toBe(false);

        const checked = long();
        checked.markChecked(0);
        expect(checked.gaps(0)).toEqual([]);
    });
    it('keeps a clef within a bar before the same note', () => {
        const treble = '<attributes><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';
        const make = (lower = 'C3/8') => score(`<measure>${header()}${voice('C4/4 D4/2', 1, 1)}${treble}${voice('E4/2', 1, 1)}${backup}${voice(lower, 5, 2)}</measure>`);
        const clefAt = (c: Correction) => {
            const xml = c.toXml().split('</measure>')[0];
            // The notes of the right hand that stand before the clef.
            return [...xml.slice(0, xml.lastIndexOf('<clef number="1"')).matchAll(/<step>(\w)<\/step>/g)].map(m => m[1]).join('');
        };
        expect(clefAt(make())).toBe('CD');
        const shorter = make();
        shorter.changeLength(0, at(0), { kind: 'quarter' });
        expect([hand(shorter, 0), clefAt(shorter)]).toEqual(['C4@0 D4@2 E4@4', 'CD']);
        const longer = make();
        longer.changeLength(0, at(0), { dots: 1 });
        expect([hand(longer, 0), clefAt(longer)]).toEqual(['C4@0 D4@6 E4@8', 'CD']);
        const added = make();
        added.addAfter(0, at(1));
        expect(clefAt(added)).toBe('CDD');
        const deleted = make();
        deleted.deleteNote(0, at(0));
        expect(clefAt(deleted)).toBe('D');
        // The other hand has nothing to do with it.
        const other = make('C3/4 D3/4');
        other.changeLength(0, at(0, 0, 1), { kind: 'quarter' });
        expect(clefAt(other)).toBe('CD');
        shorter.undo();
        expect(clefAt(shorter)).toBe('CD');
        // Clefs for both staves in one place: only that of the changed hand moves.
        const both = treble.replace('</attributes>', '<clef number="2"><sign>C</sign><line>3</line></clef></attributes>');
        const c = score(`<measure>${header()}${voice('C4/4 D4/2', 1, 1)}${both}${voice('E4/2', 1, 1)}${backup}${voice('C3/6 D3/2', 5, 2)}</measure>`);
        c.changeLength(0, at(0), { kind: 'quarter' });
        const measure = new DOMParser().parseFromString(c.toXml(), 'application/xml').getElementsByTagName('measure')[0];
        expect([clefTimes(measure, 1), clefTimes(measure, 2)]).toEqual([[0, QUARTER * 2], [0, QUARTER * 3]]);
        // At the end of a bar, it is for the next one.
        const atEnd = score(`<measure>${header()}${voice('C4/4 D4/4', 1, 1)}${treble}${backup}${voice('C3/4 D3/4', 5, 2)}</measure>`);
        atEnd.changeLength(0, at(0, 0, 1), { kind: 'quarter' });
        expect(clefAt(atEnd)).toBe('CD');
    });
    it('follows a clef without a number after a correction', () => {
        const clef = '<attributes><clef><sign>G</sign><line>2</line></clef></attributes>';
        const one = (extra: string) => `<measure>${extra}${voice('C4/8', 1, 1).replace('<staff>1</staff>', '')}</measure>`;
        const c = score(one(`<attributes><divisions>2</divisions></attributes>${clef}`), one(''), one(clef), one(''));
        c.setClef(0, 0, 1, 'bass');
        expect([0, 1, 2, 3].map(b => c.signs(b).clefs[0][0])).toEqual(['bass', 'bass', 'treble', 'treble']);
        expect(c.barXml(3).match(/<clef/g)!.length).toBe(1);
    });
    it('keeps tied notes equal when the key changes between them', () => {
        const c = score(bar('F4/8', undefined, header()), bar('F4/4 F4/4'), bar('F4/8'));
        c.toggleTie(0, at(0));
        c.setKey(1, 1);
        expect([0, 1, 2].map(b => hand(c, b))).toEqual(['F4@0', 'F4@0 F#4@4', 'F#4@0']);
        expect(c.describe(0, at(0))!.isTied).toBe(true);
    });
    it('removes a tie when the clef changes between its notes', () => {
        const c = score(bar('F4/8', undefined, header()), bar('F4/8'), bar('F4/8'));
        c.toggleTie(0, at(0));
        c.toggleTie(1, at(0));
        c.setClef(1, 0, 1, 'bass');
        expect(c.describe(0, at(0))!.isTied).toBe(false);
        expect(c.describe(1, at(0))!.isTied).toBe(true);
    });
    it('does not take the sign of a tied note for the rest of the bar when the key changes', () => {
        const c = score(bar('Bb4/8', undefined, header()), bar('Bb4/4 B4/4'));
        c.toggleTie(0, at(0));
        c.setKey(0, -2);
        expect(hand(c, 1)).toBe('Bb4@0 Bb4@4');
        expect(signs(c, 1).slice(0, 2)).toEqual(['-', '-']);
    });
    it('keeps the ending in every part when its first bar is deleted', () => {
        const start = '<barline location="left"><ending number="1" type="start"/></barline>';
        const stop = '<barline location="right"><ending number="1" type="stop"/></barline>';
        const part = (id: string) =>
            `<part id="${id}"><measure>${header()}${voice('C4/8', 1, 1)}</measure><measure>${start}${voice('C4/8', 1, 1)}</measure><measure>${voice('C4/8', 1, 1)}${stop}</measure></part>`;
        const c = new Correction(`<score-partwise><part-list/>${part('P1')}${part('P2')}</score-partwise>`);
        c.deleteBar(1);
        expect(c.toXml().match(/type="start"/g)!.length).toBe(2);
        expect(c.toXml().match(/type="stop"/g)!.length).toBe(2);
    });
    it('sets and removes repeat signs', () => {
        const c = score(bar('C4/8', undefined, header()));
        const before = c.toXml();
        c.setRepeat(0, 'start', true);
        c.setRepeat(0, 'end', true);
        expect(c.signs(0)).toMatchObject({ repeatStart: true, repeatEnd: true });
        c.setRepeat(0, 'start', false);
        c.setRepeat(0, 'end', false);
        expect(c.toXml()).toBe(before);
    });
});

describe('finding problems', () => {
    it('accepts notes that wander between the hands', () => {
        const wander = `<measure>${header()}<forward><duration>4</duration></forward>${voice('C4/4', 1, 1)}${backup}${voice('C3/4', 5, 2)}</measure>`;
        expect(score(wander, bar('C4/8')).problems().size).toBe(0);
    });
    it('accepts a voice that crosses to the other hand while that hand is busy', () => {
        const crossing = `<measure>${header()}${voice('C4/4', 1, 1)}<forward><duration>2</duration></forward>${voice('C4/2', 1, 1)}${backup}${voice('C3/4', 5, 2)}${voice('E4/2', 5, 1)}${voice('C3/2', 5, 2)}</measure>`;
        expect(score(crossing, bar('C4/8')).problems().size).toBe(0);
    });
    it('reports a hand that is too short or too long', () => {
        const c = score(bar('C4/8', undefined, header()), bar('C4/8', 'C3/6'), bar('C4/8 C4/1'), bar('C4/8'));
        expect([...c.problems()]).toEqual([
            [1, 'Left hand: 3 beats instead of 4'],
            [2, 'Right hand: 4½ beats instead of 4']
        ]);
        c.markChecked(1);
        expect([...c.problems().keys()]).toEqual([2]);
        c.movePitch(1, at(0), 1);
        expect([...c.problems().keys()]).toEqual([2]);
        c.changeLength(1, at(0, 0, 1), { kind: 'quarter' });
        expect([...c.problems().keys()]).toEqual([1, 2]);
    });
    it.each([5, 7])('accepts groups of %i notes', count => {
        const note = `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${35 / count}</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>${count}</actual-notes><normal-notes>4</normal-notes></time-modification></note>`;
        const c = new Correction(`<score-partwise><part><measure><attributes><divisions>35</divisions></attributes>${note.repeat(4 * count)}</measure><measure>${note.repeat(4 * count)}</measure><measure>${note.repeat(4 * count)}</measure></part></score-partwise>`);
        expect(c.problems().size).toBe(0);
    });
    it('accepts an upbeat', () => {
        const upbeat = `<measure>${header()}${voice('C4/2', 1, 1)}<backup><duration>2</duration></backup>${voice('r/2', 5, 2)}</measure>`;
        expect(score(upbeat, bar('C4/8')).problems().size).toBe(0);
    });
});

describe('notes that the engine was not sure of', () => {
    /** Marks the notes with these numbers, counted from 0 over the whole bar. */
    const unsure = (bar: string, ...which: number[]) => {
        let i = 0;
        return bar.replace(/<note>/g, start => start + (which.includes(i++) ? '<!-- uncertain -->' : ''));
    };
    const dashed = (c: Correction, b = 0) => c.notes(b).flatMap((n, i) => (n.isUncertain ? [i] : []));

    it('lists their bars', () => {
        const c = score(unsure(bar('C4/4 D4/4', undefined, header()), 1), bar('C4/8'), unsure(bar('C4/4 D4/4'), 0, 2));
        expect([...c.problems()]).toEqual([[0, 'Not sure about the dashed note'], [2, 'Not sure about the 2 dashed notes']]);
        expect(dashed(c)).toEqual([1]);
        expect(dashed(c, 2)).toEqual([0, 2]);
    });
    it('names wrong lengths first', () => {
        const c = score(bar('C4/8', undefined, header()), unsure(bar('C4/4 D4/2'), 0), bar('C4/8'));
        expect(c.problems().get(1)).not.toContain('dashed');
        c.changeLength(1, at(1), { kind: 'half' });
        expect(c.problems().get(1)).toBe('Not sure about the dashed note');
    });
    it('is sure of a note once the user has changed it', () => {
        const changes: ((c: Correction) => unknown)[] = [
            c => c.movePitch(0, at(0), 1),
            c => c.setAlter(0, at(0), 1),
            c => c.changeLength(0, at(0), { kind: 'quarter' }),
            c => c.toggleRest(0, at(0))
        ];
        for (const change of changes) {
            const c = score(unsure(bar('C4/4 D4/4', undefined, header()), 0, 1));
            change(c);
            expect(dashed(c)).toEqual([1]);
            c.undo();
            expect(dashed(c)).toEqual([0, 1]);
        }
    });
    it('is sure of a rest that the user has turned into a note', () => {
        for (const change of [(c: Correction) => c.toggleRest(0, at(0)), (c: Correction) => c.addToChord(0, at(0))]) {
            const c = score(unsure(bar('r/4 D4/4', undefined, header()), 0));
            change(c);
            expect(dashed(c)).toEqual([]);
        }
    });
    it('believes the user that a bar is right, in both hands', () => {
        const c = score(unsure(bar('C4/4 D4/4', undefined, header()), 0, 2), unsure(bar('C4/8'), 0));
        expect(c.markChecked(0)).toBe(true);
        expect([...c.problems().keys()]).toEqual([1]);
        expect(c.toXml().match(/uncertain/g)).toHaveLength(1);
        expect(c.markChecked(0)).toBe(false);
        c.undo();
        expect(dashed(c)).toEqual([0, 2]);
    });
});

describe('rests that fill a bar', () => {
    const rest = '<note><rest measure="yes"/><duration>8</duration><voice>1</voice><staff>1</staff></note>';
    const back = '<barline location="right"><repeat direction="backward"/></barline>';
    const song = (...bars: [singer: string, piano: string][]) => {
        const time = '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
        const part = (i: 0 | 1) => bars.map((b, n) => `<measure>${n ? '' : time}${b[i]}</measure>`).join('');
        return `<score-partwise><part-list/><part id="P1">${part(0)}</part><part id="P2">${part(1)}</part></score-partwise>`;
    };
    const full = voice('C4/8', 1, 1);
    const short = voice('C4/6', 1, 1);
    const upbeat = voice('C4/2', 1, 1);
    /** The lengths of the rests that fill a bar in the first part, in eighths. */
    const rests = (xml: string) =>
        all(all(new DOMParser().parseFromString(xml, 'application/xml').documentElement, 'part')[0], 'note')
            .filter(isBarRest)
            .map(n => Number(textOf(n, 'duration')) / (QUARTER / 2));
    /** How long they are in the player, and which bars are marked for the user. */
    const look = (source: string) => ({ rests: rests(unfold(source, undefined, false).xml), marked: [...new Correction(source).problems().keys()] });

    it('are as short as an upbeat, the bar before a repeat sign and the last bar', () => {
        const source = song([rest, upbeat], [full, full], [rest + back, short], [upbeat, upbeat], [full, full], [rest, short]);
        expect(look(source)).toEqual({ rests: [2, 6, 6], marked: [] });
        const isImplicit = [...unfold(source, undefined, false).xml.matchAll(/<measure[^>]*>/g)].map(m => m[0].includes('implicit="yes"'));
        expect(isImplicit.slice(0, 6)).toEqual([true, false, true, true, false, true]);
    });
    it('keep their length where a short bar must be a mistake', () =>
        expect(look(song([upbeat, upbeat], [rest, short], [full, full], [short, short]))).toEqual({ rests: [8], marked: [1] }));
    it('still show that notes are missing in the last bar', () => expect(look(song([full, full], [full, full], [rest, short]))).toEqual({ rests: [8], marked: [2] }));
    it('still show that notes are missing where a section begins, which an upbeat cannot complete', () => {
        const forward = '<barline location="left"><repeat direction="forward"/></barline>';
        expect(look(song([upbeat, upbeat], [full, full], [forward + rest, short], [full, full]))).toEqual({ rests: [8], marked: [2] });
    });
    it('do not follow a voice that ends with a gap', () =>
        expect(look(song([upbeat, upbeat], [full, full], [rest, `${upbeat}<forward><duration>6</duration></forward>`])).rests).toEqual([8]));
    it('keep their length in a bar where nobody plays', () => expect(look(song([upbeat, upbeat], [full, full], [rest, rest]))).toEqual({ rests: [8], marked: [] }));
    it('also fit within one part', () => {
        const start = `<measure>${header()}${voice('C4/2', 1, 1)}<backup><duration>2</duration></backup>${voice('C3/2', 5, 2)}</measure>`;
        const end = `<measure>${rest}${backup}${voice('C3/6', 5, 2)}</measure>`;
        const source = `<score-partwise><part-list/><part id="P1">${start}${bar('C4/8')}${end}</part></score-partwise>`;
        expect(look(source)).toEqual({ rests: [6], marked: [] });
    });
    it('also fit where the staff is empty', () => expect(look(song([upbeat, upbeat], [full, full], ['', short])).marked).toEqual([]));
    it('fit in a second ending, which the upbeat completes', () => {
        const ending = (n: number, isEnd: boolean) =>
            `<barline location="${isEnd ? 'right' : 'left'}"><ending number="${n}" type="${isEnd ? 'stop' : 'start'}"/>${isEnd && n === 1 ? '<repeat direction="backward"/>' : ''}</barline>`;
        const source = song([upbeat, upbeat], [full, full], [ending(1, false) + rest + ending(1, true), short], [ending(2, false) + rest + ending(2, true), short], [full, full], [full, full]);
        const c = new Correction(source);
        expect(c.problems().size).toBe(0);
        expect(rests(unfold(source).xml)).toEqual([6, 6]);
    });
    it('do not decide how bars are numbered', () => {
        for (const end of [short, full]) {
            const source = song([rest, upbeat], [full, full], [end, end]);
            expect(new Correction(source).numbers()).toEqual([0, 1, 2]);
            expect(unfold(source).numbers).toEqual([0, 1, 2]);
        }
    });
    it('offer only the beats of a short bar for chords', () => {
        expect(new Correction(song([rest, upbeat], [full, full], [short, short])).nameTimes(0)).toEqual([0]);
        expect(new Correction(song([rest, upbeat], [full, full], [full, full])).nameTimes(0)).toHaveLength(4);
    });
    it('leave the other parts alone', () => {
        const words = '<direction><direction-type><words>rit.</words></direction-type></direction>';
        const piano = `${voice('C5/6', 1, 1)}<backup><duration>6</duration></backup>${voice('E4/2 E4/2', 2, 1)}${words}${voice('E4/2', 2, 1)}`;
        const { xml } = unfold(song([upbeat, upbeat], [full, full], [rest, piano]));
        const notes = xml.slice(xml.indexOf('id="P2"')).replace(/^[^]*number="2"/, '');
        expect(notes.indexOf('rit.')).toBeGreaterThan(notes.lastIndexOf('<voice>2</voice>', notes.lastIndexOf('<note>')));
        expect(notes.indexOf('rit.')).toBeLessThan(notes.lastIndexOf('<note>'));
    });
    it('are still marked where they are too short', () =>
        expect([...new Correction(song([rest.replace('>8<', '>2<'), full], [full, full])).problems().keys()]).toEqual([0]));
    it('are judged again after each correction, and stay as they are in the file', () => {
        const c = new Correction(song([upbeat, upbeat], [full, full], [rest, short]));
        const marked = () => [...c.problems().keys()];
        const last = { ...at(0), part: 1 };
        expect(marked()).toEqual([]);
        c.changeLength(2, last, { kind: 'half', dots: 0 });
        expect(marked()).toEqual([2]);
        c.undo();
        expect(marked()).toEqual([]);
        // Without the upbeat, a note must be missing in the last bar.
        c.changeLength(0, at(0), { kind: 'whole' });
        c.changeLength(0, last, { kind: 'whole' });
        expect(marked()).toEqual([2]);
        c.deleteNote(2, last);
        expect(marked()).toEqual([]);
        expect(rests(c.toXml())).toEqual([8]);
    });
});

describe('showing one bar', () => {
    it('plays it in the tempo of the piece', () => {
        const c = new Correction(readMusicXml(readFileSync('../app/assets/examples/fur-elise.mxl')));
        const tempo = (b: number) => alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(c.barXml(b)), new alphaTab.Settings()).tempo;
        expect([tempo(0), tempo(5)]).toEqual([53, 53]);
    });
    it('finds a bar on the second page when the first part is missing there', () => {
        const print = '<print new-system="yes"/>';
        const note = (y: number, page: number) => `<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><!-- imgpos: 100, ${y} page: ${page} --></note>`;
        const rest = '<note><rest measure="yes"/><duration>4</duration></note>';
        const c = new Correction(
            `<score-partwise><part><measure>${note(10, 1)}</measure><measure>${rest}</measure></part>` +
                `<part><measure>${note(90, 1)}</measure><measure>${print}${note(500, 2)}</measure></part></score-partwise>`
        );
        expect(findOnPhoto(c, 1)?.page).toBe(2);
    });
});

describe('real scores', () => {
    const examples = ['april', 'fur-elise', 'minuet', 'prelude-c'];
    it.each(examples)('%s survives every kind of correction being undone', name => {
        const c = new Correction(readMusicXml(readFileSync(`../app/assets/examples/${name}.mxl`)));
        const before = c.toXml();
        const content = () => Array.from({ length: c.count }, (_, b) => c.notes(b));
        const notes = JSON.stringify(content());
        expect(JSON.stringify(Array.from({ length: c.count }, (_, b) => new Correction(c.barXml(b)).notes(0).map(n => n.midi)))).toBe(
            JSON.stringify(content().map(b => b.map(n => n.midi)))
        );
        let steps = 0;
        for (let b = 0; b < Math.min(c.count, 12); b++) {
            const [place] = c.notes(b);
            c.movePitch(b, place, 1);
            c.changeLength(b, place, { kind: '16th' });
            c.addAfter(b, place);
            c.toggleRest(b, place);
            c.deleteNote(b, place);
        }
        c.setKey(1, 5);
        c.setClef(1, 0, 1, 'bass');
        c.insertBar(2);
        c.deleteBar(0);
        while (c.canUndo && steps++ < 200) c.undo();
        expect(JSON.stringify(content())).toBe(notes);
        expect(c.toXml()).toBe(before);
    });
});

describe('names of chords', () => {
    const printed = (step: string, text: string, kind: string, more = '') => `<harmony><root><root-step>${step}</root-step></root><kind text="${text}">${kind}</kind>${more}</harmony>`;
    const shown = (c: Correction, b = 0) => c.names(b).map(n => `${nameText(n.name)}@${n.at / QUARTER}`).join(' ');
    const am7 = { root: { step: 'A', alter: 0 }, kind: 'minor-seventh', text: 'm7', bass: null };
    const harmonies = (c: Correction) => [...new DOMParser().parseFromString(c.toXml(), 'application/xml').getElementsByTagName('harmony')].map(h => h.innerHTML);

    it('adds, changes and removes a name', () => {
        const c = score(bar('C4/8', undefined, header()));
        expect(c.nameTimes(0).map(t => t / QUARTER)).toEqual([0, 1, 2, 3]);
        expect(c.setName(0, 2 * QUARTER, am7)).toBe(true);
        expect(shown(c)).toBe('Am7@2');
        expect(c.setName(0, 2 * QUARTER, am7)).toBe(false);
        c.setName(0, 2 * QUARTER, { ...am7, root: { step: 'B', alter: -1 }, bass: { step: 'F', alter: 0 } });
        expect(harmonies(c)).toEqual(['<root><root-step>B</root-step><root-alter>-1</root-alter></root><kind text="m7">minor-seventh</kind><bass><bass-step>F</bass-step></bass>']);
        expect(hand(c, 0)).toBe('C4@0');
        c.setName(0, 2 * QUARTER, null);
        expect(shown(c)).toBe('');
        expect(c.setName(0, 2 * QUARTER, null)).toBe(false);
        c.undo();
        expect(shown(c)).toBe('Bbm7/F@2');
    });
    it('keeps what else is known about a chord only if its kind stays', () => {
        const degree = '<degree><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree>';
        const c = score(bar('C4/8', undefined, header() + printed('C', '7', 'dominant', degree)));
        c.setName(0, 0, { ...c.names(0)[0].name, root: { step: 'D', alter: 0 } });
        expect(harmonies(c)[0]).toContain('<degree>');
        c.setName(0, 0, { ...c.names(0)[0].name, kind: 'major', text: '' });
        expect(harmonies(c)[0]).not.toContain('<degree>');
    });
    it('moves a name past others, but not out of the bar', () => {
        const c = score(bar('C4/8', undefined, header() + printed('C', '', 'major')));
        c.setName(0, QUARTER / 2, am7);
        expect(c.moveName(0, 0, 1)).toBe(QUARTER);
        expect(shown(c)).toBe('Am7@0.5 C@1');
        expect(c.moveName(0, QUARTER / 2, -1)).toBe(0);
        expect(c.moveName(0, 0, -1)).toBeNull();
        c.setName(0, 3 * QUARTER, am7);
        expect(c.moveName(0, 3 * QUARTER, 1)).toBe(3.5 * QUARTER);
        expect(c.moveName(0, 3.5 * QUARTER, 1)).toBeNull();
    });
    it('keeps the time of a name while the bar is too short', () => {
        const c = score(bar('C4/2 D4/2 E4/2 F4/2', 'C3/2 C3/2 C3/2 C3/2', header()));
        c.setName(0, 3 * QUARTER, am7);
        for (const v of [0, 1]) for (let i = 0; i < 3; i++) c.deleteNote(0, at(0, 0, v));
        expect(shown(c)).toBe('Am7@3');
        for (let i = 0; i < 3; i++) c.addAfter(0, at(0));
        expect(shown(c)).toBe('Am7@3');
        expect(placeAllNames(unfold(c.toXml()).xml).xml).toContain('Am7'.slice(1));
    });
    it('writes a new name into the part that has names in this line', () => {
        const part = (id: string, ...bars: string[]) => `<part id="${id}">${bars.join('')}</part>`;
        const c = new Correction(`<score-partwise><part-list/>${part('P1', bar('r/8', 'r/8', header()), bar('r/8', 'r/8'))}${part('P2', bar('C4/8', undefined, header()), bar('C4/8', undefined, printed('G', '7', 'dominant')))}</score-partwise>`);
        c.setName(0, 0, am7);
        expect(c.names(0).map(n => n.part)).toEqual([1]);
    });
    it('shows added notes in the text, and drops them with another kind', () => {
        const degree = '<degree><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree>';
        const c = score(bar('C4/8', undefined, header() + printed('C', '', 'major', degree)));
        expect(shown(c)).toBe('Cadd9@0');
        expect(c.setName(0, 0, { root: { step: 'C', alter: 0 }, kind: 'major', text: '', bass: null })).toBe(true);
        expect(shown(c)).toBe('C@0');
    });
    it('moves a name back into a bar that is too short', () => {
        const c = score(bar('C4/2 D4/2 E4/2 F4/2', 'C3/2 C3/2 C3/2 C3/2', header()));
        c.setName(0, 3 * QUARTER, am7);
        for (const v of [0, 1]) for (let i = 0; i < 3; i++) c.deleteNote(0, at(0, 0, v));
        expect(c.moveName(0, 3 * QUARTER, 1)).toBeNull();
        expect(c.moveName(0, 3 * QUARTER, -1)).toBe(QUARTER / 2);
        expect(shown(c)).toBe('Am7@0.5');
    });
    it('adds a name to the part that has names in the same bar', () => {
        const part = (id: string, ...bars: string[]) => `<part id="${id}">${bars.join('')}</part>`;
        const g = printed('G', '', 'major');
        const c = new Correction(`<score-partwise><part-list/>${part('P1', bar('C4/8', undefined, header()), bar('C4/8', undefined, g))}${part('P2', bar('C4/8', undefined, header() + g), bar('C4/8'))}</score-partwise>`);
        c.setName(0, 2 * QUARTER, am7);
        expect(c.names(0).map(n => n.part)).toEqual([1, 1]);
        expect(c.canUndo).toBe(true);
    });
    it('gives every known text a kind that reads back the same', () => {
        const c = score(bar('C4/8', undefined, header()));
        for (const [text, kind] of nameKinds.slice(1)) {
            c.setName(0, 0, { ...am7, text, kind });
            expect(c.names(0)[0].name).toEqual({ ...am7, text, kind });
        }
    });
});

describe('lyrics', () => {
    const first = { part: 0, staff: 1 };
    /** All words of a verse: the text with its hyphen and what the file says, for each note of each bar. */
    const sung = (c: Correction, verse = 1) =>
        Array.from({ length: c.count }, (_, b) =>
            c.slots(b, first).map(s => (wordText(s.words.get(verse)) || (s.step ? '.' : 'r'))).join(' ')
        ).join(' | ');
    const syllabic = (c: Correction) => [...new DOMParser().parseFromString(c.toXml(), 'application/xml').getElementsByTagName('syllabic')].map(s => s.textContent![0]).join('');
    const type = (c: Correction, bar: number, index: number, text: string, verse = 1) => c.setWords(bar, index, first, verse, syllablesIn(text));

    it('reads what was typed as syllables', () => expect(syllablesIn(" Morn-ing has  bro - ken, it's ")).toEqual([['Morn', true], ['ing', false], ['has', false], ['bro', true], ['ken,', false], ["it's", false]].map(([text, goesOn]) => ({ text, goesOn }))));
    it('keeps several words together that were on one note', () => {
        const before = { text: 'che il', goesOn: false };
        expect(syllablesIn('che al', before)).toEqual([{ text: 'che al', goesOn: false }]);
        expect(syllablesIn('che al-', before)).toEqual([{ text: 'che al', goesOn: true }]);
        expect(syllablesIn('che', before)).toEqual([{ text: 'che', goesOn: false }]);
        expect(syllablesIn('one two three', before)).toHaveLength(3);
        expect(syllablesIn('one two', { text: 'one', goesOn: false })).toHaveLength(2);
    });
    it('writes words below the notes, also into the next bar', () => {
        const c = score(bar('C4/2 r/2 D4/4', undefined, header()), bar('E4/4 F4/4'));
        expect(type(c, 0, 0, 'Morn-ing has')).toEqual({ bar: 1, index: 1 });
        expect(sung(c)).toBe('Morn- r ing | has .');
        expect(syllabic(c)).toBe('bes');
        expect(c.canUndo).toBe(true);
        c.undo();
        expect(sung(c)).toBe('. r . | . .');
    });
    it('changes, joins and removes words', () => {
        const c = score(bar('C4/4 D4/4', undefined, header()), bar('E4/4 F4/4'));
        type(c, 0, 0, 'one two three four');
        type(c, 0, 1, 'to-');
        expect(sung(c)).toBe('one to- | three four');
        expect(syllabic(c)).toBe('sbes');
        type(c, 0, 1, '');
        expect(sung(c)).toBe('one . | three four');
        expect(syllabic(c)).toBe('sss');
    });
    it('changes nothing if the word stays the same', () => {
        const c = score(bar('C4/4 D4/4', undefined, header()));
        expect(type(c, 0, 0, '')).toEqual({ bar: 0, index: 1 });
        expect(c.canUndo).toBe(false);
        type(c, 0, 0, 'one');
        type(c, 0, 0, 'one');
        c.undo();
        expect(c.canUndo).toBe(false);
    });
    it('keeps verses apart', () => {
        const c = score(bar('C4/4 D4/4', undefined, header()));
        type(c, 0, 0, 'one two');
        type(c, 0, 1, 'zwei', 2);
        expect([sung(c, 1), sung(c, 2), c.verses]).toEqual(['one two', '. zwei', 2]);
    });
    it('moves words as far as the first note without one', () => {
        const c = score(bar('C4/4 D4/4', undefined, header()), bar('E4/2 F4/2 G4/4'));
        type(c, 0, 0, 'a b- c');
        type(c, 1, 2, 'd');
        expect(c.moveWords(0, 1, first, 1, 1)).toEqual({ bar: 1, index: 0 });
        expect(sung(c)).toBe('a . | b- c d');
        expect(c.moveWords(1, 0, first, 1, 1)).toBeNull();
        expect(c.moveWords(1, 0, first, 1, -1)).toEqual({ bar: 0, index: 1 });
        expect(sung(c)).toBe('a b- | c d .');
        expect(c.moveWords(0, 1, first, 1, -1)).toBeNull();
        expect(syllabic(c)).toBe('sbes');
    });
    it('finds the next note, over rests and into the next bars', () => {
        const c = score(bar('C4/4 r/4', undefined, header()), bar('r/4 D4/4'), bar('r/8'));
        const next = (b: number, index: number, verse: number | null = null) => c.nextSlot({ bar: b, index }, first, verse);
        expect(next(0, 0)).toEqual({ bar: 1, index: 1 });
        expect(next(1, 1)).toBeNull();
        type(c, 1, 0, 'hey');
        expect(next(0, 0, 1)).toEqual({ bar: 1, index: 0 });
        expect(next(0, 0, 2)).toEqual({ bar: 1, index: 1 });
    });
    it('knows the moved word after a held note left the list', () => {
        const c = score(bar('C4/4 C4/2 D4/2', undefined, header()));
        type(c, 0, 1, 'a');
        c.toggleTie(0, at(0));
        expect(c.moveWords(0, 1, first, 1, 1)).toEqual({ bar: 0, index: 1 });
        expect(sung(c)).toBe('. a');
    });
    it('goes on to the right note after a held note left the list', () => {
        const c = score(bar('C4/4 C4/2 D4/2', undefined, header()));
        type(c, 0, 0, 'a b c');
        c.toggleTie(0, at(0));
        expect(type(c, 0, 1, '')).toEqual({ bar: 0, index: 1 });
        expect(sung(c)).toBe('a c');
    });
    it('prefers a rest with words to a note of another voice without any', () => {
        const two = bar('r/8', undefined, header()).replace('</note>', '<lyric number="1"><text>Hey!</text></lyric></note>').replace(backup, backup + voice('C4/8', 2, 1) + backup);
        expect(sung(score(two))).toBe('Hey!');
    });
    it('keeps the signs right when a bar in the middle of a word goes away', () => {
        const c = score(bar('C4/8', undefined, header()), bar('D4/8'), bar('E4/8'), bar('F4/8'));
        type(c, 0, 0, 'one ev-er-y');
        expect(syllabic(c)).toBe('sbme');
        c.deleteBar(1);
        expect(syllabic(c)).toBe('sbe');
        c.undo();
        expect(syllabic(c)).toBe('sbme');
    });
    it('leaves out notes that are held on', () => {
        const c = score(bar('C4/4 C4/4', undefined, header()), bar('C4/8'));
        c.toggleTie(0, at(0));
        type(c, 0, 0, 'long next');
        expect(sung(c)).toBe('long | next');
    });
    it('puts new words where the others of the line are', () => {
        const c = score(bar('C4/8', undefined, header()), bar('C4/8'));
        c.setWords(0, 0, { part: 0, staff: 2 }, 1, syllablesIn('low'));
        expect(c.staffForWords(1)).toEqual({ part: 0, staff: 2 });
    });
});
