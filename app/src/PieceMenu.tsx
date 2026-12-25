import { router } from 'expo-router';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deletePiece, sharePiece } from './actions';
import type { Piece } from './library';
import { makeStyles, useTexts } from './theme';

export interface OpenMenu {
    piece: Piece;
    /** Where the button is, from the top of the screen. */
    y: number;
}

const ROW = 52;
const TITLE = 44;
const MARGIN = 12;

/** What can be done with a piece, next to the button that was tapped. */
export function PieceMenu({ piece, y, onClose }: OpenMenu & { onClose(): void }) {
    const styles = useStyles();
    const texts = useTexts();
    const { height } = useWindowDimensions();
    const { top, bottom, right } = useSafeAreaInsets();
    const { id } = piece;
    // There is nothing to share or arrange before the music has been read.
    const choices = [
        { label: 'Edit', onPress: () => router.push({ pathname: '/details/[id]', params: { id } }) },
        ...(piece.unread ? [] : [{ label: 'Share', onPress: () => void sharePiece(piece) }]),
        ...(piece.unread || piece.instrument !== 'piano' ? [] : [{ label: 'Arrange for guitar', onPress: () => router.push({ pathname: '/guitar/[id]', params: { id } }) }]),
        { label: 'Delete', isDanger: true, onPress: () => void deletePiece(piece) }
    ];
    const lowest = height - bottom - MARGIN - TITLE - choices.length * ROW;
    return (
        <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={onClose}>
            <Pressable accessibilityLabel="Close the menu" style={styles.behind} onPress={onClose} />
            <View accessibilityRole="menu" style={[styles.menu, { top: Math.max(top + MARGIN, Math.min(y, lowest)), right: right + MARGIN }]}>
                <View style={styles.title}>
                    <Text style={texts.quiet} numberOfLines={1}>{piece.title}</Text>
                </View>
                {choices.map(({ label, isDanger, onPress }: { label: string; isDanger?: boolean; onPress(): void }) => (
                    <Pressable
                        key={label}
                        accessibilityRole="menuitem"
                        style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
                        onPress={() => {
                            onClose();
                            onPress();
                        }}
                    >
                        <Text style={[styles.label, isDanger && styles.danger]}>{label}</Text>
                    </Pressable>
                ))}
            </View>
        </Modal>
    );
}

const useStyles = makeStyles(colours => ({
    behind: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28, 28, 30, 0.25)' },
    menu: { position: 'absolute', width: 240, borderRadius: 14, backgroundColor: colours.card, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)' },
    title: { height: TITLE, paddingHorizontal: 20, justifyContent: 'center' },
    choice: { height: ROW, paddingHorizontal: 20, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { backgroundColor: colours.panel },
    label: { fontSize: 17, color: colours.text },
    danger: { color: colours.danger }
}));
