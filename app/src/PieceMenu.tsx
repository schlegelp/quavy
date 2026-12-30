import type { Instrument, StringInstrument } from '@quavy/score-view/messages';
import { router } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { androidEngine } from '../modules/quavy-engine';
import { deletePiece, printPiece, sharePiece } from './actions';
import { instrumentNames } from './InstrumentField';
import type { Piece } from './library';
import { type Choice, MenuCard, useMenuHeight } from './MenuCard';
import { Overlay } from './Overlay';

export interface OpenMenu {
    piece: Piece;
    /** Where the button is, from the top of the screen. */
    y: number;
}

const MARGIN = 12;

/** What a piece for each instrument can be arranged for. */
const versionsFor: Record<Instrument, StringInstrument[]> = { piano: ['guitar', 'ukulele'], guitar: ['ukulele'], ukulele: [] };

/** What can be done with a piece, next to the button that was tapped. */
export function PieceMenu({ piece, y, onClose }: OpenMenu & { onClose(): void }) {
    const { height } = useWindowDimensions();
    const { top, bottom, right } = useSafeAreaInsets();
    const { id, title, instrument, unread } = piece;
    const choices: Choice[] = [{ label: 'Edit', onPress: () => router.push({ pathname: '/details/[id]', params: { id } }) }];
    // There is nothing to share or arrange before the music has been read.
    if (!unread) {
        choices.push({ label: 'Share', onPress: () => void sharePiece(piece) });
        // Only Android's print window is connected so far.
        if (androidEngine) choices.push({ label: 'Print or save as PDF', onPress: () => void printPiece(piece) });
        if (instrument === 'piano') choices.push({ label: 'Make it easier', onPress: () => router.push({ pathname: '/easier/[id]', params: { id } }) });
        for (const other of versionsFor[instrument]) {
            choices.push({ label: `Arrange for ${instrumentNames[other].toLowerCase()}`, onPress: () => router.push({ pathname: '/arrangement/[id]', params: { id, instrument: other } }) });
        }
    }
    choices.push({ label: 'Delete', isDanger: true, onPress: () => void deletePiece(piece) });
    const lowest = height - bottom - MARGIN - useMenuHeight({ title, choices });
    return (
        <Overlay statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
            <MenuCard title={title} choices={choices} style={{ top: Math.max(top + MARGIN, Math.min(y, lowest)), right: right + MARGIN }} onClose={onClose} />
        </Overlay>
    );
}
