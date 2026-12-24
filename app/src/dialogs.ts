import { Alert, Platform } from 'react-native';

/** Expo wraps messages in technical text: "Call to function … → Caused by: java.lang.RuntimeException: No staves were found." */
export const messageOf = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).replace(/^[\s\S]*Caused by: (?:[\w.$]+: )?/, '');

export function tell(title: string, message: string): Promise<void> {
    if (Platform.OS === 'web') {
        window.alert(`${title}\n\n${message}`);
        return Promise.resolve();
    }
    return new Promise(done => Alert.alert(title, message, [{ text: 'OK', onPress: () => done() }], { onDismiss: done }));
}

export function ask(title: string, message: string, action: string, destructive = false): Promise<boolean> {
    if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    return new Promise(answer =>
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
