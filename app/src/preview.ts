/** For screens that make a new piece from another one and show it first. */
import { defaultSettings, type FromView, type Instrument, type PlaySettings, type ToView } from '@quavy/score-view/messages';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { attempt, messageOf } from './dialogs';
import { addVersion, loadScore, usePiece } from './library';
import { usePlaysRepeats } from './repeats';
import { useLook } from './theme';

export function usePreview(id: string) {
    const look = useLook();
    const playsRepeats = usePlaysRepeats();
    useKeepAwake();
    const piece = usePiece(id);
    const [xml, setXml] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    // Another screen can open on top, such as the player with a piece from another app.
    const isFocused = useIsFocused();
    const settings = useRef<PlaySettings>({ ...defaultSettings, tempo: piece?.settings?.tempo ?? null, countIn: false });
    const reply = useRef<((message: ToView) => void) | null>(null);
    /** A second tap must not add it twice. */
    const isAdded = useRef(false);

    useEffect(() => {
        loadScore(id).then(setXml, error => setProblem(messageOf(error)));
    }, [id]);

    return {
        piece,
        xml,
        /** Why there is no preview, or empty. */
        problem,
        isShown: xml !== null && isFocused,
        send: (message: ToView) => reply.current?.(message),
        /** What each request needs, whatever is made of the piece. */
        source: () => ({ xml: xml!, mark: piece?.scan?.mark, settings: settings.current, playsRepeats, look }),
        /** Takes the messages that all previews have in common. "start" asks for the first preview. */
        receive(message: FromView, answer: (message: ToView) => void, start: () => void) {
            if (message.type === 'ready') {
                reply.current = answer;
                start();
            } else if (message.type === 'failed') setProblem(message.problem);
            else if (message.type === 'settings') settings.current = message.settings;
        },
        add(title: string, instrument: Instrument, made: { xml: string; tempo: number | null }) {
            if (isAdded.current) return;
            isAdded.current = attempt('Could not add the piece', () => {
                const added = addVersion(piece!, title, instrument, made.xml, {
                    // The preview has no count-in, but the piece does.
                    ...settings.current,
                    tempo: settings.current.tempo ?? made.tempo,
                    countIn: defaultSettings.countIn
                });
                // The way back from the player leads to the list, not to this screen.
                router.replace({ pathname: '/piece/[id]', params: { id: added.id } });
            });
        }
    };
}
