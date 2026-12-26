import { useState } from 'react';
import { KeyboardAvoidingView, type KeyboardTypeOptions, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { makeStyles, useColours, useTexts } from './theme';

interface Props {
    title: string;
    /** The name to start from. */
    name?: string;
    /** What the text is, for screen readers. */
    label?: string;
    hint?: string;
    placeholder?: string;
    keyboardType?: KeyboardTypeOptions;
    action: string;
    /** Whether the text can be used. */
    isRight?(text: string): boolean;
    onDone(name: string): void;
    onCancel(): void;
}

const isFilled = (text: string) => !!text.trim();

/** Asks for the name of a collection, or for another short text. */
export function NameDialog({ title, name = '', label = 'Name', hint, placeholder = 'For example: Lessons', keyboardType, action, isRight = isFilled, onDone, onCancel }: Props) {
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const [text, setText] = useState(name);
    const done = () => isRight(text) && onDone(text);
    return (
        <Modal transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={onCancel}>
            <KeyboardAvoidingView behavior="padding" style={styles.screen}>
                <Pressable accessibilityLabel="Cancel" style={styles.behind} onPress={onCancel} />
                <View style={styles.dialog}>
                    <Text style={styles.title}>{title}</Text>
                    {hint && <Text style={styles.hint}>{hint}</Text>}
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
                        maxLength={60}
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
    hint: { fontSize: 15, lineHeight: 22, color: colours.quiet },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }
}));
