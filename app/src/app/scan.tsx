import * as ImagePicker from 'expo-image-picker';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { engine, type Photo } from '../../modules/clefcatch-engine';
import { Button } from '../Button';
import { messageOf, tell } from '../dialogs';
import { addScan } from '../library';
import { colours, inputStyle } from '../theme';

export default function Scan() {
    const insets = useSafeAreaInsets();
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [title, setTitle] = useState('');
    /** From 0 to 1 while reading, otherwise null. */
    const [progress, setProgress] = useState<number | null>(null);
    const isReading = progress !== null;
    /** Checking a photo takes a moment. Until all are there, reading would miss some. */
    const [isAdding, setAdding] = useState(false);

    useEffect(() => {
        const events = engine?.addListener('progress', ({ share }) => setProgress(share));
        return () => events?.remove();
    }, []);
    useEffect(() => {
        if (!isReading) return;
        // Going back would lose the result, so ignore the back button for now.
        const back = BackHandler.addEventListener('hardwareBackPress', () => true);
        return () => back.remove();
    }, [isReading]);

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
            setAdding(true);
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
            setAdding(false);
        }
    };

    const read = async () => {
        setProgress(0);
        try {
            const { musicXml, ...scan } = await engine!.read(photos);
            const name = title.trim() || `Scan of ${new Date().toLocaleDateString()}`;
            const piece = await addScan(musicXml, name, photos.map(p => p.uri), { photos: photos.length, turns: photos.map(p => p.turns), ...scan });
            router.replace({ pathname: '/piece/[id]', params: { id: piece.id } });
        } catch (error) {
            setProgress(null);
            await tell('Could not read the music', messageOf(error));
        }
    };

    const sides = { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right, paddingBottom: 24 + insets.bottom };
    if (progress !== null) {
        return (
            <View style={[styles.reading, sides]}>
                <Stack.Screen options={{ headerBackVisible: false, gestureEnabled: false }} />
                <StayAwake />
                <Text style={styles.title}>Reading the music…</Text>
                <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}>
                    <View style={[styles.bar, { width: `${progress * 100}%` }]} />
                </View>
                <Text style={styles.hint}>This can take a minute or more per page. Please keep the app open.</Text>
            </View>
        );
    }
    return (
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.form, sides]}>
            <Stack.Screen options={{ headerBackVisible: true, gestureEnabled: true }} />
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
                            onTurn={() => setPhotos(all => all.map(p => (p === photo ? { ...p, turns: (p.turns + 1) % 4 } : p)))}
                            onRemove={() => setPhotos(all => all.filter(p => p !== photo))}
                        />
                    ))}
                </View>
            )}
            <Button kind={photos.length ? 'plain' : 'main'} label={photos.length ? 'Photograph next page' : 'Take a photo'} disabled={isAdding} onPress={() => void add('camera')} />
            <Button label={photos.length ? 'Add existing photos' : 'Choose existing photos'} disabled={isAdding} onPress={() => void add('photos')} />
            {photos.length > 0 && (
                <>
                    <TextInput
                        accessibilityLabel="Title"
                        style={inputStyle}
                        value={title}
                        onChangeText={setTitle}
                        placeholder="Title of the piece"
                        placeholderTextColor={colours.quiet}
                    />
                    <Button kind="main" label={isAdding ? 'Adding photos…' : 'Read the music'} disabled={isAdding} onPress={() => void read()} />
                </>
            )}
        </ScrollView>
    );
}

function StayAwake() {
    useKeepAwake();
    return null;
}

interface PageProps {
    number: number;
    photo: Photo;
    onTurn(): void;
    onRemove(): void;
}

function Page({ number, photo, onTurn, onRemove }: PageProps) {
    return (
        <View style={styles.page}>
            <View style={styles.frame}>
                <Image source={{ uri: photo.uri }} resizeMode="contain" style={[styles.photo, { transform: [{ rotate: `${photo.turns * 90}deg` }] }]} />
            </View>
            <View style={styles.actions}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Turn page ${number}`} onPress={onTurn} style={styles.action}>
                    <Text style={styles.actionText}>Turn</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove page ${number}`} onPress={onRemove} style={styles.action}>
                    <Text style={styles.actionText}>Remove</Text>
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    form: { paddingTop: 16, gap: 14 },
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet },
    title: { fontSize: 20, fontWeight: '600', color: colours.text },
    pages: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    page: { width: 156, borderRadius: 10, borderWidth: 1, borderColor: colours.line, backgroundColor: '#fff', overflow: 'hidden' },
    frame: { height: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.panel },
    // Square, so that a turned photo still fits.
    photo: { width: 154, height: 154 },
    actions: { flexDirection: 'row' },
    action: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
    actionText: { fontSize: 15, color: colours.accent },
    reading: { flex: 1, justifyContent: 'center', gap: 20 },
    track: { height: 8, borderRadius: 4, backgroundColor: colours.line, overflow: 'hidden' },
    bar: { height: 8, backgroundColor: colours.accent }
});
