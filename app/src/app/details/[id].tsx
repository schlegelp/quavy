import { hasStrings } from '@quavy/score-view/messages';
import { hasStrumming } from '@quavy/score-view/musicxml';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { goBack } from '../../actions';
import { Button } from '../../Button';
import { Chip, ChipField } from '../../Chip';
import { addCollection, useCollections } from '../../collections';
import { ask, attempt, messageOf, tell } from '../../dialogs';
import { InstrumentField } from '../../InstrumentField';
import { changePiece, type Details, hasEmptyPages, isUnclear, keep, type Piece, readScore, restoreOriginal, usePiece } from '../../library';
import { NameDialog } from '../../NameDialog';
import { PhotoPreview } from '../../PhotoPreview';
import { checkInstrument, readAgain, useIsBeingRead } from '../../reader';
import { pagesText, ReadingStatus } from '../../ReadingStatus';
import { usePagePadding, useTexts } from '../../theme';

export default function DetailsScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePiece(id);
    return piece ? <Form key={id} piece={piece} /> : null;
}

function Form({ piece }: { piece: Piece }) {
    const texts = useTexts();
    const padding = usePagePadding();
    const title = useField(piece.title);
    const composer = useField(piece.composer);
    const [instrument, setInstrument] = useState(piece.instrument);
    const [collections, setCollections] = useState(piece.collections);
    const [isNaming, setNaming] = useState(false);
    const known = useCollections();

    const save = (more?: Partial<Details>) => {
        const details = {
            ...(title.typed?.trim() && { title: title.typed.trim() }),
            ...(composer.typed !== null && { composer: composer.typed.trim() }),
            instrument,
            collections,
            ...more
        };
        const isSaved = attempt('Could not save the details', () => changePiece(piece.id, details));
        if (isSaved) checkInstrument(piece.id);
        return isSaved;
    };
    const saveAnd = (next: () => void) => {
        if (save()) next();
    };
    /** Another kind of instrument needs another reading, because printed tablature is left out only for some. */
    const isOtherKind = hasStrings(instrument) !== hasStrings(piece.instrument);
    const isReadDifferently = !!piece.scan && !piece.unread && !piece.corrected && isOtherKind;
    /** The problem may have been the instrument, as for a page with only words and chords. */
    const isTriedAgain = !!piece.unread?.problem && isOtherKind;
    const isBeingRead = useIsBeingRead(piece.id);
    const startsAgain = !!piece.unread && isBeingRead && isOtherKind;
    /** What saving does without asking. For a piece that has been read, there is a question instead. */
    const warning = isTriedAgain
        ? 'When you save, Quavy tries to read the photos again for this instrument.'
        : startsAgain
          ? 'When you save, reading starts again from the first page, because this instrument is read differently.'
          : null;
    const checkPhotos = () => {
        // The score is still the one for the old instrument if the user comes back without reading.
        if (save(isReadDifferently ? { instrument: piece.instrument } : {})) router.push({ pathname: '/scan', params: { id: piece.id, instrument } });
    };
    /** After saving. A change of the instrument can make it worth reading the photos again before that. */
    const leave = async (next: () => void) => {
        if (isTriedAgain) void readAgain(piece.id);
        const text = 'Quavy leaves out printed tablature when it reads music for guitar or ukulele. It is worth reading the photos again if they show tablature.';
        if (isReadDifferently && (await ask('Read the photos again?', text, 'Read again'))) {
            void readAgain(piece.id);
            goBack();
        } else next();
    };
    const playAnyway = () => {
        const play = () => router.replace({ pathname: '/piece/[id]', params: { id: piece.id } });
        if (save({ scan: { ...piece.scan!, unclear: undefined } })) void leave(play);
        // The phone may be full, which is no reason not to play.
        else play();
    };
    const create = (wanted: string) => {
        setNaming(false);
        attempt('Could not add the collection', () => {
            const name = addCollection(wanted);
            setCollections(all => (all.includes(name) ? all : [...all, name]));
        });
    };
    const correct = async () => {
        try {
            // The next change of a chord writes all strums again, so corrections there would be lost.
            if (hasStrumming(await readScore(piece.id))) await tell('This piece has chords to strum', `To change them, ${hasStrings(piece.instrument) ? '' : 'choose guitar or ukulele here, then '}open the piece and tap “Chords”.`);
            else {
                keep(piece.id);
                router.push({ pathname: '/correct/[id]', params: { id: piece.id } });
            }
        } catch (error) {
            await tell('Could not open the score', messageOf(error));
        }
    };
    const restore = async () => {
        if (!(await ask('Undo all corrections?', 'The score goes back to how it was first read or imported.', 'Undo all', { isDanger: true }))) return;
        try {
            await restoreOriginal(piece.id);
        } catch (error) {
            await tell('Could not undo the corrections', messageOf(error));
        }
    };

    return (
        <ScrollView
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={[styles.form, padding]}
        >
            {piece.unread && (
                <View style={styles.field}>
                    <ReadingStatus piece={piece} />
                    <Text style={texts.quiet}>
                        {piece.unread.problem ?? `This takes about half a minute per page. The title and composer are filled in if they are on the page. Meanwhile you can change the details${Platform.OS === 'ios' ? ' or play something else. If you leave the app for longer, reading waits until you are back.' : ', play something else or leave the app.'}`}
                    </Text>
                </View>
            )}
            {(isUnclear(piece) || hasEmptyPages(piece)) && (
                <View style={styles.field}>
                    <ReadingStatus piece={piece} />
                    <Text style={texts.quiet}>
                        {isUnclear(piece)
                            ? `Many notes from ${pagesText(piece.scan!.unclear!)} may be wrong or missing. An upright, sharp photo, taken from straight above and in good light, can save you a lot of correcting.`
                            : 'This is fine for a cover or a page of text. If there is music on it, an upright, sharp photo in good light may help.'}
                    </Text>
                    <Button label="Check the photos" onPress={checkPhotos} />
                    <Button label="Play it anyway" onPress={playAnyway} />
                </View>
            )}
            <PhotoPreview piece={piece} onPress={() => router.push({ pathname: '/photos/[id]', params: { id: piece.id } })} />
            <Field label="Title" {...title.input} />
            <Field label="Composer" {...composer.input} />
            <View style={styles.field}>
                <InstrumentField value={instrument} onChange={setInstrument} />
                {warning && (
                    <Text accessibilityLiveRegion="polite" style={texts.quiet}>
                        {warning}
                    </Text>
                )}
            </View>
            <ChipField label="Collections">
                {known.map(({ name }) => {
                    const isIn = collections.includes(name);
                    return <Chip key={name} role="checkbox" label={name} isChosen={isIn} onPress={() => setCollections(all => (isIn ? all.filter(n => n !== name) : [...all, name]))} />;
                })}
                <Chip role="button" label="+ New collection" onPress={() => setNaming(true)} />
            </ChipField>
            <Button kind="main" label="Save" onPress={() => saveAnd(() => void leave(goBack))} />
            <View style={styles.gap} />
            {piece.unread?.problem && (
                <>
                    <Button label="Check the photos" onPress={checkPhotos} />
                    <Button label="Try again" onPress={() => saveAnd(() => void readAgain(piece.id))} />
                </>
            )}
            {!piece.unread && <Button label="Correct notes, chords and lyrics" onPress={() => void correct()} />}
            {piece.corrected && <Button label="Undo all corrections" onPress={() => void restore()} />}
            {piece.scan?.seconds !== undefined && (
                <Text style={texts.quiet}>
                    Read from {piece.scan.photos} {piece.scan.photos === 1 ? 'page' : 'pages'}.
                </Text>
            )}
            {isNaming && <NameDialog title="New collection" action="Create" onDone={create} onCancel={() => setNaming(false)} />}
        </ScrollView>
    );
}

/** Reading a scan can fill in a field while the form is open, but not once the user is in it or has typed something. */
function useField(saved: string) {
    const [typed, setTyped] = useState<string | null>(null);
    const [held, setHeld] = useState<string | null>(null);
    return {
        /** Null if the user has not changed it. */
        typed,
        input: { value: typed ?? held ?? saved, onChangeText: setTyped, onFocus: () => setHeld(saved), onBlur: () => setHeld(null) }
    };
}

function Field({ label, ...input }: { label: string } & ReturnType<typeof useField>['input']) {
    const texts = useTexts();
    return (
        <View style={styles.field}>
            <Text style={texts.quiet}>{label}</Text>
            <TextInput accessibilityLabel={label} style={texts.input} {...input} />
        </View>
    );
}

const styles = StyleSheet.create({
    form: { paddingTop: 16, gap: 14 },
    field: { gap: 6 },
    gap: { height: 12 }
});
