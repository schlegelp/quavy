/** Small scores in MusicXML, to test what is read from them. */
import * as alphaTab from '@coderline/alphatab';

/** A whole note, or a grace note. "tie" says whether a tie starts or stops here. */
export const note = (step: string, octave: number, staff: number, { tie = '', isGrace = false } = {}) =>
    `<note>${isGrace ? '<grace/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch>${isGrace ? '' : '<duration>4</duration>'}${tie && `<tie type="${tie}"/>`}<voice>${staff}</voice><type>${isGrace ? 'eighth' : 'whole'}</type><staff>${staff}</staff>${tie && `<notations><tied type="${tie}"/></notations>`}</note>`;

/** Back to the start of the bar, for the next staff. */
export const back = '<backup><duration>4</duration></backup>';

/** For the first bar. */
export const start = (staves: number) =>
    `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves}</staves>${['<clef number="1"><sign>G</sign><line>2</line></clef>', '<clef number="2"><sign>F</sign><line>4</line></clef>'].slice(0, staves).join('')}</attributes>`;

/** A score with these bars for each part. */
export const scoreOf = (...parts: string[][]) =>
    `<score-partwise><part-list>${parts.map((_, i) => `<score-part id="P${i + 1}"><part-name/></score-part>`).join('')}</part-list>${parts
        .map((bars, i) => `<part id="P${i + 1}">${bars.map((b, j) => `<measure number="${j + 1}">${b}</measure>`).join('')}</part>`)
        .join('')}</score-partwise>`;

export const load = (xml: string) => alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), new alphaTab.Settings());
