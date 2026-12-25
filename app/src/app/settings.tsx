import type { LookChoice } from '@quavy/score-view/looks';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button } from '../Button';
import { Chip, ChipField } from '../Chip';
import { addFromCopy, canCopy, saveLibrary } from '../copy';
import { attempt } from '../dialogs';
import { choosePlaysRepeats, usePlaysRepeats } from '../repeats';
import { chooseLook, useLook, usePagePadding, useTexts } from '../theme';

const looks: [LookChoice, string][] = [
    ['auto', 'Automatic'],
    ['light', 'Light'],
    ['sepia', 'Sepia'],
    ['dark', 'Dark']
];

export default function Settings() {
    const padding = usePagePadding();
    const texts = useTexts();
    const { chosen } = useLook();
    const playsRepeats = usePlaysRepeats();
    const [busy, setBusy] = useState<'save' | 'add' | null>(null);
    const run = (what: 'save' | 'add', action: () => Promise<void>) => {
        setBusy(what);
        void action().finally(() => setBusy(null));
    };
    return (
        <ScrollView contentContainerStyle={[{ paddingTop: 16, gap: 32 }, padding]}>
            <View style={{ gap: 10 }}>
                <ChipField label="Look" isChoice>
                    {looks.map(([look, label]) => (
                        <Chip key={look} role="radio" label={label} isChosen={look === chosen} onPress={() => attempt('Could not save the look', () => chooseLook(look))} />
                    ))}
                </ChipField>
                <Text style={texts.quiet}>For the whole app, with the sheet music. Automatic is light or dark, as your phone is.</Text>
            </View>
            <View style={{ gap: 10 }}>
                <ChipField label="Repeats" isChoice>
                    {[true, false].map(plays => (
                        <Chip key={String(plays)} role="radio" label={plays ? 'Play' : 'Skip'} isChosen={plays === playsRepeats} onPress={() => attempt('Could not save the choice', () => choosePlaysRepeats(plays))} />
                    ))}
                </ChipField>
                <Text style={texts.quiet}>Skip takes the shortest way through: each passage once, with its last ending. You can choose differently for a piece in its player.</Text>
            </View>
            {canCopy && (
                <View style={{ gap: 10 }}>
                    <Text style={texts.quiet}>Library</Text>
                    <Button label={busy === 'save' ? 'Saving…' : 'Save a copy'} disabled={!!busy} onPress={() => run('save', saveLibrary)} />
                    <Button label={busy === 'add' ? 'Adding…' : 'Add pieces from a copy'} disabled={!!busy} onPress={() => run('add', addFromCopy)} />
                    <Text style={texts.quiet}>One file with all your pieces, photos, collections and settings, to keep safe or to move to another phone. Adding a copy never changes pieces that you have already.</Text>
                </View>
            )}
            <Button label="About Quavy" onPress={() => router.push('/about')} />
        </ScrollView>
    );
}
