import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colours, quietStyle } from './theme';

interface Props {
    label: string;
    /** A button starts something, the others can be chosen. */
    role: 'checkbox' | 'radio' | 'button';
    isChosen?: boolean;
    disabled?: boolean;
    onPress(): void;
}

export function Chip({ label, role, isChosen = false, disabled, onPress }: Props) {
    return (
        <Pressable
            accessibilityRole={role}
            accessibilityState={role === 'button' ? undefined : { checked: isChosen }}
            disabled={disabled}
            style={[styles.chip, role === 'button' && styles.start, isChosen && styles.chosen]}
            onPress={onPress}
        >
            <Text style={[styles.text, isChosen && styles.chosenText]}>{label}</Text>
        </Pressable>
    );
}

/** A row of chips with a name above. */
export function ChipField({ label, isChoice = false, children }: { label: string; isChoice?: boolean; children: ReactNode }) {
    return (
        <View style={styles.field}>
            <Text style={quietStyle}>{label}</Text>
            <View accessibilityRole={isChoice ? 'radiogroup' : undefined} style={styles.chips}>
                {children}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    field: { gap: 6 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 21, borderWidth: 1, borderColor: colours.line, backgroundColor: '#fff' },
    start: { borderStyle: 'dashed', backgroundColor: 'transparent' },
    chosen: { borderColor: colours.accent, backgroundColor: colours.accent },
    text: { fontSize: 15, color: colours.text },
    chosenText: { color: '#fff', fontWeight: '600' }
});
