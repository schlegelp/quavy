// Follows homr's vocabulary.py.
#include "symbols.h"

#include <algorithm>
#include <bit>
#include <set>
#include <utility>

namespace quavy {

Duration Symbol::duration() const {
    const auto start = rhythm.find('_');
    if (!isTimed() || start == std::string::npos) return {};
    const std::string value = rhythm.substr(start + 1);
    if (value.ends_with("m")) return {1, 0, 1, 1, 4};
    size_t digits = 0;
    while (digits < value.size() && std::isdigit(static_cast<unsigned char>(value[digits]))) digits++;
    const int number = digits ? std::stoi(value.substr(0, digits)) : 4;
    const int dots = static_cast<int>(std::count(value.begin(), value.end(), '.'));
    // The largest plain note value up to this number: 8 for the 12 of a triplet eighth.
    const int plain = number < 1 ? 1 : static_cast<int>(std::bit_floor(static_cast<unsigned>(number)));
    if (value.find('G') != std::string::npos) return {0, dots, 1, 1, plain};

    Duration result{Fraction(1, plain), dots, 1, 1, plain};
    Fraction extra = result.length / 2;
    for (int i = 0; i < dots; i++) {
        result.length += extra;
        extra = extra / 2;
    }
    if (number > 0 && number != plain) {
        const Fraction ratio(number, plain);
        result.actual = static_cast<int>(ratio.numerator());
        result.normal = static_cast<int>(ratio.denominator());
        result.length = result.length / ratio;
    }
    return result;
}

std::string Symbol::text() const { return rhythm + " " + pitch + " " + lift + " " + articulation + " " + slur + " " + position; }

Chord barRest(bool grand) {
    Chord result(grand ? 2 : 1, Symbol{"measureRest"});
    result.front().position = "upper";
    if (grand) result.back().position = "lower";
    return result;
}

bool hasLowerStaff(const std::vector<Symbol>& symbols) {
    return std::any_of(symbols.begin(), symbols.end(), [](const Symbol& s) { return s.isLower(); });
}

std::vector<std::vector<size_t>> chordIndices(const std::vector<Symbol>& symbols) {
    std::vector<std::vector<size_t>> chords;
    bool joins = false;
    for (size_t i = 0; i < symbols.size(); i++) {
        if (symbols[i].rhythm == "chord") joins = true;
        else if (joins && !chords.empty()) {
            chords.back().push_back(i);
            joins = false;
        } else chords.push_back({i});
    }
    return chords;
}

std::vector<Chord> toChords(const std::vector<Symbol>& symbols) {
    std::vector<Chord> chords;
    for (const auto& indices : chordIndices(symbols)) {
        auto& chord = chords.emplace_back();
        for (size_t i : indices) chord.push_back(symbols[i]);
    }
    return chords;
}

std::vector<Symbol> fromChords(const std::vector<Chord>& chords) {
    std::vector<Symbol> result;
    for (const auto& chord : chords) {
        for (size_t i = 0; i < chord.size(); i++) {
            if (i) result.push_back({"chord"});
            result.push_back(chord[i]);
        }
    }
    return result;
}

namespace {

/** The plain note value instead of a tuplet: note_12 becomes note_8. */
Symbol withoutTuplet(Symbol s) {
    if (!s.isTimed() || s.isMultiRest() || s.rhythm.size() < 6 || s.rhythm[4] != '_') return s;
    size_t end = 5;
    while (end < s.rhythm.size() && std::isdigit(static_cast<unsigned char>(s.rhythm[end]))) end++;
    if (end == 5) return s;
    int number = std::stoi(s.rhythm.substr(5, end - 5));
    if (number % 3 == 0) number = number / 3 * 2;
    else if (number % 5 == 0) number = number / 5 * 4;
    else if (number % 7 == 0) number = number / 7 * 4;
    s.rhythm = s.rhythm.substr(0, 5) + std::to_string(number) + s.rhythm.substr(end);
    return s;
}

Fraction lengthOf(const std::vector<Chord>& measure) {
    Fraction total;
    for (const auto& chord : measure) {
        Fraction shortest;
        for (const auto& s : chord) {
            const Fraction length = s.duration().length;
            if (length > Fraction(0) && (shortest == Fraction(0) || length < shortest)) shortest = length;
        }
        total += shortest;
    }
    return total;
}

/** The model sees too many tuplets. In bars that are too short, turns them into plain notes. */
void removeExtraTuplets(std::vector<Chord>& chords) {
    std::vector<std::vector<Chord>> measures(1);
    for (const auto& chord : chords) {
        measures.back().push_back(chord);
        if (!chord.empty() && chord[0].isBarline()) measures.emplace_back();
    }
    if (measures.back().empty()) measures.pop_back();
    if (measures.empty()) return;
    std::vector<Fraction> lengths;
    for (const auto& m : measures) lengths.push_back(lengthOf(m));
    auto sorted = lengths;
    std::sort(sorted.begin(), sorted.end());
    const Fraction typical = sorted[sorted.size() / 2];
    chords.clear();
    for (size_t i = 0; i < measures.size(); i++) {
        for (auto& chord : measures[i]) {
            if (lengths[i] < typical)
                for (auto& s : chord) s = withoutTuplet(s);
            chords.push_back(std::move(chord));
        }
    }
}

/** Without a clef for it at the start of the line, there is no lower staff. */
void keepLowerStaffOnlyWithClef(std::vector<Chord>& chords) {
    bool hasClef = false;
    size_t lineStart = 0;
    for (size_t i = 0; i < chords.size(); i++) {
        for (const auto& s : chords[i]) {
            if (s.rhythm != "newline") continue;
            hasClef = false;
            lineStart = i + 1;
        }
        for (auto& s : chords[i]) {
            if (hasClef || !s.isLower()) continue;
            if (i < lineStart + 5 && s.is("clef")) hasClef = true;
            else s.position = "upper" + s.position.substr(5);
        }
    }
}

void removeDoubleNotes(Chord& chord) {
    if (chord.size() <= 1 || !chord[0].isTimed()) return;
    std::set<std::string> seen;
    std::erase_if(chord, [&](const Symbol& s) { return !seen.insert(s.pitch + " " + s.position).second; });
}

void keepOnlyChanges(std::vector<Chord>& chords) {
    std::string clefs[2], key, time;
    const auto isRepeated = [](std::string& current, const std::string& next) { return std::exchange(current, next) == next; };
    for (auto& chord : chords) {
        std::vector<Symbol> kept;
        for (auto& s : chord) {
            if (s.is("clef") && isRepeated(clefs[s.isLower()], s.rhythm)) continue;
            if (s.is("keySignature") && isRepeated(key, s.rhythm)) continue;
            if (s.is("timeSignature") && isRepeated(time, s.rhythm)) continue;
            kept.push_back(std::move(s));
        }
        chord = std::move(kept);
    }
}

}  // namespace

std::vector<Symbol> withoutRepeatedSigns(const std::vector<Symbol>& symbols) {
    auto chords = toChords(symbols);
    keepOnlyChanges(chords);
    return fromChords(chords);
}

std::vector<Symbol> cleanUp(const std::vector<Symbol>& symbols) {
    auto chords = toChords(symbols);
    removeExtraTuplets(chords);
    keepLowerStaffOnlyWithClef(chords);
    for (auto& chord : chords) removeDoubleNotes(chord);
    keepOnlyChanges(chords);
    return restoreTriplets(fromChords(chords));
}

}  // namespace quavy
