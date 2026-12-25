import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { messageOf, tell } from '../dialogs';
import { addExamplesOnce } from '../examples';
import { loadLibrary } from '../library';
import { readWaiting } from '../reader';
import { colours } from '../theme';

export default function Layout() {
    useEffect(() => {
        loadLibrary()
            .then(addExamplesOnce)
            .catch(error => tell('Could not read the library', messageOf(error)))
            // Scans that were not finished when the app was closed.
            .then(readWaiting)
            .catch(error => tell('Could not read the music', messageOf(error)));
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
                <Stack.Screen name="index" options={{ title: 'Clefcatch' }} />
                <Stack.Screen name="piece/[id]" options={{ headerShown: false }} />
                <Stack.Screen name="correct/[id]" options={{ headerShown: false, gestureEnabled: false }} />
                <Stack.Screen name="scan" options={{ title: 'Scan sheet music' }} />
                <Stack.Screen name="details/[id]" options={{ title: 'Details' }} />
            </Stack>
        </>
    );
}
