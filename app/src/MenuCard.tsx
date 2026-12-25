import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { makeStyles, useTexts } from './theme';

export interface Choice {
    label: string;
    isDanger?: boolean;
    onPress(): void;
}

interface Props {
    /** What the menu is about. */
    title?: string;
    choices: Choice[];
    /** Where it is. */
    style: ViewStyle;
    onClose(): void;
}

const ROW = 54;
const TITLE = 44;
export const menuHeight = ({ title, choices }: Pick<Props, 'title' | 'choices'>) => (title === undefined ? 0 : TITLE) + choices.length * ROW;

/** A small menu above the rest of the screen, which gets darker. */
export function MenuCard({ title, choices, style, onClose }: Props) {
    const styles = useStyles();
    const texts = useTexts();
    return (
        <>
            <Pressable accessibilityLabel="Close the menu" style={styles.behind} onPress={onClose} />
            <View accessibilityRole="menu" style={[styles.menu, style]}>
                {title !== undefined && (
                    <View style={styles.title}>
                        <Text style={texts.quiet} numberOfLines={1}>{title}</Text>
                    </View>
                )}
                {choices.map(({ label, isDanger, onPress }, i) => (
                    <Pressable
                        key={label}
                        accessibilityRole="menuitem"
                        style={({ pressed }) => [styles.choice, (i > 0 || title !== undefined) && styles.next, pressed && styles.pressed]}
                        onPress={() => {
                            onClose();
                            onPress();
                        }}
                    >
                        <Text style={[styles.label, isDanger && styles.danger]}>{label}</Text>
                    </Pressable>
                ))}
            </View>
        </>
    );
}

const useStyles = makeStyles(colours => ({
    behind: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28, 28, 30, 0.25)' },
    menu: { position: 'absolute', width: 240, borderRadius: 14, backgroundColor: colours.card, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)' },
    title: { height: TITLE, paddingHorizontal: 20, justifyContent: 'center' },
    choice: { height: ROW, paddingHorizontal: 20, justifyContent: 'center' },
    next: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { backgroundColor: colours.panel },
    label: { fontSize: 17, color: colours.text },
    danger: { color: colours.danger }
}));
