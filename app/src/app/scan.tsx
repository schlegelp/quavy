import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { BackHandler, Image, PermissionsAndroid, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { engine, type Photo } from '../../modules/quavy-engine';
import { Button } from '../Button';
import { replaceInOrders } from '../collections';
import { attempt, messageOf, tell } from '../dialogs';
import type { Names } from '../heading';
import { InstrumentField } from '../InstrumentField';
import { addScan, lastInstrument, photosOf, removePiece, usePiece } from '../library';
import { FEW_PAGES, MOST_PAGES, pagesIn } from '../pdf';
import { readWaiting } from '../reader';
import { storage } from '../storage';
import { TextDialog } from '../TextDialog';
import { makeStyles, useColours, usePagePadding, useTexts } from '../theme';

/** With the id of a piece that could not be read, its photos can be changed and read again. "pdf" is the address of a PDF to begin with. */
export default function Scan() {
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const { id, pdf } = useLocalSearchParams<{ id?: string; pdf?: string }>();
    const old = usePiece(id ?? '');
    // What was read from the old photos may be wrong for the new ones.
    const typed: Partial<Names> = { title: old?.title, composer: old?.composer };
    for (const name of old?.automatic ?? []) delete typed[name];
    const padding = usePagePadding();
    const [photos, setPhotos] = useState<Photo[]>(() => (old ? photosOf(old) : []));
    const [title, setTitle] = useState(typed.title ?? '');
    const [instrument, setInstrument] = useState(() => old?.instrument ?? lastInstrument());
    /** Checking photos takes a moment. Until all are there, reading would miss some. So does copying them into the library. */
    const [busy, setBusy] = useState<'adding' | 'saving' | null>(null);
    const isSaving = busy === 'saving';
    /** While the user chooses pages of a long PDF: how many it has, and what to do with the answer. */
    const [choice, setChoice] = useState<{ count: number; done(pages: number[]): void } | null>(null);

    useEffect(() => {
        if (!isSaving) return;
        // Afterwards the home screen opens, which would surprise someone who is already elsewhere.
        const back = BackHandler.addEventListener('hardwareBackPress', () => true);
        return () => back.remove();
    }, [isSaving]);

    /** Drawing the pages of a PDF takes a while, and is of no use to someone who has left. */
    const hasLeft = useRef(false);
    useEffect(() => {
        hasLeft.current = false;
        return () => {
            hasLeft.current = true;
        };
    }, []);

    /** "load" gives the address of the picture. */
    const addPages = async <T,>(items: T[], load: (item: T) => Promise<string>, kind: 'photo' | 'page') => {
        const problems = new Set<string>();
        let failed = 0;
        for (const item of items) {
            if (hasLeft.current) return;
            try {
                const uri = await load(item);
                // When a phone lies flat over a page, photos usually have the top of the page on the right.
                const turns = (await engine!.isSideways(uri)) ? 3 : 0;
                setPhotos(all => [...all, { uri, turns }]);
            } catch (error) {
                failed++;
                problems.add(messageOf(error));
            }
        }
        if (failed) await tell(failed === 1 ? `Could not add one ${kind}` : `Could not add ${failed} ${kind}s`, [...problems].join('\n'));
    };

    const addPdf = async (picked: string) => {
        try {
            setBusy('adding');
            const { uri, pages: count } = await engine!.openPdf(picked);
            if (!hasLeft.current) {
                const pages =
                    count > FEW_PAGES ? await new Promise<number[]>(done => setChoice({ count, done })) : Array.from({ length: count }, (_, i) => i + 1);
                setChoice(null);
                await addPages(pages, page => engine!.drawPage(uri, page), 'page');
            }
            storage.removeCopy(uri);
        } catch (error) {
            storage.removePicked(picked);
            await tell('Could not open the PDF', messageOf(error));
        } finally {
            setBusy(null);
        }
    };
    const addFirst = useEffectEvent(() => pdf && void addPdf(pdf));
    useEffect(() => void addFirst(), []);

    const choosePdf = async () => {
        try {
            // Without a second copy, as in importFiles().
            const picked = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: false });
            if (!picked.canceled) await addPdf(picked.assets[0].uri);
        } catch (error) {
            await tell('Could not open the PDF', messageOf(error));
        }
    };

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
            await addPages(picked.assets, asset => engine!.asJpeg(asset.uri), 'photo');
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

    return (
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.form, padding]}>
            <Stack.Screen options={{ headerBackVisible: !isSaving, gestureEnabled: !isSaving }} />
            <Text style={texts.hint}>
                {photos.length
                    ? 'Turn pages that are not upright. All pages together become one piece, in this order.'
                    : 'Take a photo of each page from straight above, in good light. Press the page flat and fill the picture with it. If you have the music as a PDF, choose that instead.'}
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
            <Button label={photos.length ? 'Add pages of a PDF' : 'Choose a PDF'} disabled={!!busy} onPress={() => void choosePdf()} />
            {/* While the pages of a long PDF are being drawn, there may be nothing else to see. */}
            {busy === 'adding' && !photos.length && <Text style={texts.hint}>Adding pages…</Text>}
            {photos.length > 0 && (
                <>
                    <TextInput
                        accessibilityLabel="Title"
                        style={texts.input}
                        value={title}
                        editable={!isSaving}
                        onChangeText={setTitle}
                        placeholder="Title (empty: read it from the page)"
                        placeholderTextColor={colours.quiet}
                    />
                    <InstrumentField value={instrument} disabled={isSaving} onChange={setInstrument} />
                    <Button kind="main" label={isSaving ? 'Saving…' : busy ? 'Adding pages…' : 'Read the music'} disabled={!!busy} onPress={() => void read()} />
                </>
            )}
            {choice && (
                <TextDialog
                    title="Which pages?"
                    label="Pages"
                    hint={`This PDF has ${choice.count} pages. Choose those of one piece, at most ${MOST_PAGES}. The first page of the file is number 1.`}
                    placeholder="For example: 12-14"
                    // Only iPhones have this one. Number pads lack a hyphen or a comma.
                    keyboardType="numbers-and-punctuation"
                    action="Add"
                    isRight={text => !!pagesIn(text, choice.count)}
                    onDone={text => choice.done(pagesIn(text, choice.count)!)}
                    onCancel={() => choice.done([])}
                />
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
    const styles = useStyles();
    return (
        <View style={styles.page}>
            <View style={styles.frame}>
                <Image source={{ uri: photo.uri }} resizeMethod="resize" resizeMode="contain" style={[styles.photo, { transform: [{ rotate: `${photo.turns * 90}deg` }] }]} />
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

const useStyles = makeStyles(colours => ({
    form: { paddingTop: 16, gap: 14 },
    pages: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    page: { width: 156, borderRadius: 10, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.card, overflow: 'hidden' },
    frame: { height: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.panel },
    // Square, so that a turned photo still fits.
    photo: { width: 154, height: 154 },
    actions: { flexDirection: 'row' },
    action: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
    actionText: { fontSize: 15, color: colours.accent }
}));
