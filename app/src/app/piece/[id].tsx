import { defaultSettings, type FromView, type ToView } from '@clefcatch/score-view/messages';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { goBack } from '../../actions';
import { attempt, messageOf, tell } from '../../dialogs';
import { changePiece, loadScore, saveScore, usePiece } from '../../library';
import { usePlaysRepeats } from '../../repeats';
import { ScoreScreen } from '../../ScoreScreen';
import { ScoreView } from '../../ScoreView';
import { chooseLook, useColours, useLook } from '../../theme';

export default function Player() {
    const colours = useColours();
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePiece(id);
    const [xml, setXml] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    // While another screen is on top, the score view is closed. It opens again with any corrections.
    const isFocused = useIsFocused();
    const startAt = useRef(0);
    const look = useLook();
    const playsRepeats = usePlaysRepeats();

    useEffect(() => {
        if (!isFocused) return;
        let current = true;
        loadScore(id).then(
                text => {
                    if (!current) return;
                    setXml(text);
                    changePiece(id, { lastOpened: new Date().toISOString() });
                },
                error => current && setProblem(messageOf(error))
            );
        return () => {
            current = false;
            setXml(null);
        };
    }, [id, isFocused]);

    const onMessage = (message: FromView, reply: (message: ToView) => void) => {
        if (message.type === 'ready') reply({ type: 'open', xml: xml!, mark: piece?.scan?.mark, settings: piece?.settings ?? defaultSettings, playsRepeats, at: startAt.current, favourite: piece?.favourite, instrument: piece?.instrument ?? 'piano', look });
        else if (message.type === 'settings') attempt('Could not save the settings', () => changePiece(id, { settings: message.settings }));
        else if (message.type === 'look') {
            if (!attempt('Could not save the look', () => chooseLook(message.look))) reply({ type: 'look', look });
        } else if (message.type === 'favourite') {
            const { favourite } = message;
            const isSaved = attempt('Could not save the favourite', () => changePiece(id, { favourite }));
            reply({ type: 'favourite', favourite: isSaved ? favourite : !favourite });
        } else if (message.type === 'changed') {
            // Also for a page that starts again.
            setXml(message.xml);
            saveScore(id, message.xml).catch(error => tell('Could not save the chords', messageOf(error)));
        } else if (message.type === 'correct') {
            startAt.current = message.shown;
            router.push({ pathname: '/correct/[id]', params: { id, bar: String(message.bar) } });
        } else if (message.type === 'close') goBack();
    };

    return (
        <ScoreScreen background={colours.paper} problem={problem}>
            <StatusBar hidden />
            {xml !== null && <ScoreView onMessage={onMessage} />}
        </ScoreScreen>
    );
}
