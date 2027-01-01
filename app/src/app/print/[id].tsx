import { defaultSettings, type FromView, hasStrings, type PlaySettings, type ToView } from '@quavy/score-view/messages';
import { hasMelody, hasStrumming } from '@quavy/score-view/musicxml';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { androidEngine } from '../../../modules/quavy-engine';
import { goBack } from '../../actions';
import { messageOf, whenOnScreen } from '../../dialogs';
import { loadScore, safeName, usePiece } from '../../library';
import { Button } from '../../Button';
import { ChoiceField } from '../../Chip';
import { ScoreView } from '../../ScoreView';
import { useColours, useTexts } from '../../theme';

const staves: [NonNullable<PlaySettings['staves']>, string][] = [
    ['both', 'Notes and tablature'],
    ['notes', 'Only notes'],
    ['tablature', 'Only tablature']
];
const parts: [boolean, string][] = [
    [true, 'Chords and melody'],
    [false, 'Only chords']
];

/** Lays out a piece for paper and opens the phone's print window. After that, it leaves by itself. For guitar and ukulele, the user first chooses what to print. */
export default function PrintScreen() {
    const colours = useColours();
    const texts = useTexts();
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePiece(id);
    const [xml, setXml] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    /** As in the player, unless the user chooses something else here. */
    const [settings, setSettings] = useState<PlaySettings>(piece?.settings ?? defaultSettings);
    const [isChosen, setChosen] = useState(false);
    /** The finished pages. Then the score view has done its work, and would only take up memory. */
    const [html, setHtml] = useState<string | null>(null);
    /** If the view starts again, the phone has shut it down. */
    const isAsked = useRef(false);
    // Another screen can open on top, such as the player with a piece from another app. Printing waits until this one is back.
    const isFocused = useIsFocused();

    useEffect(() => void loadScore(id).then(setXml, error => setProblem(messageOf(error))), [id]);
    useEffect(() => {
        if (html === null || !isFocused) return;
        let isOpen = true;
        // Android does not open windows while the user is in another app.
        whenOnScreen()
            .then(() => isOpen && androidEngine!.print(html, safeName(piece?.title ?? '')))
            .then(
                wasOpened => isOpen && wasOpened && goBack(),
                error => isOpen && setProblem(messageOf(error))
            );
        return () => {
            isOpen = false;
            androidEngine!.cancelPrint();
        };
    }, [html, isFocused]);

    const onMessage = (message: FromView, reply: (message: ToView) => void) => {
        if (!piece) return;
        if (message.type === 'ready') {
            if (isAsked.current) return setProblem('This piece needs more memory than the phone has.');
            isAsked.current = true;
            reply({ type: 'print', xml: xml!, mark: piece.scan?.mark, title: piece.title, composer: piece.composer, instrument: piece.instrument, settings });
        } else if (message.type === 'failed') setProblem(message.problem);
        else if (message.type === 'printable') setHtml(message.html);
    };

    if (problem) return <Text style={texts.empty}>{`Could not print. ${problem}`}</Text>;
    if (!piece || xml === null) return null;
    const isStrummed = hasStrumming(xml);
    // Of a piece with only chords and words, everything is printed.
    const hasChoice = hasStrings(piece.instrument) && (!isStrummed || hasMelody(xml));
    if (hasChoice && !isChosen) {
        return (
            <View style={{ padding: 16, gap: 24 }}>
                {isStrummed ? (
                    <ChoiceField label="What to print" options={parts} chosen={settings.melody ?? true} onChoose={melody => setSettings({ ...settings, melody })} />
                ) : (
                    <ChoiceField label="What to print" options={staves} chosen={settings.staves ?? 'both'} onChoose={staves => setSettings({ ...settings, staves })} />
                )}
                <Button kind="main" label="Continue" onPress={() => setChosen(true)} />
            </View>
        );
    }
    return (
        <View style={{ flex: 1 }}>
            {/* It does the work, but there is nothing to see. */}
            {html === null && (
                <View style={[StyleSheet.absoluteFill, { opacity: 0 }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <ScoreView onMessage={onMessage} />
                </View>
            )}
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
                <ActivityIndicator size="large" color={colours.accent} />
                <Text style={texts.quiet}>Preparing the pages…</Text>
            </View>
        </View>
    );
}
