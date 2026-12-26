import type { FromView, ToView } from '@quavy/score-view/messages';
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView } from 'react-native';
import { goBack } from '../../actions';
import { ask, messageOf, tell } from '../../dialogs';
import { loadScore, readPhoto, saveScore, usePiece } from '../../library';
import { ScoreScreen } from '../../ScoreScreen';
import { ScoreView } from '../../ScoreView';
import { useColours, useLook } from '../../theme';

/** Corrections are saved by themselves, this long after the last one. */
const SAVE_AFTER = 800;

export default function CorrectScreen() {
    const colours = useColours();
    const { id, bar } = useLocalSearchParams<{ id: string; bar?: string }>();
    const piece = usePiece(id);
    const look = useLook();
    const [isLoaded, setLoaded] = useState(false);
    const [problem, setProblem] = useState('');
    // What to show if the phone shuts down the page and it starts again.
    const current = useRef({ xml: '', bar: Number(bar) || 0 });
    /** The score as it is in the library. */
    const saved = useRef('');
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    /** Returns what went wrong, or an empty text. A correction that could not be saved is tried again next time. */
    const save = async (): Promise<string> => {
        clearTimeout(timer.current);
        const { xml } = current.current;
        if (xml === saved.current) return '';
        try {
            await saveScore(id, xml);
            saved.current = xml;
            return '';
        } catch (error) {
            return messageOf(error);
        }
    };
    const saveOrTell = async () => {
        const failure = await save();
        if (failure) await tell('Could not save the correction', failure);
    };

    useEffect(() => {
        loadScore(id).then(
                xml => {
                    current.current.xml = saved.current = xml;
                    setLoaded(true);
                },
                error => setProblem(messageOf(error))
            );
        return () => void saveOrTell();
    }, [id]);

    const onMessage = async (message: FromView, reply: (message: ToView) => void) => {
        if (message.type === 'ready') {
            const scan = piece?.scan;
            const turns = Array.from({ length: scan?.photos ?? 0 }, (_, i) => scan?.turns?.[i] ?? null);
            reply({ type: 'correct', ...current.current, turns, mark: scan?.mark, tempo: piece?.settings?.tempo ?? null, look });
        } else if (message.type === 'photo') {
            const data = await readPhoto(id, message.page).catch(() => null);
            reply({ type: 'photo', page: message.page, data });
        } else if (message.type === 'changed') {
            current.current.xml = message.xml;
            clearTimeout(timer.current);
            timer.current = setTimeout(() => void saveOrTell(), SAVE_AFTER);
        } else if (message.type === 'bar') current.current.bar = message.bar;
        else if (message.type === 'close') {
            const failure = await save();
            if (failure && !(await ask('Could not save the correction', `${failure}\n\nLeave without saving?`, 'Leave', true))) return;
            // Otherwise closing the screen would try once more.
            current.current.xml = saved.current;
            goBack();
        }
    };

    return (
        <ScoreScreen background={colours.panel} problem={problem}>
            <StatusBar style={look.shown === 'dark' ? 'light' : 'dark'} />
            {isLoaded && (
                // Lyrics are typed inside of the score view, which does not see the keyboard.
                <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
                    <ScoreView onMessage={(message, reply) => void onMessage(message, reply)} />
                </KeyboardAvoidingView>
            )}
        </ScoreScreen>
    );
}
