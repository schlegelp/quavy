import type { FromView, ToView } from '@clefcatch/score-view/messages';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../Button';
import { tell } from '../../dialogs';
import { loadLibrary, readPhoto, readScore, saveScore, usePieces } from '../../library';
import { ScoreView } from '../../ScoreView';
import { colours } from '../../theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** Corrections are saved by themselves, this long after the last one. */
const SAVE_AFTER = 800;

export default function CorrectScreen() {
    const { id, bar } = useLocalSearchParams<{ id: string; bar?: string }>();
    const piece = usePieces()?.find(p => p.id === id);
    const insets = useSafeAreaInsets();
    const [isLoaded, setLoaded] = useState(false);
    const [problem, setProblem] = useState('');
    // What to show if the phone shuts down the page and it starts again.
    const current = useRef({ xml: '', bar: Number(bar) || 0 });
    const unsaved = useRef<ReturnType<typeof setTimeout> | null>(null);
    useKeepAwake();

    const save = useRef(async () => {});
    save.current = async () => {
        if (!unsaved.current) return;
        clearTimeout(unsaved.current);
        unsaved.current = null;
        try {
            await saveScore(id, current.current.xml);
        } catch (error) {
            await tell('Could not save the correction', String(error instanceof Error ? error.message : error));
        }
    };

    useEffect(() => {
        loadLibrary()
            .then(() => readScore(id))
            .then(
                xml => {
                    current.current.xml = xml;
                    setLoaded(true);
                },
                error => setProblem(error instanceof Error ? error.message : String(error))
            );
        return () => void save.current();
    }, [id]);

    const onMessage = async (message: FromView, reply: (message: ToView) => void) => {
        if (message.type === 'ready') {
            const scan = piece?.scan;
            const turns = Array.from({ length: scan?.photos ?? 0 }, (_, i) => scan?.turns?.[i] ?? null);
            reply({ type: 'correct', ...current.current, turns, tempo: piece?.settings?.tempo ?? null });
        } else if (message.type === 'photo') {
            const data = await readPhoto(id, message.page).catch(() => null);
            reply({ type: 'photo', page: message.page, data });
        } else if (message.type === 'changed') {
            current.current.xml = message.xml;
            if (unsaved.current) clearTimeout(unsaved.current);
            unsaved.current = setTimeout(() => void save.current(), SAVE_AFTER);
        } else if (message.type === 'bar') current.current.bar = message.bar;
        else if (message.type === 'close') {
            await save.current();
            goBack();
        }
    };

    return (
        <View
            style={[
                styles.screen,
                { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }
            ]}
        >
            <StatusBar style="dark" />
            {isLoaded && <ScoreView onMessage={(message, reply) => void onMessage(message, reply)} />}
            {!!problem && (
                <View style={styles.problem}>
                    <Text style={styles.text}>{problem}</Text>
                    <Button label="Back" onPress={goBack} />
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colours.panel },
    problem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
    text: { fontSize: 16, color: colours.text, textAlign: 'center' }
});
