import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Overlay } from './Overlay';
import { makeStyles } from './theme';

interface Props {
    title: string;
    /** What a tap beside the dialog does, for screen readers. */
    closeLabel: string;
    style?: ViewStyle;
    onClose(): void;
    children: ReactNode;
}

/** A dialog in the middle of the screen, for what the dialogs of the phone can't show. */
export function Dialog({ title, closeLabel, style, onClose, children }: Props) {
    const styles = useStyles();
    return (
        <Overlay onRequestClose={onClose}>
            <KeyboardAvoidingView behavior="padding" style={styles.screen}>
                <Pressable accessibilityLabel={closeLabel} style={styles.behind} onPress={onClose} />
                <View style={[styles.dialog, style]}>
                    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
                    {children}
                </View>
            </KeyboardAvoidingView>
        </Overlay>
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    behind: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28, 28, 30, 0.4)' },
    dialog: { width: '100%', maxWidth: 420, gap: 16, padding: 20, borderRadius: 16, backgroundColor: colours.paper },
    title: { fontSize: 18, fontWeight: '600', color: colours.text }
}));
