import { useState } from 'react';
import { type KeyboardTypeOptions, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { useColours, useTexts } from './theme';

export interface TextDialogProps {
    title: string;
    /** The text to start from. */
    start?: string;
    /** What the text is, for screen readers. */
    label: string;
    hint?: string;
    placeholder: string;
    keyboardType?: KeyboardTypeOptions;
    maxLength?: number;
    action: string;
    /** Whether the text can be used. */
    isRight?(text: string): boolean;
    onDone(text: string): void;
    onCancel(): void;
}

const isFilled = (text: string) => !!text.trim();

/** Asks for a short text. */
export function TextDialog({ title, start = '', label, hint, placeholder, keyboardType, maxLength, action, isRight = isFilled, onDone, onCancel }: TextDialogProps) {
    const colours = useColours();
    const texts = useTexts();
    const [text, setText] = useState(start);
    const done = () => isRight(text) && onDone(text);
    return (
        <Dialog title={title} closeLabel="Cancel" onClose={onCancel}>
            {hint && <Text style={texts.hint}>{hint}</Text>}
            <TextInput
                accessibilityLabel={label}
                style={texts.input}
                value={text}
                onChangeText={setText}
                placeholder={placeholder}
                keyboardType={keyboardType}
                placeholderTextColor={colours.quiet}
                autoFocus
                selectTextOnFocus
                maxLength={maxLength}
                returnKeyType="done"
                onSubmitEditing={done}
            />
            <View style={styles.buttons}>
                <Button label="Cancel" onPress={onCancel} />
                <Button kind="main" label={action} disabled={!isRight(text)} onPress={done} />
            </View>
        </Dialog>
    );
}

const styles = StyleSheet.create({
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }
});
