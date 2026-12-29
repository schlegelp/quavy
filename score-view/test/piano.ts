/** Small piano pieces in 4/4, written as text. */
import { barLength, midiOf, QUARTER, readBar } from '../src/bar';
import { parseScore } from '../src/score';

const types: Record<number, string> = { 1: 'eighth', 2: 'quarter', 4: 'half', 8: 'whole' };
/** Such as "C4" or "F#3", with its length in eighth notes. Several notes make a chord. */
export const play = (names: string, length: number, staff: number, more = '') =>
    names
        .split(' ')
        .map((name, i) => {
            const [, step, sign, octave] = /([A-G])([#b]?)(\d)/.exec(name)!;
            const alter = sign && `<alter>${sign === '#' ? 1 : -1}</alter>`;
            return `<note>${i ? '<chord/>' : ''}<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch><duration>${length}</duration>${more}<voice>${staff}</voice><type>${types[length]}</type><staff>${staff}</staff></note>`;
        })
        .join('');
export const back = '<backup><duration>8</duration></backup>';
export const bar = (upper: string, lower: string) => upper + back + lower;
export const piano = (bars: string[], fifths = 0, mode = '') =>
    `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars
        .map((notes, i) => {
            const start = `<attributes><divisions>2</divisions><key><fifths>${fifths}</fifths>${mode && `<mode>${mode}</mode>`}</key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
            return `<measure number="${i + 1}">${i ? '' : start}${notes}</measure>`;
        })
        .join('')}</part></score-partwise>`;

/** Each voice as "start:pitches", in eighth notes and MIDI numbers. */
export function read(xml: string, at = 0) {
    const measure = parseScore(xml).bars[0][at];
    const voices = readBar(measure).voices.map(v => v.events.filter(e => e.notes.some(n => midiOf(n) !== null)).map(e => `${(2 * e.start) / QUARTER}:${e.notes.map(midiOf).join('+')}`));
    return { voices, length: (2 * barLength(readBar(measure))) / QUARTER, measure };
}
