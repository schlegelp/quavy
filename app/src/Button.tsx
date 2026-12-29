import { Pressable, Text } from 'react-native';
import { makeStyles } from './theme';

interface Props {
    label: string;
    /** What a screen reader says, if the label is too short to be clear. */
    spoken?: string;
    onPress(): void;
    disabled?: boolean;
    kind?: 'main' | 'plain' | 'danger';
}

export function Button({ label, spoken, onPress, disabled, kind = 'plain' }: Props) {
    const styles = useStyles();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={spoken}
            onPress={onPress}
            disabled={disabled}
            style={({ pressed }) => [styles.button, kind === 'main' && styles.main, (pressed || disabled) && styles.pressed]}
        >
            <Text style={[styles.label, kind === 'main' && styles.mainLabel, kind === 'danger' && styles.danger]}>{label}</Text>
        </Pressable>
    );
}

const useStyles = makeStyles(colours => ({
    button: {
        minHeight: 48,
        paddingHorizontal: 20,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colours.line,
        backgroundColor: colours.card,
        alignItems: 'center',
        justifyContent: 'center'
    },
    main: { backgroundColor: colours.fill, borderColor: colours.fill },
    pressed: { opacity: 0.6 },
    label: { fontSize: 16, color: colours.text },
    mainLabel: { color: colours.onFill, fontWeight: '600' },
    danger: { color: colours.danger }
}));
