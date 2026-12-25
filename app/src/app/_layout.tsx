import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { messageOf, tell } from '../dialogs';
import { listAll, loadCollections } from '../collections';
import { addExamplesOnce } from '../examples';
import { loadLibrary } from '../library';
import { readWaiting } from '../reader';
import { colours } from '../theme';

export default function Layout() {
    useEffect(() => {
        const collections = loadCollections();
        loadLibrary()
            .then(() => collections)
            .then(listAll)
            .then(addExamplesOnce)
            .catch(error => tell('Could not read the library', messageOf(error)))
            // Scans that were not finished when the app was closed.
            .then(readWaiting);
        // Android may have stopped the reading while the app was away.
        const watch = AppState.addEventListener('change', state => state === 'active' && void readWaiting());
        return () => watch.remove();
    }, []);
    return (
        <>
            <StatusBar style="dark" />
            <Stack
                screenOptions={{
                    headerStyle: { backgroundColor: colours.panel },
                    headerTintColor: colours.accent,
                    headerTitleStyle: { color: colours.text },
                    contentStyle: { backgroundColor: colours.paper }
                }}
            >
                <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Clefcatch' }} />
                <Stack.Screen name="piece/[id]" options={{ headerShown: false }} />
                <Stack.Screen name="correct/[id]" options={{ headerShown: false, gestureEnabled: false }} />
                <Stack.Screen name="scan" options={{ title: 'Scan sheet music' }} />
                <Stack.Screen name="details/[id]" options={{ title: 'Details' }} />
                <Stack.Screen name="photos/[id]" options={{ title: 'Photos' }} />
                <Stack.Screen name="about" options={{ title: 'About Clefcatch' }} />
                <Stack.Screen name="licences" options={{ title: 'Licences' }} />
                <Stack.Screen name="licence" options={{ title: 'Licence' }} />
            </Stack>
        </>
    );
}
