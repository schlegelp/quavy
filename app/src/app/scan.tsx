import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Image, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { engine, type Photo } from '../../modules/clefcatch-engine';
import { Button } from '../Button';
import { replaceInOrders } from '../collections';
import { attempt, messageOf, tell } from '../dialogs';
import type { Names } from '../heading';
import { InstrumentField } from '../InstrumentField';
import { addScan, allPieces, photosOf, type Piece, removePiece, usePiece } from '../library';
import { readWaiting } from '../reader';
import { colours, inputStyle } from '../theme';

/** With the id of a piece that could not be read, its photos can be changed and read again. */
export default function Scan() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const old = usePiece(id ?? '');
    // What was read from the old photos may be wrong for the new ones.
    const typed: Partial<Names> = { title: old?.title, composer: old?.composer };
    for (const name of old?.automatic ?? []) delete typed[name];
    const insets = useSafeAreaInsets();
    const [photos, setPhotos] = useState<Photo[]>(() => (old ? photosOf(old) : []));
    const [title, setTitle] = useState(typed.title ?? '');
    // Most people play the same instrument as last time.
    const [instrument, setInstrument] = useState(() => (old ?? allPieces().filter(p => p.scan).reduce<Piece | undefined>((a, b) => (a && a.added > b.added ? a : b), undefined))?.instrument);
    /** Checking photos takes a moment. Until all are there, reading would miss some. So does copying them into the library. */
    const [busy, setBusy] = useState<'adding' | 'saving' | null>(null);
    const isSaving = busy === 'saving';

    useEffect(() => {
        if (!isSaving) return;
        // Afterwards the home screen opens, which would surprise someone who is already elsewhere.
        const back = BackHandler.addEventListener('hardwareBackPress', () => true);
        return () => back.remove();
    }, [isSaving]);

    const add = async (from: 'camera' | 'photos') => {
        try {
            if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
                await tell('No access to the camera', 'Allow it in the settings of your phone, or choose existing photos.');
                return;
            }
            const picked =
                from === 'camera'
                    ? await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 })
                    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1, allowsMultipleSelection: true, orderedSelection: true });
            if (picked.canceled) return;
            setBusy('adding');
            const problems = new Set<string>();
            let failed = 0;
            for (const asset of picked.assets) {
                try {
                    const uri = await engine!.asJpeg(asset.uri);
                    // When a phone lies flat over a page, photos usually have the top of the page on the right.
                    const turns = (await engine!.isSideways(uri)) ? 3 : 0;
                    setPhotos(all => [...all, { uri, turns }]);
                } catch (error) {
                    failed++;
                    problems.add(messageOf(error));
                }
            }
            if (failed) await tell(failed === 1 ? 'Could not add one photo' : `Could not add ${failed} photos`, [...problems].join('\n'));
        } catch (error) {
            await tell('Could not add the photo', messageOf(error));
        } finally {
            setBusy(null);
        }
    };

    const read = async () => {
        setBusy('saving');
        let id: string;
        try {
            const { collections = [], favourite } = old ?? {};
            const piece = await addScan(photos, { title: title.trim() || undefined, composer: typed.composer, instrument, collections, favourite });
            id = piece.id;
        } catch (error) {
            setBusy(null);
            await tell('Could not keep the photos', messageOf(error));
            return;
        }
        if (old) {
            // Deleting comes first, because it makes room on a full phone.
            attempt('Could not delete the earlier scan', () => removePiece(old.id));
            attempt('Could not keep the place in the collections', () => replaceInOrders(old.id, id));
        }
        router.dismissTo('/');
        void readWaiting();
        // To show the progress outside the app. Reading goes on without it too, and Android asks only once or twice.
        if (Platform.OS === 'android') void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    };

    const sides = { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right, paddingBottom: 24 + insets.bottom };
    return (
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.form, sides]}>
            <Stack.Screen options={{ headerBackVisible: !isSaving, gestureEnabled: !isSaving }} />
            <Text style={styles.hint}>
                {photos.length
                    ? 'Turn photos that are not upright. All pages together become one piece, in this order.'
                    : 'Take a photo of each page from straight above, in good light. Press the page flat and fill the picture with it.'}
            </Text>
            {photos.length > 0 && (
                <View style={styles.pages}>
                    {photos.map((photo, i) => (
                        <Page
                            key={photo.uri}
                            number={i + 1}
                            photo={photo}
                            disabled={isSaving}
                            onTurn={() => setPhotos(all => all.map(p => (p === photo ? { ...p, turns: (p.turns + 1) % 4 } : p)))}
                            onRemove={() => setPhotos(all => all.filter(p => p !== photo))}
                        />
                    ))}
                </View>
            )}
            <Button kind={photos.length ? 'plain' : 'main'} label={photos.length ? 'Photograph next page' : 'Take a photo'} disabled={!!busy} onPress={() => void add('camera')} />
            <Button label={photos.length ? 'Add existing photos' : 'Choose existing photos'} disabled={!!busy} onPress={() => void add('photos')} />
            {photos.length > 0 && (
                <>
                    <TextInput
                        accessibilityLabel="Title"
                        style={inputStyle}
                        value={title}
                        editable={!isSaving}
                        onChangeText={setTitle}
                        placeholder="Title (empty: read it from the page)"
                        placeholderTextColor={colours.quiet}
                    />
                    <InstrumentField value={instrument} disabled={isSaving} onChange={setInstrument} />
                    <Button kind="main" label={isSaving ? 'Saving…' : busy ? 'Adding photos…' : 'Read the music'} disabled={!!busy} onPress={() => void read()} />
                </>
            )}
        </ScrollView>
    );
}

interface PageProps {
    number: number;
    photo: Photo;
    disabled: boolean;
    onTurn(): void;
    onRemove(): void;
}

function Page({ number, photo, disabled, onTurn, onRemove }: PageProps) {
    return (
        <View style={styles.page}>
            <View style={styles.frame}>
                <Image source={{ uri: photo.uri }} resizeMode="contain" style={[styles.photo, { transform: [{ rotate: `${photo.turns * 90}deg` }] }]} />
            </View>
            <View style={styles.actions}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Turn page ${number}`} disabled={disabled} onPress={onTurn} style={styles.action}>
                    <Text style={styles.actionText}>Turn</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove page ${number}`} disabled={disabled} onPress={onRemove} style={styles.action}>
                    <Text style={styles.actionText}>Remove</Text>
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    form: { paddingTop: 16, gap: 14 },
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet },
    pages: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    page: { width: 156, borderRadius: 10, borderWidth: 1, borderColor: colours.line, backgroundColor: '#fff', overflow: 'hidden' },
    frame: { height: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.panel },
    // Square, so that a turned photo still fits.
    photo: { width: 154, height: 154 },
    actions: { flexDirection: 'row' },
    action: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
    actionText: { fontSize: 15, color: colours.accent }
});
