import { Pressable, Text, View } from 'react-native';
import { attempt } from './dialogs';
import { chooseSorting, type Sorting, useSorting } from './sorting';
import { makeStyles } from './theme';

const names: Record<Sorting, string> = { title: 'Title', composer: 'Composer' };

/** Small enough to stand next to a heading. */
export function SortingChoice() {
    const styles = useStyles();
    const sorting = useSorting();
    return (
        <View accessibilityRole="radiogroup" accessibilityLabel="Sort by" style={styles.choice}>
            {(Object.keys(names) as Sorting[]).map(one => (
                <Pressable
                    key={one}
                    accessibilityRole="radio"
                    accessibilityLabel={`Sort by ${names[one].toLowerCase()}`}
                    accessibilityState={{ checked: one === sorting }}
                    hitSlop={{ top: 8, bottom: 8 }}
                    style={[styles.one, one === sorting && styles.chosen]}
                    onPress={() => attempt('Could not save the order', () => chooseSorting(one))}
                >
                    <Text style={[styles.name, one === sorting && styles.chosenName]}>{names[one]}</Text>
                </Pressable>
            ))}
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    choice: { flexDirection: 'row', borderRadius: 16, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.card },
    one: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 16 },
    chosen: { backgroundColor: colours.tint },
    name: { fontSize: 14, color: colours.quiet },
    chosenName: { fontWeight: '600', color: colours.onTint }
}));
