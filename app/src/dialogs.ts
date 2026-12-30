import { Alert, AppState, Linking, Platform } from 'react-native';

/** Expo wraps messages in technical text: "Call to function … → Caused by: java.lang.RuntimeException: No staves were found." */
export const messageOf = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).replace(/^[\s\S]*Caused by: (?:[\w.$]+: )?/, '');

/** Waits until the user is in the app. */
export const whenOnScreen = () =>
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
 * otherwise replace the open dialog with the new one.
 *
 * Android also loses a dialog if the user leaves the app just before it opens, or changes
 * the size of the text while it is open. So we show it again when the user comes back,
 * which replaces the old one if that is still there.
 */
function inTurn<T>(show: (done: (answer: T) => void) => void): Promise<T> {
    const answer = last.then(whenOnScreen).then(
        () =>
            new Promise<T>(resolve => {
                const done = (value: T) => {
                    back?.remove();
                    resolve(value);
                };
                const back = Platform.OS === 'android' ? AppState.addEventListener('change', state => state === 'active' && show(done)) : null;
                show(done);
            })
    );
    last = answer.catch(() => {});
    return answer;
}

export function tell(title: string, message: string): Promise<void> {
    if (Platform.OS === 'web') {
        window.alert(`${title}\n\n${message}`);
        return Promise.resolve();
    }
    return inTurn<void>(done => Alert.alert(title, message, [{ text: 'OK', onPress: () => done() }]));
}

export function ask(title: string, message: string, action: string, { isDanger = false, cancel = 'Cancel' } = {}): Promise<boolean> {
    if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    return inTurn<boolean>(answer =>
        Alert.alert(title, message, [
            { text: cancel, style: 'cancel', onPress: () => answer(false) },
            { text: action, style: isDanger ? 'destructive' : 'default', onPress: () => answer(true) }
        ])
    );
}

/** In the browser. */
export const openWebsite = (url: string) => void Linking.openURL(url).catch(error => tell('Could not open the website', messageOf(error)));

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
