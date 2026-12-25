/** The buttons with which the user changes the chords and the strumming of a piece. */
import { QUARTER } from './bar';
import { beatOf, chordAt, chordName, kinds, notesOf } from './chords';
import type { Chord, Kind, Strumming } from './messages';
import { $, send } from './page';
import { changeChord, patternName, patterns, strokesOf } from './strum';

/** The bar that the user looks at. */
export interface Place {
    /** Its number in the file, counted from 0. */
    bar: number;
    /** From its start, in the units of QUARTER. */
    at: number;
    length: number;
    time: { beats: number; beatType: number };
    fifths: number;
}

export interface Host {
    /** Shows and keeps the piece with these chords. */
    change(strumming: Strumming): void;
    /** Goes to another beat of the bar, in the units of QUARTER. */
    goTo(at: number): void;
}

const panel = $('chords');
let host: Host;
let strumming: Strumming;
let place: Place;

/** The start of the beat that a place in a bar belongs to. */
const beatAt = () => Math.floor(place.at / beatOf(place.time)) * beatOf(place.time);

/** The last chord that begins in a beat, or the one that goes on there. */
const chordIn = (at: number) => chordAt(strumming.chords, place.bar, at + beatOf(place.time) - 1);

/** With the third and fifth from the key, or major if the root is not in it. */
function triadOn(root: number, fifths: number): Chord {
    const isInKey = (n: number) => (((n * 7 - fifths + 1) % 12) + 24) % 12 < 7;
    const kind = (['major', 'minor', 'diminished'] as const).find(kind => notesOf({ root, kind }).every(isInKey));
    return { root, kind: kind ?? 'major' };
}

const setChord = (chord?: Chord | null) => host.change({ ...strumming, chords: changeChord(strumming.chords, place.bar, beatAt(), beatOf(place.time), chord) });

function row(id: string, buttons: { text: string; more?: string; label?: string; isChosen: boolean; disabled?: boolean; onPress(): void }[]) {
    $(id).replaceChildren(
        ...buttons.map(({ text, more, label, isChosen, disabled = false, onPress }) => {
            const button = document.createElement('button');
            button.role = 'radio';
            button.ariaChecked = String(isChosen);
            button.disabled = disabled;
            if (label) button.ariaLabel = label;
            button.append(text);
            if (more) button.append(Object.assign(document.createElement('small'), { textContent: more }));
            button.addEventListener('click', onPress);
            return button;
        })
    );
}

export function showChordPanel(now: { strumming: Strumming; place: Place; host: Host }) {
    ({ strumming, place, host } = now);
    const { time, fifths, bar } = place;
    const beat = beatOf(time);
    const selected = beatAt();
    const chord = chordIn(selected);
    const arrows = (strokes: string) => strokes.replace(/D/g, '↓').replace(/U/g, '↑').replace(/\./g, '\u2009·\u2009');
    row('pattern', patterns.map(pattern => ({ text: patternName(pattern, time), more: arrows(strokesOf(pattern, time)), isChosen: pattern === strumming.pattern, onPress: () => host.change({ ...strumming, pattern }) })));
    row(
        'beats',
        Array.from({ length: Math.max(1, Math.ceil(place.length / beat)) }, (_, i) => {
            const here = chordIn(i * beat);
            const isNew = i === 0 || strumming.chords.some(p => p.bar === bar && p.at >= i * beat && p.at < (i + 1) * beat);
            const name = here ? chordName(here, fifths) : 'none';
            return { text: isNew ? (here ? name : '–') : '·', label: `Beat ${i + 1}: ${name}`, isChosen: i * beat === selected, onPress: () => host.goTo(i * beat) };
        })
    );
    row('roots', Array.from({ length: 12 }, (_, root) => ({ text: chordName({ root, kind: 'major' }, fifths), isChosen: chord?.root === root, onPress: () => setChord(triadOn(root, fifths)) })));
    row(
        'kinds',
        (Object.keys(kinds) as Kind[]).map(kind => ({
            text: kinds[kind].sign || 'major',
            label: kind.replace('-', ' '),
            isChosen: chord?.kind === kind,
            disabled: !chord,
            onPress: () => setChord({ root: chord!.root, kind })
        }))
    );
    $<HTMLButtonElement>('chord-none').disabled = !chord;
}

$('chord-none').addEventListener('click', () => setChord(null));
$('chord-before').addEventListener('click', () => setChord());

export const isPanelOpen = () => !panel.hidden;
export function openPanel(isOpen: boolean) {
    if (isOpen === isPanelOpen()) return;
    panel.hidden = !isOpen;
    send({ type: 'chording', isOpen });
    document.body.classList.toggle('chording', isOpen);
}

/** The units of the player are smaller. */
export const toTicks = (at: number) => (at * 960) / QUARTER;
export const fromTicks = (ticks: number) => Math.round((ticks * QUARTER) / 960);
