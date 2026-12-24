import { defaultSettings, type FromView, type ToView } from '@clefcatch/score-view/messages';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../Button';
import { changePiece, loadLibrary, readScore, usePieces } from '../../library';
import { ScoreView } from '../../ScoreView';
import { colours } from '../../theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Player() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePieces()?.find(p => p.id === id);
    const insets = useSafeAreaInsets();
    const [xml, setXml] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    useKeepAwake();

    useEffect(() => {
        let current = true;
        loadLibrary()
            .then(() => readScore(id))
            .then(
                text => {
                    if (!current) return;
                    setXml(text);
                    changePiece(id, { lastOpened: new Date().toISOString() });
                },
                error => current && setProblem(error instanceof Error ? error.message : String(error))
            );
        return () => {
            current = false;
        };
    }, [id]);

    const onMessage = (message: FromView) => {
        if (message.type === 'settings') changePiece(id, { settings: message.settings });
        else if (message.type === 'close') goBack();
    };
    const message: ToView | null = xml === null ? null : { type: 'open', xml, settings: piece?.settings ?? defaultSettings };

    return (
        <View
            style={[
                styles.screen,
                { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }
            ]}
        >
            <StatusBar hidden />
            {message && <ScoreView message={message} onMessage={onMessage} />}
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
    screen: { flex: 1, backgroundColor: colours.paper },
    problem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
    text: { fontSize: 16, color: colours.text, textAlign: 'center' }
});
