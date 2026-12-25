import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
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

/** The heights of the rows, which grow with the size of the text that the user has set on the phone. */
function useRows() {
    const scale = Math.max(1, useWindowDimensions().fontScale);
    return { title: 44 * scale, choice: 54 * scale };
}

export function useMenuHeight({ title, choices }: Pick<Props, 'title' | 'choices'>): number {
    const rows = useRows();
    return (title === undefined ? 0 : rows.title) + choices.length * rows.choice;
}

/** A small menu above the rest of the screen, which gets darker. */
export function MenuCard({ title, choices, style, onClose }: Props) {
    const styles = useStyles();
    const texts = useTexts();
    const rows = useRows();
    return (
        <>
            <Pressable accessibilityLabel="Close the menu" style={styles.behind} onPress={onClose} />
            <View accessibilityRole="menu" style={[styles.menu, style]}>
                {title !== undefined && (
                    <View style={[styles.title, { height: rows.title }]}>
                        <Text style={texts.quiet} numberOfLines={1}>{title}</Text>
                    </View>
                )}
                {/* With large text on a small screen, there may not be room for all. */}
                <ScrollView style={styles.rows} bounces={false}>
                    {choices.map(({ label, isDanger, onPress }, i) => (
                        <Pressable
                            key={label}
                            accessibilityRole="menuitem"
                            style={({ pressed }) => [styles.choice, { height: rows.choice }, (i > 0 || title !== undefined) && styles.next, pressed && styles.pressed]}
                            onPress={() => {
                                onClose();
                                onPress();
                            }}
                        >
                            <Text style={[styles.label, isDanger && styles.danger]}>{label}</Text>
                        </Pressable>
                    ))}
                </ScrollView>
            </View>
        </>
    );
}

const useStyles = makeStyles(colours => ({
    behind: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28, 28, 30, 0.25)' },
    menu: { position: 'absolute', minWidth: 240, maxWidth: '85%', maxHeight: '85%', borderRadius: 14, backgroundColor: colours.card, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)' },
    rows: { flexGrow: 0 },
    title: { paddingHorizontal: 20, justifyContent: 'center' },
    choice: { paddingHorizontal: 20, justifyContent: 'center' },
    next: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { backgroundColor: colours.panel },
    label: { fontSize: 17, color: colours.text },
    danger: { color: colours.danger }
}));
