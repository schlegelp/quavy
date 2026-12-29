import type { LookChoice } from '@quavy/score-view/looks';
import { router } from 'expo-router';
import { Platform, ScrollView, Text, View } from 'react-native';
import { canBackUp, chooseBackup, useBackup } from '../backup';
import { Button } from '../Button';
import { Chip, ChipField } from '../Chip';
import { addFromCopy, canCopy, saveLibrary, useCopying } from '../copy';
import { attempt } from '../dialogs';
import { choosePlaysRepeats, usePlaysRepeats } from '../repeats';
import { chooseLook, useLook, usePagePadding, useTexts } from '../theme';
import { openDownload } from '../UpdateNote';
import { canLookForUpdates, chooseUpdates, useLooksForUpdates, useUpdate } from '../updates';

const looks: [LookChoice, string][] = [
    ['auto', 'Automatic'],
    ['light', 'Light'],
    ['sepia', 'Sepia'],
    ['dark', 'Dark']
];

const aboutBackup =
    Platform.OS === 'ios'
        ? 'On adds your pieces and photos to the backup that this phone makes in iCloud or on a computer, if you use one. With Off, save a copy before you change to a new phone.'
        : 'On adds your pieces and photos to the backup that this phone makes with Google, if you use one. Google allows 25 MB for each app, which is enough for the scores, but not for many photos. With Off, the library also stays behind when you set up a new phone from this one, so save a copy before.';

export default function Settings() {
    const padding = usePagePadding();
    const texts = useTexts();
    const { chosen } = useLook();
    const playsRepeats = usePlaysRepeats();
    const busy = useCopying();
    const isInBackup = useBackup();
    const looksForUpdates = useLooksForUpdates();
    const update = useUpdate();
    return (
        <ScrollView contentContainerStyle={[{ paddingTop: 16, gap: 32 }, padding]}>
            <Choice label="Look" options={looks} chosen={chosen} onChoose={chooseLook} about="For the whole app, with the sheet music. Automatic is light or dark, as your phone is." />
            <Choice
                label="Repeats"
                options={[
                    [true, 'Play'],
                    [false, 'Skip']
                ]}
                chosen={playsRepeats}
                onChoose={choosePlaysRepeats}
                about="Skip takes the shortest way through: each passage once, with its last ending. You can choose differently for a piece in its player."
            />
            {canBackUp && (
                <Choice
                    label="Library in the phone's backup"
                    options={[
                        [false, 'Off'],
                        [true, 'On']
                    ]}
                    chosen={isInBackup}
                    onChoose={chooseBackup}
                    about={aboutBackup}
                />
            )}
            {canCopy && (
                <View style={{ gap: 10 }}>
                    <Text style={texts.quiet}>Library</Text>
                    <Button label={busy === 'save' ? 'Saving…' : 'Save a copy'} disabled={!!busy} onPress={() => void saveLibrary()} />
                    <Button label={busy === 'add' ? 'Adding…' : 'Add pieces from a copy'} disabled={!!busy} onPress={() => void addFromCopy()} />
                    <Text style={texts.quiet}>One file with all your pieces, photos, collections and settings, to keep safe or to move to another phone. Adding a copy never changes pieces that you have already.</Text>
                </View>
            )}
            {canLookForUpdates && (
                <View style={{ gap: 10 }}>
                    <Choice
                        label="Look for updates"
                        options={[
                            [false, 'Off'],
                            [true, 'On']
                        ]}
                        chosen={looksForUpdates}
                        onChoose={chooseUpdates}
                        about="On uses the internet once a day to ask GitHub, where Quavy is published, for the number of the newest version. Nothing about you or your music is sent. With Off, Quavy never goes online."
                    />
                    {update && <Button label={`Download Quavy ${update.version}`} onPress={() => void openDownload()} />}
                </View>
            )}
            <Button label="About Quavy" onPress={() => router.push('/about')} />
        </ScrollView>
    );
}

function Choice<T extends string | boolean>({ label, options, chosen, onChoose, about }: { label: string; options: [T, string][]; chosen: T; onChoose(value: T): void; about: string }) {
    const texts = useTexts();
    return (
        <View style={{ gap: 10 }}>
            <ChipField label={label} isChoice>
                {options.map(([value, name]) => (
                    <Chip key={String(value)} role="radio" label={name} isChosen={value === chosen} onPress={() => attempt('Could not save the choice', () => onChoose(value))} />
                ))}
            </ChipField>
            <Text style={texts.quiet}>{about}</Text>
        </View>
    );
}
