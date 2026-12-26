import type { Instrument } from '@quavy/score-view/messages';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { type FlatList, Text, View } from 'react-native';
import { importFiles } from '../../actions';
import { AddMenu } from '../../AddMenu';
import { Button } from '../../Button';
import { messageOf, tell } from '../../dialogs';
import { addExamples } from '../../examples';
import { instrumentNames, instruments } from '../../InstrumentField';
import { FoldingBar, type FoldingHandle } from '../../FoldingBar';
import { InstrumentFilter } from '../../InstrumentFilter';
import { type Piece, recentlyPlayed, search, usePieces } from '../../library';
import { PieceList } from '../../PieceList';
import { RecentlyPlayed } from '../../RecentlyPlayed';
import { SearchField } from '../../SearchField';
import { makeStyles, useTexts } from '../../theme';
import { engine } from '../../../modules/quavy-engine';

const canScan = engine !== null;

const startImport = () => importFiles().catch(error => tell('Could not import', messageOf(error)));

export default function Library() {
    const styles = useStyles();
    const texts = useTexts();
    const pieces = usePieces();
    const [query, setQuery] = useState('');
    const [wanted, setWanted] = useState<Instrument | null>(null);
    const list = useRef<FlatList<Piece>>(null);
    const bar = useRef<FoldingHandle>(null);
    // About right, until it is measured.
    const [barHeight, setBarHeight] = useState(120);

    if (!pieces) return null;
    if (!pieces.length) {
        return (
            <View style={styles.empty}>
                <Text style={texts.name}>Your library is empty</Text>
                <Text style={styles.hint}>
                    {canScan && 'Scan printed music with the camera, or from a PDF. '}You can also import MusicXML files (.mxl or .musicxml), which
                    MuseScore and most other notation programs can export.
                </Text>
                {canScan && <Button kind="main" label="Scan sheet music" onPress={() => router.push('/scan')} />}
                <Button kind={canScan ? 'plain' : 'main'} label="Import a file" onPress={startImport} />
                <Button label="Add example scores" onPress={() => addExamples().catch(error => tell('Could not add the examples', messageOf(error)))} />
            </View>
        );
    }
    const known = instruments.filter(i => pieces.some(p => p.instrument === i));
    // The last piece for an instrument may have been deleted.
    const instrument = wanted && known.includes(wanted) ? wanted : null;
    const shown = instrument ? pieces.filter(p => p.instrument === instrument) : pieces;
    const recent = query.trim() ? [] : recentlyPlayed(shown);
    const goToTop = () => list.current?.scrollToOffset({ offset: 0, animated: false });
    /** New pieces come first in the list, and should be in view afterwards. */
    const showAll = () => {
        setQuery('');
        setWanted(null);
        goToTop();
    };
    return (
        <View style={styles.screen}>
            <PieceList
                ref={list}
                top={barHeight}
                onScroll={event => bar.current?.onScroll(event)}
                pieces={search(shown, query)}
                empty={instrument ? `Nothing found for ${instrumentNames[instrument].toLowerCase()}.` : 'Nothing found.'}
                header={
                    recent.length ? (
                        <>
                            <Text style={styles.heading}>Recently played</Text>
                            <RecentlyPlayed pieces={recent} />
                            <Text style={styles.heading}>{instrument ? `All ${instrumentNames[instrument].toLowerCase()} pieces` : 'All pieces'}</Text>
                        </>
                    ) : undefined
                }
            />
            <FoldingBar ref={bar} height={barHeight} onHeight={setBarHeight}>
                <SearchField value={query} onChange={setQuery} placeholder="Search title, composer or collection" />
                {known.length > 1 && (
                    <InstrumentFilter
                        instruments={known}
                        value={instrument}
                        onChange={next => {
                            setWanted(next);
                            goToTop();
                        }}
                    />
                )}
            </FoldingBar>
            <AddMenu
                label="Add sheet music"
                choices={[
                    ...(canScan ? [{ label: 'Scan sheet music', onPress: () => (showAll(), router.push('/scan')) }] : []),
                    { label: 'Import a file', onPress: () => (showAll(), startImport()) }
                ]}
            />
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1, overflow: 'hidden' },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 32 },
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet, textAlign: 'center', maxWidth: 420 },
    heading: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, fontSize: 14, fontWeight: '600', color: colours.quiet }
}));
