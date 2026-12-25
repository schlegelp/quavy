import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { type FlatList, Text, View } from 'react-native';
import { importFiles } from '../../actions';
import { AddMenu } from '../../AddMenu';
import { Button } from '../../Button';
import { messageOf, tell } from '../../dialogs';
import { addExamples } from '../../examples';
import { type Piece, recentlyPlayed, search, usePieces } from '../../library';
import { PieceList } from '../../PieceList';
import { RecentlyPlayed } from '../../RecentlyPlayed';
import { SearchField } from '../../SearchField';
import { makeStyles, useTexts } from '../../theme';
import { engine } from '../../../modules/clefcatch-engine';

const canScan = engine !== null;

const startImport = () => importFiles().catch(error => tell('Could not import', messageOf(error)));

export default function Library() {
    const styles = useStyles();
    const texts = useTexts();
    const pieces = usePieces();
    const [query, setQuery] = useState('');
    const list = useRef<FlatList<Piece>>(null);

    if (!pieces) return null;
    if (!pieces.length) {
        return (
            <View style={styles.empty}>
                <Text style={texts.name}>Your library is empty</Text>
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
        <View style={styles.screen}>
            <SearchField value={query} onChange={setQuery} placeholder="Search title, composer or collection" />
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

const useStyles = makeStyles(colours => ({
    screen: { flex: 1 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 32 },
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center', maxWidth: 420 },
    heading: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, fontSize: 14, fontWeight: '600', color: colours.quiet }
}));
