import type { FromView, ToView } from '@clefcatch/score-view/messages';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { goBack } from '../../actions';
import { messageOf, tell } from '../../dialogs';
import { loadLibrary, readPhoto, readScore, saveScore, usePiece } from '../../library';
import { ScoreScreen } from '../../ScoreScreen';
import { ScoreView } from '../../ScoreView';
import { colours } from '../../theme';

/** Corrections are saved by themselves, this long after the last one. */
const SAVE_AFTER = 800;

export default function CorrectScreen() {
    const { id, bar } = useLocalSearchParams<{ id: string; bar?: string }>();
    const piece = usePiece(id);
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
            await tell('Could not save the correction', messageOf(error));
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
                error => setProblem(messageOf(error))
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
        <ScoreScreen background={colours.panel} problem={problem}>
            <StatusBar style="dark" />
            {isLoaded && <ScoreView onMessage={(message, reply) => void onMessage(message, reply)} />}
        </ScoreScreen>
    );
}
