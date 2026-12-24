// Follows homr's music_xml/passes.py, accidentals.py and tuplets.py.
#include <algorithm>
#include <map>
#include <set>
#include <tuple>
#include <utility>

#include "bars.h"

namespace clefcatch::xml {
namespace {

using Event = std::vector<Note*>;

/** Gives notes that overlap on the same staff different voices. */
void assignVoices(Bar& bar) {
    std::vector<Event> events;
    for (Note* n : bar.notes()) {
        const Note* last = events.empty() ? nullptr : events.back()[0];
        if (n->isChord && last && last->staff == n->staff && last->start == n->start && last->end() == n->end()) events.back().push_back(n);
        else events.push_back({n});
    }
    std::stable_sort(events.begin(), events.end(), [](const Event& a, const Event& b) { return std::pair(a[0]->start, a[0]->end()) < std::pair(b[0]->start, b[0]->end()); });
    std::map<int, std::vector<std::pair<int, int>>> sounding;  // per staff: end and voice
    for (auto& event : events) {
        const Note& first = *event[0];
        auto& active = sounding[first.staff];
        std::erase_if(active, [&](const auto& a) { return a.first <= first.start; });
        const auto isUsed = [&](int voice) { return std::any_of(active.begin(), active.end(), [&](const auto& a) { return a.second == voice; }); };
        int voice = first.isSecondVoice() ? 2 : 1;
        if (isUsed(voice)) {
            voice = 1;
            while (isUsed(voice)) voice++;
        }
        active.emplace_back(first.end(), voice);
        for (Note* n : event) n->voice = voiceNumber(n->staff, voice - 1);
    }
}

/** The model doesn't tell ties from slurs. A slur between equal notes that follow each other is a tie. */
void findTies(Part& part) {
    std::map<std::pair<int, int>, Event> previous;
    for (auto& bar : part.bars) {
        for (auto& after : bar.chords()) {
            const std::pair key(after[0]->staff, after[0]->voice);
            const Event before = std::exchange(previous[key], after);
            bool tied = false;
            const auto tie = [&](Note* from, Note* to) {
                from->ties.insert(from->ties.begin(), "start");
                to->ties.insert(to->ties.begin(), "stop");
            };
            const auto slurOf = [](Note* n, bool starts) { return std::find_if(n->slurs.begin(), n->slurs.end(), [&](const Slur& s) { return s.starts == starts; }); };
            for (Note* from : before) {
                const auto begin = slurOf(from, true);
                if (begin == from->slurs.end() || !from->pitch) continue;
                for (Note* to : after) {
                    const auto end = slurOf(to, false);
                    if (to->pitch != from->pitch || end == to->slurs.end()) continue;
                    from->slurs.erase(begin);
                    to->slurs.erase(end);
                    tie(from, to);
                    tied = true;
                    break;
                }
            }
            if (!tied || before.size() < 2 || after.size() < 2) continue;
            // In a tied chord, every note that stays is tied.
            for (Note* from : before) {
                if (!from->pitch) continue;
                const auto held = std::find_if(after.rbegin(), after.rend(), [&](const Note* n) { return n->pitch == from->pitch; });
                const auto has = [](const Note* n, const char* what) { return std::find(n->ties.begin(), n->ties.end(), what) != n->ties.end(); };
                if (held != after.rend() && !has(from, "start") && !has(*held, "stop")) tie(from, *held);
            }
        }
    }
}

/** Decides where an accidental is printed. The sounding pitch is known already. */
void addAccidentals(Part& part) {
    std::map<char, int> key;
    for (auto& bar : part.bars) {
        bool newLine = false;
        for (const auto& item : bar.items) {
            newLine |= std::holds_alternative<NewSystem>(item);
            if (const auto* k = std::get_if<Key>(&item)) {
                key.clear();
                const std::string order = k->fifths > 0 ? "FCGDAEB" : "BEADGCF";
                for (size_t i = 0; i < static_cast<size_t>(std::abs(k->fifths)); i++) key[order[i]] = k->fifths > 0 ? 1 : -1;
            }
        }
        // An accidental holds until the end of the bar, for its line of the staff.
        using Place = std::tuple<int, char, std::string>;
        std::map<Place, int> active;
        std::set<std::tuple<int, Place, int>> printed;
        auto notes = bar.notes();
        std::stable_sort(notes.begin(), notes.end(), [](const Note* a, const Note* b) { return std::pair(a->start, !a->isGrace) < std::pair(b->start, !b->isGrace); });
        for (Note* n : notes) {
            const bool tiedOver = std::find(n->ties.begin(), n->ties.end(), "stop") != n->ties.end();
            if (!n->pitch || (tiedOver && !(newLine && n->start == 0))) continue;
            const Place place{n->staff, n->pitch->step, n->pitch->octave};
            const int alter = n->pitch->alter.value_or(0);
            const auto now = active.find(place);
            const auto inKey = key.find(n->pitch->step);
            if (alter != (now != active.end() ? now->second : inKey != key.end() ? inKey->second : 0)) {
                // Two voices on the same note share one sign.
                if (n->isGrace || printed.insert({n->start, place, alter}).second) n->accidental = alter;
            }
            active[place] = alter;
        }
    }
}

/** With two voices on a staff, the first has its stems up and the second down. */
void addStems(Bar& bar) {
    for (int staff : {1, 2}) {
        bool first = false, second = false;
        for (const Note* n : bar.notes())
            if (n->staff == staff && !n->isRest() && !n->position.empty()) (n->isSecondVoice() ? second : first) = true;
        if (!first || !second) continue;
        for (Note* n : bar.notes())
            if (n->staff == staff && !n->isRest()) n->stem = n->isSecondVoice() ? "down" : "up";
    }
}

// ------------------------------------------------ Beams

int beamCount(const Note& n) {
    switch (n.kind) {
        case 8: return 1;
        case 16: return 2;
        case 32: return 3;
        case 64: return 4;
        case 128: return 5;
        default: return 0;
    }
}

struct BeamEvent {
    Event notes;
    std::string state;
    std::pair<size_t, int> start, end;  // bar and time

