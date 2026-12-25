import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack, sharePiece } from '../../actions';
import { Button } from '../../Button';
import { addCollection, useCollections } from '../../collections';
import { ask, attempt, messageOf, tell } from '../../dialogs';
import { changePiece, type Piece, removePiece, restoreOriginal, usePiece } from '../../library';
import { NameDialog } from '../../NameDialog';
import { readAgain, stopReading } from '../../reader';
import { ReadingStatus } from '../../ReadingStatus';
import { colours, inputStyle } from '../../theme';

export default function DetailsScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePiece(id);
    return piece ? <Form key={id} piece={piece} /> : null;
}

function Form({ piece }: { piece: Piece }) {
    const insets = useSafeAreaInsets();
    const title = useField(piece.title);
    const composer = useField(piece.composer);
    const [collections, setCollections] = useState(piece.collections);
    const [isNaming, setNaming] = useState(false);
    const known = useCollections();

    const saveAnd = (next: () => void) => {
        const details = {
            ...(title.typed?.trim() && { title: title.typed.trim(), untitled: undefined }),
            ...(composer.typed !== null && { composer: composer.typed.trim() }),
            collections
        };
        if (attempt('Could not save the details', () => changePiece(piece.id, details))) next();
    };
    const create = (wanted: string) => {
        setNaming(false);
        attempt('Could not add the collection', () => {
            const name = addCollection(wanted);
            setCollections(all => (all.includes(name) ? all : [...all, name]));
        });
    };
    const restore = async () => {
        if (!(await ask('Undo all corrections?', 'The score goes back to how it was first read or imported.', 'Undo all', true))) return;
        try {
            await restoreOriginal(piece.id);
        } catch (error) {
            await tell('Could not undo the corrections', messageOf(error));
        }
    };
    const remove = async () => {
        if (await ask('Delete this piece?', `“${piece.title}” will be removed from this phone.`, 'Delete', true)) {
            removePiece(piece.id);
            stopReading(piece.id);
            goBack();
        }
    };

    return (
        <ScrollView
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={[
                styles.form,
                { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right, paddingBottom: 24 + insets.bottom }
            ]}
        >
            {piece.unread && (
                <View style={styles.field}>
                    <ReadingStatus piece={piece} />
                    <Text style={styles.label}>
                        {piece.unread.problem ?? 'This takes about half a minute per page. The title and composer are filled in if they are on the page. Meanwhile you can change the details, play something else or leave the app.'}
                    </Text>
                </View>
            )}
            <Field label="Title" {...title.input} />
            <Field label="Composer" {...composer.input} />
            <View style={styles.field}>
                <Text style={styles.label}>Collections</Text>
                <View style={styles.chips}>
                    {known.map(({ name }) => {
                        const isIn = collections.includes(name);
                        return (
                            <Pressable
                                key={name}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: isIn }}
                                style={[styles.chip, isIn && styles.chosen]}
                                onPress={() => setCollections(all => (isIn ? all.filter(n => n !== name) : [...all, name]))}
                            >
                                <Text style={[styles.chipText, isIn && styles.chosenText]}>{name}</Text>
                            </Pressable>
                        );
                    })}
                    <Pressable accessibilityRole="button" style={[styles.chip, styles.newChip]} onPress={() => setNaming(true)}>
                        <Text style={styles.chipText}>+ New collection</Text>
                    </Pressable>
                </View>
            </View>
            <Button kind="main" label="Save" onPress={() => saveAnd(goBack)} />
            <View style={styles.gap} />
            {piece.unread?.problem && (
                <>
                    <Button label="Check the photos" onPress={() => saveAnd(() => router.push({ pathname: '/scan', params: { id: piece.id } }))} />
                    <Button label="Try again" onPress={() => void readAgain(piece.id)} />
                </>
            )}
            {!piece.unread && <Button label="Correct the notes" onPress={() => router.push({ pathname: '/correct/[id]', params: { id: piece.id } })} />}
            {piece.corrected && <Button label="Undo all corrections" onPress={() => void restore()} />}
            {!piece.unread && <Button label="Share as MusicXML" onPress={() => void sharePiece(piece)} />}
            <Button kind="danger" label="Delete" onPress={() => void remove()} />
            {piece.scan?.seconds !== undefined && (
                <Text style={styles.label}>
                    Read from {piece.scan.photos} {piece.scan.photos === 1 ? 'photo' : 'photos'} in {Math.round(piece.scan.seconds)} seconds, using up
                    to {piece.scan.peakMemoryMb} MB of memory.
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
    return (
        <View style={styles.field}>
            <Text style={styles.label}>{label}</Text>
            <TextInput accessibilityLabel={label} style={inputStyle} {...input} />
        </View>
    );
}

const styles = StyleSheet.create({
    form: { paddingTop: 16, gap: 14 },
    field: { gap: 6 },
    label: { fontSize: 14, color: colours.quiet },
    gap: { height: 12 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 21, borderWidth: 1, borderColor: colours.line, backgroundColor: '#fff' },
    chosen: { borderColor: colours.accent, backgroundColor: colours.accent },
    chipText: { fontSize: 15, color: colours.text },
    chosenText: { color: '#fff', fontWeight: '600' },
    newChip: { borderStyle: 'dashed', backgroundColor: 'transparent' }
});
