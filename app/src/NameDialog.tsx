import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { makeStyles, useColours, useTexts } from './theme';

interface Props {
    title: string;
    /** The name to start from. */
    name?: string;
    action: string;
    onDone(name: string): void;
    onCancel(): void;
}

/** Asks for the name of a collection. */
export function NameDialog({ title, name = '', action, onDone, onCancel }: Props) {
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const [text, setText] = useState(name);
    const done = () => text.trim() && onDone(text);
    return (
        <Modal transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={onCancel}>
            <KeyboardAvoidingView behavior="padding" style={styles.screen}>
                <Pressable accessibilityLabel="Cancel" style={styles.behind} onPress={onCancel} />
                <View style={styles.dialog}>
                    <Text style={styles.title}>{title}</Text>
                    <TextInput
                        accessibilityLabel="Name"
                        style={texts.input}
                        value={text}
                        onChangeText={setText}
                        placeholder="For example: Lessons"
                        placeholderTextColor={colours.quiet}
                        autoFocus
                        selectTextOnFocus
                        maxLength={60}
                        returnKeyType="done"
                        onSubmitEditing={done}
                    />
                    <View style={styles.buttons}>
                        <Button label="Cancel" onPress={onCancel} />
                        <Button kind="main" label={action} disabled={!text.trim()} onPress={done} />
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
