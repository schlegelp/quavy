// Follows homr's music_xml/builder.py and music_xml/tokens.py.
#include <algorithm>
#include <cmath>
#include <map>
#include <numeric>
#include <utility>

#include "bars.h"

namespace clefcatch::xml {
namespace {

/** Symbols that start together, and when, in whole notes from the start of the bar. */
struct Group {
    Chord symbols;
    Fraction start;

    const Symbol& first() const { return symbols.front(); }
    bool isBarline() const { return first().isBarline(); }
    bool isLongRest() const { return symbols.size() == 1 && first().is("rest") && first().rhythm.ends_with("m"); }
    bool isNotes() const { return first().isTimed() && !isLongRest(); }
};

bool takesTime(const Symbol& s) { return s.isTimed() && s.duration().length > Fraction(0); }

/**
 * The model sometimes joins a clef, key, time signature or bar line to a chord.
 * Clefs, keys and time signatures go before the notes, bar lines after them.
 */
std::vector<Chord> splitMixed(const Chord& chord) {
    const auto timed = static_cast<size_t>(std::count_if(chord.begin(), chord.end(), [](const Symbol& s) { return s.isTimed(); }));
    if (timed == 0 || timed == chord.size()) return {chord};
    Chord notes;
    std::vector<std::pair<std::string, Chord>> before;
    std::vector<Chord> after;
    for (const auto& s : chord) {
        if (s.isTimed()) notes.push_back(s);
        else if (s.isBarline()) after.push_back({s});
        else {
            const std::string kind = s.rhythm.substr(0, std::min(s.rhythm.find('_'), s.rhythm.find('/')));
            const auto known = std::find_if(before.begin(), before.end(), [&](const auto& b) { return b.first == kind; });
            if (known == before.end()) before.push_back({kind, {s}});
            else known->second.push_back(s);
        }
    }
    const auto rank = [](const std::string& kind) { return kind == "clef" ? 0 : kind == "keySignature" ? 1 : kind == "timeSignature" ? 2 : 3; };
    std::stable_sort(before.begin(), before.end(), [&](const auto& a, const auto& b) { return rank(a.first) < rank(b.first); });
    std::vector<Chord> result;
    for (auto& [kind, symbols] : before) result.push_back(std::move(symbols));
    result.push_back(std::move(notes));
    result.insert(result.end(), after.begin(), after.end());
    return result;
}

/**
 * The symbols say which notes start together, not when. A group starts when the
 * earliest note that still sounds ends, but not before its own voices are free.
 */
void setStartTimes(std::vector<Group>& groups) {
    Fraction time;
    std::vector<Fraction> sounding;
    std::map<std::string, Fraction> freeAt;
    for (auto& group : groups) {
        group.start = time;
        if (group.isBarline()) {
            time = 0;
            sounding.clear();
            freeAt.clear();
            continue;
        }
        if (!group.isNotes()) continue;
        std::vector<const Symbol*> timed;
        for (const auto& s : group.symbols)
            if (takesTime(s)) timed.push_back(&s);
        for (const Symbol* s : timed) time = std::max(time, freeAt[s->position]);
        group.start = time;
        std::erase_if(sounding, [&](Fraction end) { return end <= time; });
        if (timed.empty()) continue;
        // The shortest note of a voice frees it.
        std::stable_sort(timed.begin(), timed.end(), [](const Symbol* a, const Symbol* b) { return a->duration().length > b->duration().length; });
        for (const Symbol* s : timed) {
            freeAt[s->position] = time + s->duration().length;
            sounding.push_back(time + s->duration().length);
        }
        time = *std::min_element(sounding.begin(), sounding.end());
        std::erase_if(sounding, [&](Fraction end) { return end <= time; });
    }
}

std::vector<Group> toGroups(const clefcatch::Part& symbols) {
    std::vector<Group> groups;
    bool splitBarline = false;
    for (auto chord : toChords(symbols)) {
        std::stable_sort(chord.begin(), chord.end(), [](const Symbol& a, const Symbol& b) { return a.text() > b.text(); });
        const auto parts = splitMixed(chord);
        if (splitBarline && parts.size() == 1 && parts[0][0].isBarline()) {
            // Both are the same bar line. Keep one, and rather a repeat sign than a plain line.
            if (parts[0][0].rhythm == "barline" && groups.back().first().rhythm != "barline") {
                splitBarline = false;
                continue;
            }
            groups.pop_back();
        }
        for (const auto& part : parts) groups.push_back({part, 0});
        splitBarline = parts.size() > 1 && groups.back().isBarline();
    }
    setStartTimes(groups);
    return groups;
}

Fraction median(std::vector<Fraction> values) {
    std::sort(values.begin(), values.end());
    const size_t middle = values.size() / 2;
    return values.size() % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

struct Lengths {
    /** Smallest unit of time, in parts of a whole note. */
    int64_t division = 4;
    /** Usual length of a bar after each time signature. */
    std::vector<Fraction> bars;
    /** Usual length before the first time signature. */
    Fraction leading{1};
};

Lengths measureLengths(const std::vector<Group>& groups) {
    Lengths result;
    std::vector<std::vector<Fraction>> segments(1);
    std::vector<Fraction> leading, all;
    bool hasTime = false;
    Fraction end;
    const auto closeBar = [&] {
        if (end > Fraction(0)) segments.back().push_back(end);
        end = 0;
    };
    for (const auto& group : groups) {
        if (group.first().is("timeSignature")) {
            closeBar();
            if (hasTime) segments.emplace_back();
            else leading = segments[0];
            hasTime = true;
        } else if (group.isBarline()) closeBar();
        else if (group.isNotes()) {
            for (const auto& s : group.symbols) {
                if (!takesTime(s)) continue;
                const Fraction length = s.duration().length;
                result.division = std::lcm(result.division, length.denominator());
                end = std::max(end, group.start + length);
            }
        }
    }
    closeBar();
    for (const auto& s : segments) all.insert(all.end(), s.begin(), s.end());
    result.bars.assign(segments.size(), 1);
    if (all.empty()) return result;
    // A time signature at the end of a line announces the bars of the next one.
    Fraction following = median(all);
    for (size_t i = segments.size(); i-- > 0;) {
        if (!segments[i].empty()) following = median(segments[i]);
        result.bars[i] = following;
    }
    result.leading = leading.empty() ? result.bars[0] : median(leading);
    return result;
}

/** Without an upper number, works it out from the length of the bars. */
std::pair<int, int> timeSignature(const std::string& rhythm, Fraction barLength) {
    const std::string numbers = rhythm.substr(std::string("timeSignature").size());
    const auto slash = numbers.find('/');
    const int below = std::stoi(numbers.substr(slash + 1));
    if (slash > 0) return {std::stoi(numbers.substr(0, slash)), below};
    for (int candidate : {below, 2 * below, 4 * below}) {
        const Fraction beats = barLength * candidate;
        if (beats.denominator() == 1 && candidate <= 16) return {std::max(beats.whole(), 1), candidate};
    }
    return {std::max(static_cast<int>(std::nearbyint((barLength * below).value())), 1), below};
}

int staffOf(const Symbol& s) { return s.isLower() ? 2 : 1; }

class Builder {
public:
    Builder(const clefcatch::Part& symbols, bool twoStaves) : groups(toGroups(symbols)), lengths(measureLengths(groups)), barLength(lengths.leading) {
        part.twoStaves = twoStaves;
        part.divisions = static_cast<int>(lengths.division / 4);
        lowerShown.push_back(false);
        for (const auto& g : groups) {
            if (g.first().rhythm == "newline") lowerShown.push_back(false);
            else if (std::any_of(g.symbols.begin(), g.symbols.end(), [](const Symbol& s) { return s.isLower(); })) lowerShown.back() = true;
        }
    }

    Part build() {
        showLowerStaff();
        for (size_t i = 0; i < groups.size(); i++) {
            now = divisions(groups[i].start, 0);
            add(groups[i], i + 1 == groups.size());
        }
        if (!bar.notes().empty() || part.bars.empty()) {
            stopOctaveShifts(bar);
            closeBar();
        } else stopOctaveShifts(part.bars.back());
        auto& items = part.bars[0].items;
        if (std::none_of(items.begin(), items.end(), [](const Item& i) { return std::holds_alternative<Time>(i); })) {
            const auto [beats, type] = timeSignature("timeSignature/4", lengths.leading);
            items.push_back(Time{0, beats, type});
        }
        return std::move(part);
    }

private:
    std::vector<Group> groups;
    Lengths lengths;
    /** Length of a bar in the current time signature. */
    Fraction barLength;
    Part part;
    Bar bar;
    int now = 0;
    size_t timeSignatures = 0, system = 0;
    /** For each system, whether its lower staff is printed. */
    std::vector<bool> lowerShown;
    int volta = 1, lastVoltaBar = -10;
    int moreRestBars = 0;
    std::map<int, int> clefOctaves, shiftOctaves;

    int divisions(Fraction length, int atLeast = 1) const { return std::max(atLeast, (length * lengths.division).whole()); }

    void add(const Group& group, bool isLast) {
        const Symbol& s = group.first();
        if (group.isLongRest()) addLongRest(s);
        else if (s.isTimed()) addNotes(group);
        else if (s.rhythm == "measureRest") {
            for (int staff : {1, 2})
                for (const auto& rest : group.symbols)
                    if (staffOf(rest) == staff) bar.items.push_back(barRest(staff));
        } else if (s.rhythm == "newline") {
            stopOctaveShifts(bar);
            if (isLast) return;
            bar.items.push_back(NewSystem{now});
            system++;
            showLowerStaff();
        } else if (s.is("clef")) addClefs(group.symbols);
        else if (s.is("keySignature")) bar.items.push_back(Key{now, std::stoi(s.rhythm.substr(s.rhythm.find('_') + 1))});
        else if (s.is("timeSignature")) {
            const auto [beats, type] = timeSignature(s.rhythm, lengths.bars[std::min(timeSignatures++, lengths.bars.size() - 1)]);
            barLength = Fraction(beats, type);
            bar.items.push_back(Time{now, beats, type});
        } else if (group.isBarline()) addBarline(s.rhythm);
        else if (s.is("volta")) addVolta(s.rhythm);
        else if (s.is("dynamic") || s.is("octaveShift") || s.articulation.starts_with("dynamic")) {
            for (const auto& mark : group.symbols) mark.is("octaveShift") ? addOctaveShift(mark) : addDynamics(mark);
        }
    }

    /**
     * A part has its lower staff on all systems or on none. Where it isn't printed, it is hidden.
     */
    void showLowerStaff() {
        if (!part.twoStaves) return;
        const bool shown = lowerShown[std::min(system, lowerShown.size() - 1)];
        if (system > 0 && shown == lowerShown[system - 1]) return;
        if (system == 0) bar.items.push_back(NewSystem{now});
        bar.items.push_back(StaffShown{now, 2, shown});
        if (system > 0 || shown) return;
        // A staff that starts hidden still needs its clef from the start.
        for (const auto& g : groups) {
            Chord lower;
            for (const auto& s : g.symbols)
                if (s.is("clef") && s.isLower()) lower.push_back(s);
            if (lower.empty()) continue;
            addClefs(lower);
            return;
        }
    }

    Note barRest(int staff) const {
        Note rest;
        rest.staff = staff;
        rest.isBarRest = true;
        rest.duration = divisions(barLength);
        return rest;
    }

    void addBarRests(Bar& to) const {
        to.items.push_back(barRest(1));
        if (part.twoStaves) to.items.push_back(barRest(2));
    }

    void closeBar() {
        // A whole rest alone on its staff fills the bar in any time signature.
        for (int staff : {1, 2}) {
            std::vector<Note*> own;
            for (Note* n : bar.notes())
                if (n->staff == staff && !n->isGrace) own.push_back(n);
            if (own.size() != 1 || !own[0]->isRest() || own[0]->kind != 1 || own[0]->dots || own[0]->actual != own[0]->normal) continue;
            own[0]->isBarRest = true;
            own[0]->start = 0;
            own[0]->duration = divisions(barLength);
        }
        int number = bar.number;
        part.bars.push_back(std::move(bar));
        for (; moreRestBars > 0; moreRestBars--) {
            Bar filler{++number, {}, true};
            addBarRests(filler);
            part.bars.push_back(std::move(filler));
        }
        bar = Bar{number + 1, {}, false};
    }

    /** The bar that a bar line ends: this one, or the last one if this is still empty. */
    Bar* endingBar() {
        if (!bar.notes().empty()) return &bar;
        return part.bars.empty() ? nullptr : &part.bars.back();
    }

    void addLongRest(const Symbol& s) {
        if (std::any_of(bar.items.begin(), bar.items.end(), [](const Item& i) { return std::holds_alternative<LongRest>(i); })) return;
        const int count = std::stoi(s.rhythm.substr(5));
        bar.items.push_back(LongRest{now, count});
        if (count <= 0) return;
        addBarRests(bar);
        moreRestBars = count - 1;
    }

    void addClefs(const Chord& symbols) {
        for (const auto& s : symbols) {
            if (!s.is("clef_")) continue;
            const int octaves = s.rhythm.ends_with("_8vb") ? -1 : s.rhythm.ends_with("_8va") ? 1 : 0;
            bar.items.push_back(Clef{now, staffOf(s), s.rhythm[5], s.rhythm[6], octaves});
            clefOctaves[staffOf(s)] = octaves;
        }
    }

    void addBarline(const std::string& kind) {
        const bool ends = kind != "repeatStart", starts = kind == "repeatStart" || kind == "repeatEndStart";
        if (ends) {
            // An empty first bar is kept: it is a pickup in which this part is silent.
            const bool emptyPickup = kind.find("barline") != std::string::npos && part.bars.empty();
            Bar* ending = emptyPickup ? &bar : endingBar();
            if (ending && kind != "barline") {
                Barline& line = ending->barline(false);
                if (kind == "doublebarline") line.style = "light-light";
                else if (kind == "bolddoublebarline") line.style = "heavy-heavy";
                else if (line.repeat.empty()) line.repeat = "backward";
            }
            if (ending == &bar) closeBar();
        } else if (!bar.notes().empty()) closeBar();
        if (starts) {
            Barline& line = bar.barline(true);
            if (line.repeat.empty()) line.repeat = "forward";
        }
    }

    void addVolta(const std::string& kind) {
        if (kind == "voltaStart") {
            volta = bar.number == lastVoltaBar + 1 ? volta + 1 : 1;
            bar.barline(true).ending = {"start", volta};
        } else if (Bar* stopped = endingBar()) {
            lastVoltaBar = stopped->number;
            stopped->barline(false).ending = {kind == "voltaStop" ? "stop" : "discontinue", volta};
        }
    }

    void addDynamics(const Symbol& s) {
        Dynamics result{now, staffOf(s), {}};
        if (s.is("dynamic_") && s.rhythm != "dynamic_empty") result.marks.emplace_back(s.rhythm.substr(8), "");
        if (s.articulation.starts_with("dynamic_")) {
            std::string word = s.articulation.substr(8);
            if (const auto piu = word.find("piu"); piu != std::string::npos) word.replace(piu, 3, "più");
            result.marks.emplace_back("other-dynamics", word);
        }
        if (!result.marks.empty()) bar.items.push_back(std::move(result));
    }

    void addOctaveShift(const Symbol& s) {
        const int staff = staffOf(s);
        if (std::exchange(shiftOctaves[staff], 0) != 0) bar.items.push_back(OctaveShift{now, staff, "stop", "above"});
        if (s.rhythm == "octaveShiftStop") return;
        // MusicXML names the direction in which the notes are printed, so 8va is "down".
        const bool up = s.rhythm == "octaveShift_8va";
        bar.items.push_back(OctaveShift{now, staff, up ? "down" : "up", up ? "above" : "below"});
        shiftOctaves[staff] = up ? 1 : -1;
    }

    void stopOctaveShifts(Bar& in) {
        for (const auto& [staff, octaves] : shiftOctaves)
            if (octaves) in.items.push_back(OctaveShift{in.end(), staff, "stop", "above"});
        shiftOctaves.clear();
    }

    void addNotes(const Group& group) {
        // One chord per voice; voices that only rest come first.
        std::vector<std::pair<std::string, std::vector<const Symbol*>>> voices;
        for (const auto& s : group.symbols) {
            const auto known = std::find_if(voices.begin(), voices.end(), [&](const auto& v) { return v.first == s.position; });
            if (known == voices.end()) voices.push_back({s.position, {&s}});
            else known->second.push_back(&s);
        }
        std::stable_partition(voices.begin(), voices.end(),
                              [](const auto& v) { return std::all_of(v.second.begin(), v.second.end(), [](const Symbol* s) { return s->is("rest"); }); });
        for (const auto& [position, symbols] : voices) {
            // Notes of different lengths in one voice become separate chords, short ones first.
            std::map<Fraction, std::vector<const Symbol*>> byLength;
            for (const Symbol* s : symbols) byLength[s->duration().length].push_back(s);
            int layer = 0;
            for (const auto& [length, same] : byLength) {
                bool isChord = false;
                const Symbol* rest = nullptr;
                for (const Symbol* s : same) {
                    if (s->pitch == blank || s->pitch == none) {
                        if (!rest) rest = s;
                        continue;
                    }
                    bar.items.push_back(toNote(*s, layer, isChord));
                    isChord = true;
                }
                if (rest && length > Fraction(0)) bar.items.push_back(toNote(*rest, layer, false));
                layer++;
            }
        }
    }

    Note toNote(const Symbol& s, int layer, bool isChord) {
        const Duration duration = s.duration();
        Note note;
        note.staff = staffOf(s);
        note.voice = voiceNumber(note.staff, layer);
        note.isChord = isChord;
        note.isGrace = s.isGrace();
        note.start = now;
        note.position = s.position;
        if (s.pitch != blank && s.pitch != none) {
            const int octave = std::stoi(s.pitch.substr(1)) + clefOctaves[note.staff] + shiftOctaves[note.staff];
            note.pitch = Pitch{s.pitch[0], std::to_string(octave), std::nullopt};
            static const std::map<std::string, int> alters{{"N", 0}, {"#", 1}, {"##", 2}, {"b", -1}, {"bb", -2}};
            if (const auto alter = alters.find(s.lift); alter != alters.end()) note.pitch->alter = alter->second;
        }
        if (!note.isGrace) note.duration = divisions(duration.length);
        note.kind = duration.kind == 0 ? 1 : duration.kind;
        note.dots = duration.dots;
        note.actual = duration.actual;
        note.normal = duration.normal;

        const bool starts = s.slur.find("slurStart") != std::string::npos, stops = s.slur.find("slurStop") != std::string::npos;
        if (stops) note.slurs.push_back({false, note.staff});
        if (starts) note.slurs.push_back({true, note.staff});
        if (note.pitch) {
            if (s.slur.starts_with("beamStart")) note.beamState = "begin";
            else if (s.slur.starts_with("beamContinue")) note.beamState = "continue";
            else if (s.slur.starts_with("beamStop")) note.beamState = "end";
        }
        if (!s.articulation.starts_with("dynamic")) addArticulations(note, s.articulation);
        if (s.onPhoto) note.onPhoto = cv::Point(static_cast<int>(std::nearbyint(s.onPhoto->x)), static_cast<int>(std::nearbyint(s.onPhoto->y)));
        note.page = s.page;
        return note;
    }

    static void addArticulations(Note& note, const std::string& all) {
        static const std::map<std::string, std::string> names{{"accent", "accent"},     {"accentStrong", "strong-accent"}, {"mordent", "mordent"},
                                                              {"staccato", "staccato"}, {"staccatissimo", "staccatissimo"}, {"tenuto", "tenuto"},
                                                              {"breathMark", "breath-mark"}};
        for (size_t from = 0; from <= all.size();) {
            const size_t to = std::min(all.find('_', from), all.size());
            const std::string word = all.substr(from, to - from);
            from = to + 1;
            if (word == "fermata" || word == "arpeggiate") note.direct.push_back(word);
            else if (word == "tremolo") note.tremolo = true;
            else if (word == "trill") note.ornaments.push_back("trill-mark");
            else if (word == "turn") note.ornaments.push_back("inverted-turn");
            else if (const auto name = names.find(word); name != names.end()) note.articulations.push_back(name->second);
        }
    }
};

}  // namespace

std::vector<Note*> Bar::notes() {
    std::vector<Note*> result;
    for (auto& item : items)
        if (auto* note = std::get_if<Note>(&item)) result.push_back(note);
    return result;
}

std::vector<std::vector<Note*>> Bar::chords() {
    std::vector<std::vector<Note*>> result;
    for (Note* note : notes()) {
        if (note->isChord && !result.empty()) result.back().push_back(note);
        else result.push_back({note});
    }
    return result;
}

int Bar::end() {
    int result = 0;
    for (const Note* note : notes()) result = std::max(result, note->end());
    return result;
}

Barline& Bar::barline(bool left) {
    for (auto& item : items)
        if (auto* line = std::get_if<Barline>(&item); line && line->left == left) return *line;
    items.push_back(Barline{0, left, "", "", std::nullopt});
    return std::get<Barline>(items.back());
}

Part layOut(const clefcatch::Part& symbols, bool twoStaves) { return Builder(symbols, twoStaves).build(); }

}  // namespace clefcatch::xml
