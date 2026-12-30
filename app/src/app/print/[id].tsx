import { defaultSettings, type FromView, hasStrings, type PlaySettings, type ToView } from '@quavy/score-view/messages';
import { hasStrumming } from '@quavy/score-view/musicxml';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { androidEngine } from '../../../modules/quavy-engine';
import { goBack } from '../../actions';
import { messageOf } from '../../dialogs';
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
    /** The score view has done its work, and would only take up memory. */
    const [isLaidOut, setLaidOut] = useState(false);
    /** If the view starts again, the phone has shut it down. */
    const isAsked = useRef(false);
    /** The user may have gone back meanwhile. */
    const isOpen = useRef(true);

    useEffect(() => {
        isOpen.current = true;
        loadScore(id).then(setXml, error => setProblem(messageOf(error)));
        return () => void (isOpen.current = false);
    }, [id]);

    const onMessage = async (message: FromView, reply: (message: ToView) => void) => {
        if (!piece || !isOpen.current) return;
        if (message.type === 'ready') {
            if (isAsked.current) return setProblem('This piece needs more memory than the phone has.');
            isAsked.current = true;
            reply({ type: 'print', xml: xml!, mark: piece.scan?.mark, title: piece.title, composer: piece.composer, instrument: piece.instrument, settings });
        } else if (message.type === 'failed') setProblem(message.problem);
        else if (message.type === 'printable') {
            setLaidOut(true);
            try {
                await androidEngine!.print(message.html, safeName(piece.title));
                if (isOpen.current) goBack();
            } catch (error) {
                setProblem(messageOf(error));
            }
        }
    };

    if (problem) return <Text style={texts.empty}>{`Could not print. ${problem}`}</Text>;
    if (!piece || xml === null) return null;
    if (hasStrings(piece.instrument) && !isChosen) {
        return (
            <View style={{ padding: 16, gap: 24 }}>
                {hasStrumming(xml) ? (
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
            {!isLaidOut && (
                <View style={[StyleSheet.absoluteFill, { opacity: 0 }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <ScoreView onMessage={(message, reply) => void onMessage(message, reply)} />
                </View>
            )}
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
                <ActivityIndicator size="large" color={colours.accent} />
                <Text style={texts.quiet}>Preparing the pages…</Text>
            </View>
        </View>
    );
}
