import { Linking, Pressable, Text, View } from 'react-native';
import { messageOf, tell } from './dialogs';
import { makeStyles } from './theme';
import { DOWNLOAD, hideUpdate, useUpdate } from './updates';

export const openDownload = () => Linking.openURL(DOWNLOAD).catch(error => tell('Could not open the website', messageOf(error)));

/** Tells that there is a new version, until the user hides it. */
export function UpdateNote() {
    const styles = useStyles();
    const update = useUpdate();
    if (!update || update.isHidden) return null;
    return (
        <View style={styles.note}>
            <Text style={styles.text}>Quavy {update.version} is available.</Text>
            <View style={styles.actions}>
                <Action label="Download" onPress={() => void openDownload()} />
                <Action label="Hide" onPress={hideUpdate} />
            </View>
        </View>
    );
}

function Action({ label, onPress }: { label: string; onPress(): void }) {
    const styles = useStyles();
    return (
        <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.5 }]}>
            <Text style={styles.actionText}>{label}</Text>
        </Pressable>
    );
}

const useStyles = makeStyles(colours => ({
    note: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 12, marginBottom: 8, paddingLeft: 16, paddingRight: 4, borderRadius: 14, backgroundColor: colours.tint },
    text: { paddingVertical: 12, fontSize: 15, color: colours.onTint },
    actions: { flexDirection: 'row' },
    action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
    actionText: { fontSize: 15, fontWeight: '600', color: colours.onTint }
}));
