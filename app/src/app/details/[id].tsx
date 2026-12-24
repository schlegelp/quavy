import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sharePiece } from '../../actions';
import { Button } from '../../Button';
import { ask, tell } from '../../dialogs';
import { changePiece, type Piece, removePiece, restoreOriginal, usePieces } from '../../library';
import { colours } from '../../theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function DetailsScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePieces()?.find(p => p.id === id);
    return piece ? <Form key={id} piece={piece} /> : null;
}

function Form({ piece }: { piece: Piece }) {
    const insets = useSafeAreaInsets();
    const [title, setTitle] = useState(piece.title);
    const [composer, setComposer] = useState(piece.composer);
    const [tags, setTags] = useState(piece.tags.join(', '));

    const save = () => {
        changePiece(piece.id, {
            title: title.trim() || piece.title,
            composer: composer.trim(),
            tags: [...new Set(tags.split(',').map(tag => tag.trim().replace(/^#/, '')).filter(Boolean))]
        });
        goBack();
    };
    const restore = async () => {
        if (!(await ask('Undo all corrections?', 'The score goes back to how it was first read or imported.', 'Undo all', true))) return;
        try {
            await restoreOriginal(piece.id);
        } catch (error) {
            await tell('Could not undo the corrections', String(error instanceof Error ? error.message : error));
        }
    };
    const remove = async () => {
        if (await ask('Delete this piece?', `“${piece.title}” will be removed from this phone.`, 'Delete', true)) {
            removePiece(piece.id);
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
            <Field label="Title" value={title} onChange={setTitle} />
            <Field label="Composer" value={composer} onChange={setComposer} />
            <Field label="Tags, separated by commas" value={tags} onChange={setTags} />
            <Button kind="main" label="Save" onPress={save} />
            <View style={styles.gap} />
            <Button label="Correct the notes" onPress={() => router.push({ pathname: '/correct/[id]', params: { id: piece.id } })} />
            {piece.corrected && <Button label="Undo all corrections" onPress={() => void restore()} />}
            <Button label="Share as MusicXML" onPress={() => void sharePiece(piece)} />
            <Button kind="danger" label="Delete" onPress={() => void remove()} />
            {piece.scan && (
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
            <TextInput accessibilityLabel={label} style={styles.input} value={value} onChangeText={onChange} />
        </View>
    );
}

const styles = StyleSheet.create({
    form: { paddingTop: 16, gap: 14 },
    field: { gap: 6 },
    label: { fontSize: 14, color: colours.quiet },
    input: {
        minHeight: 48,
        paddingHorizontal: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colours.line,
        backgroundColor: '#fff',
        fontSize: 16,
        color: colours.text
    },
    gap: { height: 12 }
});
