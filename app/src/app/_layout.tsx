import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { androidEngine } from '../../modules/quavy-engine';
import { applyBackup } from '../backup';
import { attempt, messageOf, tell } from '../dialogs';
import { listAll, loadCollections } from '../collections';
import { addNewExamples } from '../examples';
import { loadLibrary } from '../library';
import { readWaiting, setAway } from '../reader';
import { watchForFiles } from '../received';
import { useColours, useLook } from '../theme';
import { lookForUpdate, startUpdates } from '../updates';

export default function Layout() {
    const colours = useColours();
    const { shown } = useLook();
    useEffect(() => androidEngine?.styleBars(shown === 'dark'), [shown]);
    useEffect(() => {
        const collections = loadCollections();
        loadLibrary()
            .then(() => collections)
            .then(listAll)
            // They are only an extra, for example when the phone is full.
            .then(() => addNewExamples().catch(() => {}))
            .catch(error => tell('Could not read the library', messageOf(error)))
            // Scans that were not finished when the app was closed.
            .then(() => readWaiting());
        // Android may have stopped the reading while the app was away.
        const watch = AppState.addEventListener('change', state => {
            // In between, for example under a question from the phone, the app is "inactive".
            if (state !== 'inactive') setAway(state !== 'active');
            if (state !== 'active') return;
            void readWaiting();
            void lookForUpdate();
        });
        return () => watch.remove();
    }, []);
    useEffect(() => void attempt('Could not set up the backup', applyBackup), []);
    useEffect(watchForFiles, []);
    useEffect(() => void startUpdates(), []);
    return (
        // iPhones draw the back button to match.
        <ThemeProvider value={shown === 'dark' ? DarkTheme : DefaultTheme}>
            <Stack
                screenOptions={{
                    headerStyle: { backgroundColor: colours.panel },
                    headerTintColor: colours.accent,
                    headerTitleStyle: { color: colours.text },
                    contentStyle: { backgroundColor: colours.paper },
                    // The clock and the other signs at the top edge of the phone.
                    statusBarStyle: shown === 'dark' ? 'light' : 'dark'
                }}
            >
                <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Quavy' }} />
                <Stack.Screen name="piece/[id]" options={{ headerShown: false, statusBarHidden: true }} />
                <Stack.Screen name="correct/[id]" options={{ headerShown: false, gestureEnabled: false }} />
                <Stack.Screen name="arrangement/[id]" options={{ title: 'Arrange' }} />
                <Stack.Screen name="easier/[id]" options={{ title: 'Make it easier' }} />
                <Stack.Screen name="print/[id]" options={{ title: 'Print' }} />
                <Stack.Screen name="scan" options={{ title: 'Scan sheet music' }} />
                <Stack.Screen name="details/[id]" options={{ title: 'Details' }} />
                <Stack.Screen name="photos/[id]" options={{ title: 'Pages' }} />
                <Stack.Screen name="settings" options={{ title: 'Settings' }} />
                <Stack.Screen name="about" options={{ title: 'About Quavy' }} />
                <Stack.Screen name="licences" options={{ title: 'Licences' }} />
                <Stack.Screen name="licence" options={{ title: 'Licence' }} />
            </Stack>
        </ThemeProvider>
    );
}