    const Note& first() const { return *notes[0]; }
};
using BeamGroup = std::vector<BeamEvent>;

void finishBeam(const BeamGroup& group) {
    // A beam across both staves belongs to the voice of the staff with most of its notes.
    const auto onLower = std::count_if(group.begin(), group.end(), [](const BeamEvent& e) { return e.first().staff == 2; });
    const int staff = 2 * onLower >= static_cast<std::ptrdiff_t>(group.size()) ? 2 : 1;
    const int voice = std::find_if(group.begin(), group.end(), [&](const BeamEvent& e) { return e.first().staff == staff; })->first().voice;
    for (const auto& e : group)
        for (Note* n : e.notes) n->voice = voice;
    for (size_t i = 0; i < group.size(); i++) {
        for (int level = 1; level <= beamCount(group[i].first()); level++) {
            const bool before = i > 0 && beamCount(group[i - 1].first()) >= level;
            const bool after = i + 1 < group.size() && beamCount(group[i + 1].first()) >= level;
            group[i].notes[0]->beams.emplace_back(level, before && after ? "continue" : before ? "end" : after ? "begin" : i == 0 ? "forward hook" : "backward hook");
        }
    }
}

/** The model marks where the main beam starts and stops. The other beams follow from the note values. */
void addBeams(Part& part) {
    std::vector<BeamEvent> events;
    for (size_t b = 0; b < part.bars.size(); b++) {
        for (auto& chord : part.bars[b].chords()) {
            if (chord[0]->position.empty() || chord[0]->isRest()) continue;
            BeamEvent e{chord, "", {b, chord[0]->start}, {b, chord[0]->end()}};
            for (const Note* n : chord)
                if (e.state.empty()) e.state = n->beamState;
            events.push_back(std::move(e));
        }
    }
    std::stable_sort(events.begin(), events.end(), [](const BeamEvent& a, const BeamEvent& b) { return a.start < b.start; });

    using GroupKey = std::pair<std::string, bool>;  // voice as the model saw it, and grace notes
    std::vector<std::pair<GroupKey, BeamGroup>> open;
    std::vector<BeamGroup> finished;
    const auto find = [&](const GroupKey& key) { return std::find_if(open.begin(), open.end(), [&](const auto& o) { return o.first == key; }); };
    const auto close = [&](const GroupKey& key) {
        const auto group = find(key);
        if (group == open.end()) return;
        if (group->second.size() >= 2) finished.push_back(std::move(group->second));
        open.erase(group);
    };
    for (auto& e : events) {
        const Note& first = e.first();
        const GroupKey key{first.position, first.isGrace};
        if (e.state.empty() || beamCount(first) == 0) {
            close(key);
            continue;
        }
        if (e.state == "begin") close(key);
        else if (find(key) == open.end()) {
            // The beam may come from the other staff.
            std::vector<GroupKey> others;
            for (const auto& [k, group] : open)
                if (k.second == first.isGrace && group[0].first().staff != first.staff && group.back().end <= e.start) others.push_back(k);
            if (others.size() == 1) {
                const bool ends = e.state == "end";
                find(others[0])->second.push_back(std::move(e));
                if (ends) close(others[0]);
                continue;
            }
        }
        const bool ends = e.state == "end";
        if (find(key) == open.end()) open.push_back({key, {}});
        find(key)->second.push_back(std::move(e));
        if (ends) close(key);
    }
    while (!open.empty()) close(GroupKey(open[0].first));
    for (const auto& group : finished) finishBeam(group);
}

// ------------------------------------------------ Tuplets

struct TupletChord {
    Event notes;
    Fraction start, length;
};
using Run = std::vector<TupletChord>;

struct Tuplets {
    std::vector<std::pair<size_t, size_t>> complete;
    std::vector<size_t> leftOver;
};

/** A tuplet is complete when its length, or where it ends, is a plain note value again. */
Tuplets splitRun(const Run& run, bool byLength) {
    Tuplets result;
    Fraction total;
    for (size_t i = 0; i < run.size(); i++) {
        result.leftOver.push_back(i);
        total += run[i].length;
        const auto below = (byLength ? total : run[i].start + run[i].length).denominator();
        if (below & (below - 1)) continue;
        result.complete.emplace_back(result.leftOver.front(), i);
        result.leftOver.clear();
        total = 0;
    }
    return result;
}

void markRun(const Run& run) {
    if (run.empty()) return;
    auto tuplets = splitRun(run, true);
    if (auto byPlace = splitRun(run, false); byPlace.leftOver.size() < tuplets.leftOver.size()) tuplets = std::move(byPlace);
    if (!tuplets.leftOver.empty()) tuplets.complete.emplace_back(tuplets.leftOver.front(), tuplets.leftOver.back());
    for (const auto& [first, last] : tuplets.complete) {
        for (Note* n : run[first].notes) n->tuplets.push_back("start");
        for (Note* n : run[last].notes) n->tuplets.push_back("stop");
    }
}

void markTuplets(Bar& bar, int whole) {
    std::map<int, std::vector<Event>> voices;
    for (auto& chord : bar.chords())
        if (!chord[0]->isGrace) voices[chord[0]->voice].push_back(chord);
    for (auto& [voice, chords] : voices) {
        std::stable_sort(chords.begin(), chords.end(), [](const Event& a, const Event& b) { return a[0]->start < b[0]->start; });
        Run run;
        std::pair kind(1, 1);
        for (const auto& chord : chords) {
            Event tuplet;
            for (Note* n : chord)
                if (n->actual != n->normal) tuplet.push_back(n);
            const std::pair own = tuplet.empty() ? std::pair(1, 1) : std::pair(tuplet[0]->actual, tuplet[0]->normal);
            if (own != kind) {
                markRun(run);
                run.clear();
            }
            kind = own;
            if (!tuplet.empty()) run.push_back({tuplet, Fraction(chord[0]->start, whole), Fraction(tuplet[0]->duration.value_or(0), whole)});
        }
        markRun(run);
    }
}

}  // namespace

void complete(Part& part) {
    for (auto& bar : part.bars)
        if (!bar.isFiller) assignVoices(bar);
    findTies(part);
    addAccidentals(part);
    for (auto& bar : part.bars) addStems(bar);
    addBeams(part);
    for (auto& bar : part.bars) markTuplets(bar, 4 * part.divisions);
}

void shortenPickupRests(std::vector<Part>& parts) {
    Fraction pickup;
    for (auto& part : parts) {
        const auto notes = part.bars[0].notes();
        if (std::any_of(notes.begin(), notes.end(), [](const Note* n) { return !n->isRest(); })) pickup = std::max(pickup, Fraction(part.bars[0].end(), part.divisions));
    }
    if (pickup == Fraction(0)) return;
    for (auto& part : parts) {
        Bar& bar = part.bars[0];
        const int duration = std::max(1, (pickup * part.divisions).whole());
        const auto notes = bar.notes();
        if (notes.empty()) {
            for (int staff = 1; staff <= (part.twoStaves ? 2 : 1); staff++) {
                Note rest;
                rest.staff = staff;
                rest.voice = voiceNumber(staff, 0);
                rest.isBarRest = true;
                rest.duration = duration;
                bar.items.push_back(rest);
            }
        } else if (std::all_of(notes.begin(), notes.end(), [](const Note* n) { return n->isBarRest; }) && Fraction(bar.end(), part.divisions) > pickup) {
            for (Note* n : notes) n->duration = duration;
        }
    }
}

}  // namespace clefcatch::xml
