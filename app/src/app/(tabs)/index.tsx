import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { type FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { importFiles } from '../../actions';
import { AddMenu } from '../../AddMenu';
import { Button } from '../../Button';
import { messageOf, tell } from '../../dialogs';
import { addExamples } from '../../examples';
import { type Piece, recentlyPlayed, search, usePieces } from '../../library';
import { PieceList } from '../../PieceList';
import { RecentlyPlayed } from '../../RecentlyPlayed';
import { colours, inputStyle } from '../../theme';
import { engine } from '../../../modules/clefcatch-engine';

const canScan = engine !== null;

const startImport = () => importFiles().catch(error => tell('Could not import', messageOf(error)));

export default function Library() {
    const pieces = usePieces();
    const [query, setQuery] = useState('');
    const insets = useSafeAreaInsets();
    const list = useRef<FlatList<Piece>>(null);
    const sides = { paddingLeft: insets.left, paddingRight: insets.right };

    if (!pieces) return null;
    if (!pieces.length) {
        return (
            <View style={[styles.empty, { paddingLeft: 32 + insets.left, paddingRight: 32 + insets.right }]}>
                <Text style={styles.title}>Your library is empty</Text>
                <Text style={styles.hint}>
                    {canScan && 'Scan printed piano music with the camera. '}You can also import MusicXML files (.mxl or .musicxml), which
                    MuseScore and most other notation programs can export.
                </Text>
                {canScan && <Button kind="main" label="Scan sheet music" onPress={() => router.push('/scan')} />}
                <Button kind={canScan ? 'plain' : 'main'} label="Import a file" onPress={startImport} />
                <Button label="Add example scores" onPress={() => addExamples().catch(error => tell('Could not add the examples', messageOf(error)))} />
            </View>
        );
    }
    const recent = query.trim() ? [] : recentlyPlayed(pieces);
    const scan = () => {
        // The new piece comes first in the list, and should be in view afterwards.
        setQuery('');
        list.current?.scrollToOffset({ offset: 0, animated: false });
        router.push('/scan');
    };
    return (
        <View style={[styles.screen, sides]}>
            <TextInput
                style={[inputStyle, styles.search]}
                value={query}
                onChangeText={setQuery}
                placeholder="Search title, composer or collection"
                placeholderTextColor={colours.quiet}
                autoCorrect={false}
                clearButtonMode="while-editing"
            />
            <PieceList
                ref={list}
                pieces={search(pieces, query)}
                empty="Nothing found."
                header={
                    recent.length ? (
                        <>
                            <Text style={styles.heading}>Recently played</Text>
                            <RecentlyPlayed pieces={recent} />
                            <Text style={styles.heading}>All pieces</Text>
                        </>
                    ) : undefined
                }
            />
            <AddMenu
                label="Add sheet music"
                choices={[...(canScan ? [{ label: 'Scan sheet music', onPress: scan }] : []), { label: 'Import a file', onPress: startImport }]}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 32 },
    search: { margin: 12 },
    title: { fontSize: 17, fontWeight: '600', color: colours.text },
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center', maxWidth: 420 },
    heading: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, fontSize: 14, fontWeight: '600', color: colours.quiet }
});
