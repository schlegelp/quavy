import type { ToView } from '@clefcatch/score-view/messages';
import { useEffect, useRef } from 'react';
import { useLook } from './theme';

type Reply = (message: ToView) => void;

/** Tells an open score view about new colours. Give it the reply function of each message from there. */
export function useLookMessages() {
    const look = useLook();
    const reply = useRef<Reply | null>(null);
    useEffect(() => reply.current?.({ type: 'look', look }), [look]);
    return { look, listenTo: (next: Reply) => void (reply.current = next) };
}
