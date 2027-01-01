/** The settings that the player and the correction screen share. */
import * as alphaTab from '@coderline/alphatab';
import { placeAllNames } from './chords';
import { addClefChanges } from './clefs';
import { type Colours, type Look, looks, variablesOf } from './looks';
import { $, scriptUrl } from './page';

export const fontUrl = () => `data:font/woff2;base64,${$('font').textContent}`;

let loading: Promise<unknown> | null = null;

/** Makes the music font available to buttons and drawings. Returns its name. */
export async function musicFont(): Promise<string> {
    loading ??= new FontFace('Music', `url(${fontUrl()})`).load().then(font => document.fonts.add(font));
    await loading.catch(error => {
        // There may be more memory the next time.
        loading = null;
        throw error;
    });
    return 'Music';
}

/** Changes the colours of the page. The score has to be drawn again after it. */
export function applyLook(settings: alphaTab.Settings, look: Look) {
    document.documentElement.setAttribute('style', variablesOf(look));
    setColours(settings, looks[look]);
}

export function setColours(settings: alphaTab.Settings, { text, staffLine, barNumber }: Pick<Colours, 'text' | 'staffLine' | 'barNumber'>) {
    const colour = (hex: string) => alphaTab.model.Color.fromJson(hex)!;
    const { resources } = settings.display;
    // Piano music often has two voices per staff. Draw both in black, not one in grey.
    resources.mainGlyphColor = resources.secondaryGlyphColor = resources.scoreInfoColor = resources.barSeparatorColor = colour(text);
    resources.staffLineColor = colour(staffLine);
    resources.barNumberColor = colour(barNumber);
}

/** alphaTab takes 120 for a score that begins without a tempo. Later changes in the score stay as they are. */
export function setStartTempo(score: alphaTab.model.Score, tempo: number | null) {
    const [first] = score.masterBars[0].tempoAutomations;
    if (tempo && first && !first.isVisible) first.value = tempo;
}

/** Reads a score to be shown, with what alphaTab leaves out or places wrongly. Expects QUARTER units per quarter note. */
export function loadScore(source: string, settings: alphaTab.Settings): alphaTab.model.Score {
    const { xml, named } = placeAllNames(source);
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), settings);
    addClefChanges(score, xml);
    hideNameRests(score, named);
    return score;
}

/** Hides the rests that only carry the names of chords, see placeAllNames(). */
function hideNameRests(score: alphaTab.model.Score, named: { part: number; bar: number }[]) {
    for (const { part, bar } of named) {
        // All names of the bar are in this voice.
        const voice = score.tracks[part].staves[0].bars[bar].voices.findLast(v => v.beats.some(b => b.hasChord));
        voice?.beats.forEach(hideRest);
    }
}

/** It still takes its room, and what is above or below it stays. */
export function hideRest(beat: alphaTab.model.Beat) {
    const { BeatStyle, BeatSubElement, Color } = alphaTab.model;
    beat.style = new BeatStyle();
    for (const element of [BeatSubElement.StandardNotationRests, BeatSubElement.GuitarTabRests, BeatSubElement.SlashRests]) beat.style.colors.set(element, new Color(0, 0, 0, 0));
}

/** For all instruments, with a tablature for the staves that have one. */
export function makeSettingsForAll(): alphaTab.Settings {
    const settings = makeSettings();
    settings.display.staveProfile = alphaTab.StaveProfile.Default;
    // Only numbers on lines, as in most songbooks. Otherwise stems and beams would run through them when there are no notes above.
    settings.notation.rhythmMode = alphaTab.TabRhythmMode.Hidden;
    return settings;
}

export function makeSettings(): alphaTab.Settings {
    const settings = new alphaTab.Settings();
    settings.core.enableLazyLoading = false;
    settings.core.engine = 'svg';
    // Everything comes from this one page: the app has no web server to load from.
    settings.core.scriptFile = scriptUrl($('alphatab').textContent!);
    settings.core.smuflFontSources = new Map([[alphaTab.FontFileFormat.Woff2, fontUrl()]]);
    settings.display.staveProfile = alphaTab.StaveProfile.Score;
    settings.display.padding = [12, 8];
    // As in songbooks: large and upright, to be read while playing.
    settings.display.resources.elementFonts.set(alphaTab.NotationElement.EffectChordNames, new alphaTab.model.Font('system-ui, sans-serif', 17, alphaTab.model.FontStyle.Plain, alphaTab.model.FontWeight.Bold));
    settings.display.resources.elementFonts.set(alphaTab.NotationElement.EffectLyrics, new alphaTab.model.Font('system-ui, sans-serif', 15, alphaTab.model.FontStyle.Plain));
    settings.display.lyricLinesPaddingBetween = 2;
    settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
    settings.player.enableCursor = false;
    settings.player.enableUserInteraction = false;
    settings.player.scrollMode = alphaTab.ScrollMode.Off;
    if (!window.isSecureContext) settings.player.outputMode = alphaTab.PlayerOutputMode.WebAudioScriptProcessor;
    for (const element of ['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'ScoreCopyright', 'TrackNames', 'GuitarTuning'] as const) {
        settings.notation.elements.set(alphaTab.NotationElement[element], false);
    }
    return settings;
}
