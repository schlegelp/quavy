import { hasStrings, type Instrument } from '@quavy/score-view/messages';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { BackHandler, Image, PermissionsAndroid, Platform, Pressable, ScrollView, type ScrollViewInstance, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { engine, type Photo } from '../../modules/quavy-engine';
import { Button } from '../Button';
import { replaceInOrders } from '../collections';
import { attempt, messageOf, tell } from '../dialogs';
import type { Names } from '../heading';
import { InstrumentField, instrumentNames, InstrumentQuestion } from '../InstrumentField';
import { addScan, lastInstrument, photosOf, removePiece, usePiece } from '../library';
import { PagesDialog } from '../PagesDialog';
import { FEW_PAGES } from '../pdf';
import { PhotoTips } from '../PhotoTips';
import { type PageState, readAhead, readWaiting, usePageStates } from '../reader';
import { photoTips } from '../reminders';
import { storage } from '../storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles, useColours, usePagePadding, useTexts } from '../theme';

/** With the id of a piece that could not be read, or not well, its photos can be changed and read again. "pdf" is the address of a PDF to begin with. */
export default function Scan() {
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const { id, pdf, instrument: wanted } = useLocalSearchParams<{ id?: string; pdf?: string; instrument?: Instrument }>();
    const old = usePiece(id ?? '');
    // What was read from the old photos may be wrong for the new ones.
    const typed: Partial<Names> = { title: old?.title, composer: old?.composer };
    for (const name of old?.automatic ?? []) delete typed[name];
    const padding = usePagePadding();
    const { bottom } = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const isWide = width > height;
    const [photos, setPhotos] = useState<Photo[]>(() => (old ? photosOf(old) : []));
    /** What was wrong with the old photos, by their addresses. */
    const [problems] = useState(() => {
        const { unclear = [], empty = [] } = old?.scan ?? {};
        return new Map([...unclear.map(page => [photos[page - 1].uri, 'unclear'] as const), ...empty.map(page => [photos[page - 1].uri, 'empty'] as const)]);
    });
    const [title, setTitle] = useState(typed.title ?? '');
    const [instrument, setInstrument] = useState(() => wanted ?? old?.instrument ?? lastInstrument());
    /** Checking photos takes a moment. Until all are there, reading would miss some. So does copying them into the library. */
    const [busy, setBusy] = useState<'adding' | 'saving' | null>(null);
    const isSaving = busy === 'saving';
    const strings = hasStrings(instrument);
    const stateOf = usePageStates();
    const [atFirst] = useState(photos);
    // Someone who only looks at the photos of an earlier scan doesn't need them read again.
    useEffect(() => {
        if (photos !== atFirst) readAhead(photos, strings);
    }, [photos, atFirst, strings]);
    useEffect(() => () => readAhead([], false), []);
    const list = useRef<ScrollViewInstance>(null);
    /** How many pages were there before the last change, to show new ones. */
    const shown = useRef(photos.length);
    const showNewPage = () => {
        if (photos.length > shown.current) list.current?.scrollToEnd();
        shown.current = photos.length;
    };
    /** While the user chooses pages of a long PDF: how many it has, and what to do with the answer. */
    const [choice, setChoice] = useState<{ count: number; done(pages: number[]): void } | null>(null);

    /** The tips open by themselves once, but not for someone who has chosen a PDF or looks at an earlier scan. */
    const [showsTips, setShowsTips] = useState(() => !id && !pdf && photoTips.areNew());
    const closeTips = () => {
        setShowsTips(false);
        photoTips.markSeen();
    };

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

    /** A message about adding pages would puzzle someone who is already elsewhere. */
    const tellHere = async (title: string, message: string) => {
        if (!hasLeft.current) await tell(title, message);
    };

    /** "load" gives the address of the picture. A page takes the place of "instead", or comes last. */
    const addPages = async <T,>(items: T[], load: (item: T) => Promise<string>, kind: 'photo' | 'page', instead?: Photo) => {
        const problems = new Set<string>();
        let failed = 0;
        for (const item of items) {
            if (hasLeft.current) return;
            try {
                const uri = await load(item);
                // When a phone lies flat over a page, photos usually have the top of the page on the right.
                const turns = (await engine!.isSideways(uri)) ? 3 : 0;
                // The user may have turned or removed the page meanwhile.
                setPhotos(all => (all.some(p => p.uri === instead?.uri) ? all.map(p => (p.uri === instead?.uri ? { uri, turns } : p)) : [...all, { uri, turns }]));
            } catch (error) {
                failed++;
                problems.add(messageOf(error));
            }
        }
        if (failed) await tellHere(failed === 1 ? `Could not add one ${kind}` : `Could not add ${failed} ${kind}s`, [...problems].join('\n'));
    };

    const choosePages = (count: number) => new Promise<number[]>(done => setChoice({ count, done }));

    const addPdf = async (picked: string) => {
        try {
            setBusy('adding');
            // They can still be opened just before the phone shows its files, and would be in the way of the question for the pages.
            setShowsTips(false);
            const { uri, pages: count } = await engine!.openPdf(picked);
            try {
                if (!count) throw new Error('This PDF has no pages.');
                if (hasLeft.current) return;
                const pages = count > FEW_PAGES ? await choosePages(count) : Array.from({ length: count }, (_, i) => i + 1);
                setChoice(null);
                await addPages(pages, page => engine!.drawPage(uri, page), 'page');
            } finally {
                storage.removeCopy(uri);
            }
        } catch (error) {
            storage.removePicked(picked);
            await tellHere('Could not open the PDF', messageOf(error));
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

    const add = async (from: 'camera' | 'photos', instead?: Photo) => {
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
            // Not before, because Android sometimes closes the screen behind the camera, and then there is never an answer.
            setBusy('adding');
            await addPages(picked.assets, asset => engine!.asJpeg(asset.uri), 'photo', instead);
        } catch (error) {
            await tellHere('Could not add the photo', messageOf(error));
        } finally {
            setBusy(null);
        }
    };

    const read = async () => {
        setBusy('saving');
        let id: string;
        try {
            const { collections = [], favourite, settings } = old ?? {};
            const piece = await addScan(photos, { title: title.trim() || undefined, composer: typed.composer, instrument, collections, favourite, settings, replaces: old && (old.unread ? old.replaces : old.id) });
            id = piece.id;
        } catch (error) {
            setBusy(null);
            await tell('Could not keep the photos', messageOf(error));
            return;
        }
        // A piece that can be played stays until the new photos have been read.
        if (old?.unread) {
            // Deleting comes first, because it makes room on a full phone.
            attempt('Could not delete the earlier scan', () => removePiece(old.id));
            attempt('Could not keep the place in the collections', () => replaceInOrders(old.id, id));
        }
        router.dismissTo('/');
        void readWaiting(id);
        // To show the progress outside the app. Reading goes on without it too, and Android asks only once or twice.
        if (Platform.OS === 'android') void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    };

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ headerBackVisible: !isSaving, gestureEnabled: !isSaving }} />
            <ScrollView
                ref={list}
                keyboardShouldPersistTaps="handled"
                automaticallyAdjustKeyboardInsets
                onContentSizeChange={showNewPage}
                contentContainerStyle={[styles.form, padding, photos.length > 0 && styles.aboveControls]}
            >
                {!photos.length && <InstrumentQuestion value={instrument} disabled={!!busy} onChange={setInstrument} />}
                <Text style={texts.hint}>
                    {photos.length
                        ? 'Turn pages that are not upright. All pages together become one piece, in this order.'
                        : 'Take a photo of each page from straight above, in good light. Press the page flat and fill the picture with it. If you have the music as a PDF, choose that instead.'}
                </Text>
                {photos.length > 0 ? (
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
                        <View style={styles.pages}>
                            {photos.map((photo, i) => (
                                <Page
                                    key={photo.uri}
                                    number={i + 1}
                                    photo={photo}
                                    state={stateOf(photo, strings) ?? problems.get(photo.uri)}
                                    disabled={!!busy}
                                    onRetake={() => void add('camera', photo)}
                                    onTurn={() => setPhotos(all => all.map(p => (p === photo ? { ...p, turns: (p.turns + 1) % 4 } : p)))}
                                    onRemove={() => setPhotos(all => all.filter(p => p !== photo))}
                                />
                            ))}
                        </View>
                    </>
                ) : (
                    <>
                        <Button kind="main" label={`Take a photo for ${instrumentNames[instrument].toLowerCase()}`} disabled={!!busy} onPress={() => void add('camera')} />
                        <Button label="Choose existing photos" disabled={!!busy} onPress={() => void add('photos')} />
                        <Button label="Choose a PDF" disabled={!!busy} onPress={() => void choosePdf()} />
                        {/* Not while a PDF is being opened, because the question for its pages may come next. */}
                        <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => setShowsTips(true)} style={styles.tips}>
                            <Text style={styles.actionText}>Tips for good photos</Text>
                        </Pressable>
                        {/* While the pages of a long PDF are being drawn, there may be nothing else to see. */}
                        {busy === 'adding' && <Text style={texts.hint}>Adding pages…</Text>}
                    </>
                )}
            </ScrollView>
            {photos.length > 0 && (
                // Always in reach, however many pages there are.
                <View style={[styles.controls, isWide && styles.inOneRow, padding, { paddingBottom: 12 + bottom }]}>
                    <View style={[styles.more, isWide && styles.grow]}>
                        <View style={styles.grow}>
                            <Button label="Next page" spoken="Photograph the next page" disabled={!!busy} onPress={() => void add('camera')} />
                        </View>
                        <Button label="Photos" spoken="Add existing photos" disabled={!!busy} onPress={() => void add('photos')} />
                        <Button label="PDF" spoken="Add pages of a PDF" disabled={!!busy} onPress={() => void choosePdf()} />
                    </View>
                    <View style={isWide && styles.grow}>
                        <Button kind="main" label={isSaving ? 'Saving…' : busy ? 'Adding pages…' : 'Read the music'} disabled={!!busy} onPress={() => void read()} />
                    </View>
                </View>
            )}
            {showsTips && <PhotoTips onClose={closeTips} />}
            {choice && <PagesDialog count={choice.count} onDone={choice.done} onCancel={() => choice.done([])} />}
        </View>
    );
}

