import { useState } from 'react';
import { KeyboardAvoidingView, type KeyboardTypeOptions, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { usePausedSwipes } from './swipes';
import { makeStyles, useColours, useTexts } from './theme';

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
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const [text, setText] = useState(start);
    const done = () => isRight(text) && onDone(text);
    usePausedSwipes();
    return (
        <Modal transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={onCancel}>
            <KeyboardAvoidingView behavior="padding" style={styles.screen}>
                <Pressable accessibilityLabel="Cancel" style={styles.behind} onPress={onCancel} />
                <View style={styles.dialog}>
                    <Text style={styles.title}>{title}</Text>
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
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    behind: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(28, 28, 30, 0.4)' },
    dialog: { width: '100%', maxWidth: 420, gap: 16, padding: 20, borderRadius: 16, backgroundColor: colours.paper },
    title: { fontSize: 18, fontWeight: '600', color: colours.text },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }
}));
