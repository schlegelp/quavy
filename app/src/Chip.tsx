import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from './Icon';
import { makeStyles, useColours, useTexts } from './theme';

interface Props {
    label: string;
    icon?: ComponentProps<typeof Icon>['name'];
    /** A button starts something, the others can be chosen. */
    role: 'checkbox' | 'radio' | 'button';
    isChosen?: boolean;
    /** With the icon above the label. Several share the width of the screen. */
    isLarge?: boolean;
    disabled?: boolean;
    onPress(): void;
}

export function Chip({ label, icon, role, isChosen = false, isLarge, disabled, onPress }: Props) {
    const styles = useStyles();
    const colours = useColours();
    return (
        <Pressable
            accessibilityRole={role}
            accessibilityState={role === 'button' ? undefined : { checked: isChosen }}
            disabled={disabled}
            style={[styles.chip, isLarge && styles.large, role === 'button' && styles.start, isChosen && styles.chosen]}
            onPress={onPress}
        >
            {icon && <Icon name={icon} colour={isChosen ? colours.onTint : colours.quiet} size={isLarge ? 40 : 20} />}
            <Text style={[styles.text, isChosen && styles.chosenText]}>{label}</Text>
        </Pressable>
    );
}

/** A row of chips with a name above. */
export function ChipField({ label, isChoice = false, children }: { label: string; isChoice?: boolean; children: ReactNode }) {
    const styles = useStyles();
    const texts = useTexts();
    return (
        <View style={styles.field}>
            <Text style={texts.quiet}>{label}</Text>
            <View accessibilityRole={isChoice ? 'radiogroup' : undefined} accessibilityLabel={isChoice ? label : undefined} style={styles.chips}>
                {children}
            </View>
        </View>
    );
}

interface ChoiceProps<T> {
    label: string;
    options: readonly (readonly [T, string])[];
    chosen: T;
    onChoose(value: T): void;
}

/** One of several, by name. */
export function ChoiceField<T extends string | number | boolean | null>({ label, options, chosen, onChoose }: ChoiceProps<T>) {
    return (
        <ChipField label={label} isChoice>
            {options.map(([value, name]) => (
                <Chip key={String(value)} role="radio" label={name} isChosen={value === chosen} onPress={() => onChoose(value)} />
            ))}
        </ChipField>
    );
}

const useStyles = makeStyles(colours => ({
    field: { gap: 6 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 21, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.card },
    large: { flex: 1, minHeight: 98, flexDirection: 'column', paddingVertical: 8, paddingHorizontal: 8, borderRadius: 14 },
    start: { borderStyle: 'dashed', backgroundColor: 'transparent' },
    chosen: { borderColor: colours.accent, backgroundColor: colours.tint },
    text: { fontSize: 15, color: colours.text },
    chosenText: { color: colours.onTint, fontWeight: '600' }
}));