const stateTexts: Record<PageState, string> = { reading: 'Reading…', fine: 'Read', unclear: 'Hard to read', empty: 'No notes found' };

interface PageProps {
    number: number;
    photo: Photo;
    state?: PageState;
    disabled: boolean;
    onRetake(): void;
    onTurn(): void;
    onRemove(): void;
}

function Page({ number, photo, state, disabled, onRetake, onTurn, onRemove }: PageProps) {
    const styles = useStyles();
    const texts = useTexts();
    return (
        <View style={styles.page}>
            <View style={styles.frame}>
                <Image source={{ uri: photo.uri }} resizeMethod="resize" resizeMode="contain" style={[styles.photo, { transform: [{ rotate: `${photo.turns * 90}deg` }] }]} />
            </View>
            {/* Also without a text, so that the buttons don't move when there is one. */}
            <Text style={[texts.quiet, styles.state, (state === 'unclear' || state === 'empty') && styles.problem]}>{state ? stateTexts[state] : ''}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Take page ${number} again`} disabled={disabled} onPress={onRetake} style={styles.retake}>
                <Text style={styles.actionText}>Take again</Text>
            </Pressable>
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
    screen: { flex: 1 },
    form: { paddingTop: 16, gap: 14 },
    aboveControls: { paddingBottom: 16 },
    controls: { paddingTop: 12, gap: 10, borderTopWidth: 1, borderColor: colours.line, backgroundColor: colours.panel },
    more: { flexDirection: 'row', gap: 10 },
    grow: { flex: 1 },
    /** When the phone lies on its side, there is little height. */
    inOneRow: { flexDirection: 'row' },
    pages: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    page: { width: 156, borderRadius: 10, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.card, overflow: 'hidden' },
    frame: { height: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.panel },
    // Square, so that a turned photo still fits.
    photo: { width: 154, height: 154 },
    state: { minHeight: 28, paddingTop: 8, textAlign: 'center' },
    problem: { color: colours.accent },
    tips: { minHeight: 46, paddingHorizontal: 20, alignSelf: 'center', justifyContent: 'center' },
    retake: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
    actions: { flexDirection: 'row' },
    action: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
    actionText: { fontSize: 15, color: colours.accent }
}));
