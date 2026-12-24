// Follows homr's triplet_restoration.py.
//
// Many editions print the 3 only on the first triplets, or never. Read as plain
// notes, they take too long, and one hand ends before the other. So if a bar
// doesn't add up, we try which groups of three equal notes make it work.
#include <algorithm>
#include <map>
#include <set>
#include <tuple>

#include "symbols.h"

namespace clefcatch {
namespace {

struct Note {
    std::string voice;
    Fraction length;
    int index;
};
using Measure = std::vector<std::vector<Note>>;
using Indices = std::set<int>;

/** Three notes in a row, or several such groups. */
struct Three {
    Indices notes;
    bool offBeat = false;
};
/** Known by where their chords are in the bar, and by their note value. */
using Threes = std::map<std::pair<std::vector<size_t>, std::string>, Three>;

/** The number of a plain note value, or nothing for dotted notes, tuplets and so on. */
std::string plainValue(const Symbol& s) {
    if (!s.isTimed() || s.rhythm.size() < 6) return "";
    const std::string value = s.rhythm.substr(5);
    return value == "4" || value == "8" || value == "16" || value == "32" || value == "64" ? value : "";
}

std::vector<Measure> splitIntoMeasures(const std::vector<Symbol>& symbols) {
    std::vector<Measure> measures(1);
    std::vector<std::vector<int>> chords;
    bool joins = false;
    for (int i = 0; i < static_cast<int>(symbols.size()); i++) {
        if (symbols[static_cast<size_t>(i)].rhythm == "chord") joins = true;
        else if (joins && !chords.empty()) {
            chords.back().push_back(i);
            joins = false;
        } else chords.push_back({i});
    }
    const auto at = [&](int i) -> const Symbol& { return symbols[static_cast<size_t>(i)]; };
    for (auto& chord : chords) {
        std::stable_sort(chord.begin(), chord.end(), [&](int a, int b) { return at(a).text() > at(b).text(); });
        const Symbol& first = at(chord[0]);
        if (first.isBarline()) measures.emplace_back();
        else if (first.isTimed() && !first.rhythm.ends_with("m")) {
            auto& notes = measures.back().emplace_back();
            for (int i : chord)
                if (at(i).isTimed()) notes.push_back({at(i).position, at(i).duration().length, i});
        }
    }
    return measures;
}

struct Played {
    Fraction start;
    std::vector<std::pair<std::string, Fraction>> ends;
};

/** Each chord starts when the earliest note that still sounds ends. */
std::vector<Played> play(const Measure& measure, const Indices& triplets) {
    std::vector<Played> result;
    Fraction clock;
    std::vector<Fraction> sounding;
    for (const auto& chord : measure) {
        Played played{clock, {}};
        for (const auto& n : chord) {
            const Fraction length = triplets.contains(n.index) ? n.length * Fraction(2, 3) : n.length;
            if (length > Fraction(0)) played.ends.emplace_back(n.voice, clock + length);
        }
        if (!played.ends.empty()) {
            for (const auto& [voice, end] : played.ends) sounding.push_back(end);
            clock = *std::min_element(sounding.begin(), sounding.end());
            std::erase_if(sounding, [&](Fraction end) { return end <= clock; });
        }
        result.push_back(std::move(played));
    }
    return result;
}

/** Counts where a voice doesn't carry on exactly where it stopped, and adds up the gaps. */
std::pair<int, Fraction> countBreaks(const Measure& measure, const Indices& triplets) {
    std::map<std::string, Fraction> endOf;
    int breaks = 0;
    Fraction size;
    for (const auto& [start, notes] : play(measure, triplets)) {
        std::map<std::string, Fraction> ends;
        for (const auto& [voice, end] : notes) ends[voice] = std::max(ends[voice], end);
        for (const auto& [voice, end] : ends) {
            const auto before = endOf.find(voice);
            if (before != endOf.end() && before->second != start) {
                breaks++;
                size += std::max(start - before->second, before->second - start);
            }
        }
        for (const auto& [voice, end] : ends) endOf[voice] = end;
    }
    Fraction last;
    for (const auto& [voice, end] : endOf) last = std::max(last, end);
    for (const auto& [voice, end] : endOf) {
        if (end == last) continue;
        breaks++;
        size += last - end;
    }
    return {breaks, size};
}

Threes findSingle(const Measure& measure, const std::vector<Symbol>& symbols) {
    std::set<std::string> voices;
    for (const auto& chord : measure)
        for (const auto& n : chord) voices.insert(n.voice);
    Threes found;
    for (const auto& voice : voices) {
        std::vector<size_t> places;
        std::vector<std::vector<int>> chords;
        std::vector<std::string> values;
        for (size_t place = 0; place < measure.size(); place++) {
            std::vector<int> notes;
            std::set<std::string> kinds;
            for (const auto& n : measure[place]) {
                if (n.voice != voice) continue;
                notes.push_back(n.index);
                kinds.insert(plainValue(symbols[static_cast<size_t>(n.index)]));
            }
            if (notes.empty()) continue;
            places.push_back(place);
            chords.push_back(std::move(notes));
            values.push_back(kinds.size() == 1 ? *kinds.begin() : "");
        }
        size_t runStart = 0;
        for (size_t i = 0; i < chords.size(); i++) {
            if (i > 0 && (values[i].empty() || values[i] != values[i - 1])) runStart = i;
            if (values[i].empty() || i + 2 >= chords.size() || values[i + 1] != values[i] || values[i + 2] != values[i]) continue;
            Indices notes;
            for (size_t k = i; k < i + 3; k++) notes.insert(chords[k].begin(), chords[k].end());
            if (std::none_of(notes.begin(), notes.end(), [&](int n) { return symbols[static_cast<size_t>(n)].is("note"); })) continue;
            Three& three = found[{{places[i], places[i + 1], places[i + 2]}, values[i]}];
            three.notes.insert(notes.begin(), notes.end());
            three.offBeat |= (i - runStart) % 3 != 0;
        }
    }
    return found;
}

std::set<std::string> voicesOf(const Indices& notes, const std::vector<Symbol>& symbols) {
    std::set<std::string> result;
    for (int n : notes) result.insert(symbols[static_cast<size_t>(n)].position);
    return result;
}

/** Extends each run by the group of three that follows it directly in the same voices. */
Threes extend(const Threes& runs, const Threes& single, const Measure& measure, const std::vector<Symbol>& symbols) {
    Threes longer;
    for (const auto& [key, run] : runs) {
        const auto& [places, value] = key;
        const auto voices = voicesOf(run.notes, symbols);
        size_t next = places.back() + 1;
        while (next < measure.size() && std::none_of(measure[next].begin(), measure[next].end(), [&](const Note& n) { return voices.contains(n.voice); })) next++;
        for (const auto& [nextKey, three] : single) {
            if (nextKey.second != value || nextKey.first[0] != next || voicesOf(three.notes, symbols) != voices) continue;
            if (std::any_of(three.notes.begin(), three.notes.end(), [&](int n) { return run.notes.contains(n); })) continue;
            auto all = places;
            all.insert(all.end(), nextKey.first.begin(), nextKey.first.end());
            Three joined = run;
            joined.notes.insert(three.notes.begin(), three.notes.end());
            longer[{all, value}] = std::move(joined);
        }
    }
    return longer;
}

std::vector<Indices> chooseTriplets(const Measure& measure, const std::vector<Symbol>& symbols) {
    auto breaks = countBreaks(measure, {});
    Fraction length;
    for (const auto& chord : play(measure, {}))
        for (const auto& [voice, end] : chord.ends) length = std::max(length, end);
    // A "bar" longer than two whole notes means that bar lines were missed.
    if (breaks.first == 0 || length > Fraction(2)) return {};

    // Six eighths against a half note only fit if both threes are triplets, so also try up to four together.
    const Threes single = findSingle(measure, symbols);
    std::map<Indices, bool> threes;
    Threes runs = single;
    for (int i = 0; i < 4; i++) {
        for (const auto& [key, three] : runs) threes.try_emplace(three.notes, three.offBeat);
        runs = extend(runs, single, measure, symbols);
    }

    std::vector<Indices> chosen;
    Indices triplets;
    while (true) {
        using Trial = std::tuple<std::pair<int, Fraction>, bool, Indices>;
        std::optional<Trial> best;
        for (const auto& [notes, offBeat] : threes) {
            if (std::any_of(notes.begin(), notes.end(), [&](int n) { return triplets.contains(n); })) continue;
            Indices all = triplets;
            all.insert(notes.begin(), notes.end());
            Trial trial{countBreaks(measure, all), offBeat, notes};
            if (!best || trial < *best) best = std::move(trial);
        }
        if (!best || std::get<0>(*best).first >= breaks.first) return chosen;
        breaks = std::get<0>(*best);
        const Indices& notes = std::get<2>(*best);
        chosen.push_back(notes);
        triplets.insert(notes.begin(), notes.end());
    }
}

}  // namespace

std::vector<Symbol> restoreTriplets(std::vector<Symbol> symbols) {
    const auto valueOf = [&](const Indices& notes) { return plainValue(symbols[static_cast<size_t>(*notes.begin())]); };
    std::vector<Indices> chosen;
    std::map<std::string, int> count;
    for (const auto& measure : splitIntoMeasures(symbols)) {
        for (auto& notes : chooseTriplets(measure, symbols)) {
            count[valueOf(notes)]++;
            chosen.push_back(std::move(notes));
        }
    }
    // Music with triplets has several. Just one or two are more likely some other mistake.
    std::erase_if(chosen, [&](const Indices& notes) { return count[valueOf(notes)] < 3; });
    for (const auto& notes : chosen) {
        for (int n : notes) {
            Symbol& s = symbols[static_cast<size_t>(n)];
            if (const auto value = plainValue(s); !value.empty()) s.rhythm = s.rhythm.substr(0, 5) + std::to_string(std::stoi(value) * 3 / 2);
        }
    }
    return symbols;
}

}  // namespace clefcatch
