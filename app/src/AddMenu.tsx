import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { colours } from './theme';

interface Props {
    /** What the button is for, for screen readers. */
    label: string;
    /** With a single choice, the button does it at once. */
    choices: { label: string; onPress(): void }[];
}

/** Leave this much room below a list, so that the button never covers the last entry. */
export const ADD_BUTTON_SPACE = 92;

/** The round "+" button in the corner, with a small menu above it. */
export function AddMenu({ label, choices }: Props) {
    const [isOpen, setOpen] = useState(false);
    const close = () => setOpen(false);
    // The tabs stay reachable while the menu is open.
    const isFocused = useIsFocused();
    if (isOpen && !isFocused) close();

    useEffect(() => {
        if (!isOpen) return;
        const back = BackHandler.addEventListener('hardwareBackPress', () => {
            close();
            return true;
        });
        return () => back.remove();
    }, [isOpen]);

    const place = { right: 20, bottom: 20 };
    return (
        <>
            {isOpen && (
                <>
                    <Pressable accessibilityLabel="Close the menu" style={styles.behind} onPress={close} />
                    <View style={[styles.menu, { right: place.right, bottom: place.bottom + 72 }]}>
                        {choices.map((choice, i) => (
                            <Pressable
                                key={choice.label}
                                accessibilityRole="menuitem"
                                style={({ pressed }) => [styles.choice, i > 0 && styles.next, pressed && styles.pressed]}
                                onPress={() => {
                                    close();
                                    choice.onPress();
                                }}
                            >
                                <Text style={styles.label}>{choice.label}</Text>
                            </Pressable>
                        ))}
                    </View>
                </>
            )}
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ expanded: isOpen }}
                style={({ pressed }) => [styles.button, place, pressed && styles.buttonPressed]}
                onPress={() => (choices.length === 1 ? choices[0].onPress() : setOpen(!isOpen))}
            >
                <View style={[styles.plus, isOpen && styles.cross]}>
                    <View style={styles.across} />
                    <View style={styles.down} />
                </View>
            </Pressable>
        </>
    );
}

const styles = StyleSheet.create({
    behind: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28, 28, 30, 0.25)' },
    menu: { position: 'absolute', minWidth: 220, borderRadius: 14, backgroundColor: '#fff', overflow: 'hidden', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)' },
    choice: { minHeight: 56, paddingHorizontal: 20, justifyContent: 'center' },
    next: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colours.line },
    pressed: { backgroundColor: colours.panel },
    label: { fontSize: 17, color: colours.text },
    button: {
        position: 'absolute',
        width: 60,
        height: 60,
        borderRadius: 30,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colours.accent,
        boxShadow: '0 3px 10px rgba(0, 0, 0, 0.25)'
    },
    buttonPressed: { opacity: 0.8 },
    // Drawn, because the plus sign of a font is never quite in the middle.
    plus: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
    cross: { transform: [{ rotate: '45deg' }] },
    across: { position: 'absolute', width: 24, height: 3, borderRadius: 1.5, backgroundColor: '#fff' },
    down: { position: 'absolute', width: 3, height: 24, borderRadius: 1.5, backgroundColor: '#fff' }
});
