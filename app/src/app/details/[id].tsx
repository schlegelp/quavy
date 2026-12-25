import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack, sharePiece } from '../../actions';
import { Button } from '../../Button';
import { ask, messageOf, tell } from '../../dialogs';
import { changePiece, type Piece, removePiece, restoreOriginal, usePiece } from '../../library';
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
    const [title, setTitle] = useState(piece.title);
    const [composer, setComposer] = useState(piece.composer);
    const [tags, setTags] = useState(piece.tags.join(', '));

    const saveAnd = (next: () => void) => {
        try {
            changePiece(piece.id, {
                title: title.trim() || piece.title,
                composer: composer.trim(),
                tags: [...new Set(tags.split(',').map(tag => tag.trim().replace(/^#/, '')).filter(Boolean))]
            });
        } catch (error) {
            void tell('Could not save the details', messageOf(error));
            return;
        }
        next();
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
                        {piece.unread.problem ?? 'This takes about half a minute per page. Meanwhile you can fill in the details, play something else or leave the app.'}
                    </Text>
                </View>
            )}
            <Field label="Title" value={title} onChange={setTitle} />
            <Field label="Composer" value={composer} onChange={setComposer} />
            <Field label="Tags, separated by commas" value={tags} onChange={setTags} />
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
        </ScrollView>
    );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
    return (
        <View style={styles.field}>
            <Text style={styles.label}>{label}</Text>
            <TextInput accessibilityLabel={label} style={inputStyle} value={value} onChangeText={onChange} />
        </View>
    );
}

const styles = StyleSheet.create({
    form: { paddingTop: 16, gap: 14 },
    field: { gap: 6 },
    label: { fontSize: 14, color: colours.quiet },
    gap: { height: 12 }
});
