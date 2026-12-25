import { Alert, AppState, Platform } from 'react-native';

/** Expo wraps messages in technical text: "Call to function … → Caused by: java.lang.RuntimeException: No staves were found." */
export const messageOf = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).replace(/^[\s\S]*Caused by: (?:[\w.$]+: )?/, '');

const whenOnScreen = () =>
    new Promise<void>(done => {
        if (AppState.currentState === 'active') return done();
        const watch = AppState.addEventListener('change', state => {
            if (state !== 'active') return;
            watch.remove();
            done();
        });
    });

let last: Promise<unknown> = Promise.resolve();

/**
 * One dialog after the other, and only while the app is on the screen. Android would
 * otherwise replace the open dialog with the new one, or never show it, and we would
 * wait for the answer for ever.
 */
function inTurn<T>(show: (done: (answer: T) => void) => void): Promise<T> {
    const answer = last.then(whenOnScreen).then(() => new Promise<T>(show));
    last = answer.catch(() => {});
    return answer;
}

export function tell(title: string, message: string): Promise<void> {
    if (Platform.OS === 'web') {
        window.alert(`${title}\n\n${message}`);
        return Promise.resolve();
    }
    return inTurn<void>(done => Alert.alert(title, message, [{ text: 'OK', onPress: () => done() }], { onDismiss: () => done() }));
}

export function ask(title: string, message: string, action: string, destructive = false): Promise<boolean> {
    if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    return inTurn<boolean>(answer =>
        Alert.alert(
            title,
            message,
            [
                { text: 'Cancel', style: 'cancel', onPress: () => answer(false) },
                { text: action, style: destructive ? 'destructive' : 'default', onPress: () => answer(true) }
            ],
            { onDismiss: () => answer(false) }
        )
    );
}

/** Does something that may fail, for example on a full phone, and tells the user if it did. Returns whether it worked. */
export function attempt(problem: string, action: () => void): boolean {
    try {
        action();
        return true;
    } catch (error) {
        void tell(problem, messageOf(error));
        return false;
    }
}
