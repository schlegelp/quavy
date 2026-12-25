import type { LookChoice } from '@clefcatch/score-view/looks';
import { router } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { Button } from '../Button';
import { Chip, ChipField } from '../Chip';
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
            <Button label="About Clefcatch" onPress={() => router.push('/about')} />
        </ScrollView>
    );
}
