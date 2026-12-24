import { Pressable, StyleSheet, Text } from 'react-native';
import { colours } from './theme';

interface Props {
    label: string;
    onPress(): void;
    disabled?: boolean;
    kind?: 'main' | 'plain' | 'danger';
}

export function Button({ label, onPress, disabled, kind = 'plain' }: Props) {
    return (
        <Pressable
            accessibilityRole="button"
            onPress={onPress}
            disabled={disabled}
            style={({ pressed }) => [styles.button, kind === 'main' && styles.main, (pressed || disabled) && styles.pressed]}
        >
            <Text style={[styles.label, kind === 'main' && styles.mainLabel, kind === 'danger' && styles.danger]}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    button: {
        minHeight: 48,
        paddingHorizontal: 20,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colours.line,
        backgroundColor: '#fff',
        alignItems: 'center',
        justifyContent: 'center'
    },
    main: { backgroundColor: colours.accent, borderColor: colours.accent },
    pressed: { opacity: 0.6 },
    label: { fontSize: 16, color: colours.text },
    mainLabel: { color: '#fff', fontWeight: '600' },
    danger: { color: '#b91c1c' }
});
