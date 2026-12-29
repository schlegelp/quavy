import type { Instrument } from '@quavy/score-view/messages';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { importFiles, startScan } from '../../actions';
import { AddMenu } from '../../AddMenu';
import { Button } from '../../Button';
import { messageOf, tell } from '../../dialogs';
import { addExamples } from '../../examples';
import { instrumentNames, instruments } from '../../InstrumentField';
import { FoldingBar, type FoldingHandle } from '../../FoldingBar';
import { InstrumentFilter } from '../../InstrumentFilter';
import { recentlyPlayed, search, usePieces } from '../../library';
import { type ListHandle, PieceList } from '../../PieceList';
import { RecentlyPlayed } from '../../RecentlyPlayed';
import { SearchField } from '../../SearchField';
import { groupPieces, sortPieces, useSorting } from '../../sorting';
import { SortingChoice } from '../../SortingChoice';
import { makeStyles, useTexts } from '../../theme';
import { UpdateNote } from '../../UpdateNote';
import { engine } from '../../../modules/quavy-engine';

const canScan = engine !== null;

const scan = () => startScan().catch(error => tell('Could not start scanning', messageOf(error)));
const startImport = () => importFiles().catch(error => tell('Could not import', messageOf(error)));

export default function Library() {
    const styles = useStyles();
    const texts = useTexts();
    const pieces = usePieces();
    const sorting = useSorting();
    const [query, setQuery] = useState('');
    const [wanted, setWanted] = useState<Instrument | null>(null);
    const list = useRef<ListHandle>(null);
    const bar = useRef<FoldingHandle>(null);
    // About right, until it is measured.
    const [barHeight, setBarHeight] = useState(120);

    if (!pieces) return null;
    if (!pieces.length) {
        return (
            <View style={styles.empty}>
                <UpdateNote />
                <Text style={texts.name}>Your library is empty</Text>
                <Text style={[texts.hint, styles.hint]}>
                    {canScan && 'Scan printed music with the camera, or from a PDF. '}You can also import MusicXML files (.mxl or .musicxml), which
                    MuseScore and most other notation programs can export.
                </Text>
                {canScan && <Button kind="main" label="Scan sheet music" onPress={scan} />}
                <Button kind={canScan ? 'plain' : 'main'} label="Import a file" onPress={startImport} />
                <Button label="Add example scores" onPress={() => addExamples().catch(error => tell('Could not add the examples', messageOf(error)))} />
            </View>
        );
    }
    const known = instruments.filter(i => pieces.some(p => p.instrument === i));
    // The last piece for an instrument may have been deleted.
    const instrument = wanted && known.includes(wanted) ? wanted : null;
    const shown = instrument ? pieces.filter(p => p.instrument === instrument) : pieces;
    const isSearching = !!query.trim();
    const recent = recentlyPlayed(shown);
    const found = search(shown, query);
    const goToTop = () => list.current?.scrollToTop();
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
                // The few pieces that a search finds need no headings.
                {...(isSearching ? { pieces: sortPieces(found, sorting) } : { groups: groupPieces(found, sorting) })}
                empty={instrument ? `Nothing found for ${instrumentNames[instrument].toLowerCase()}.` : 'Nothing found.'}
                header={
                    isSearching ? undefined : (
                        <>
                            <UpdateNote />
                            {recent.length > 0 && (
                                <>
                                    <Text style={styles.heading}>Recently played</Text>
                                    {/* For another instrument, it starts from the beginning. */}
                                    <RecentlyPlayed key={instrument ?? 'all'} pieces={recent} />
                                </>
                            )}
                            <View style={styles.sorted}>
                                <Text style={styles.heading}>{instrument ? `All ${instrumentNames[instrument].toLowerCase()} pieces` : 'All pieces'}</Text>
                                <SortingChoice />
                            </View>
                        </>
                    )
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
                    ...(canScan ? [{ label: 'Scan sheet music', onPress: () => (showAll(), scan()) }] : []),
                    { label: 'Import a file', onPress: () => (showAll(), startImport()) }
                ]}
            />
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1, overflow: 'hidden' },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 32 },
    hint: { textAlign: 'center', maxWidth: 420 },
    sorted: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingRight: 16, paddingBottom: 2 },
    heading: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, fontSize: 14, fontWeight: '600', color: colours.quiet }
}));
