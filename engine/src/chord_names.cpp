#include "chord_names.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <opencv2/imgproc.hpp>
#include <set>
#include <sstream>

#include "above.h"
#include "maths.h"
#include "text.h"

namespace quavy {
namespace {

/** Writes signs that can be printed in several ways in only one. */
std::string plain(std::string text) {
    static const std::vector<std::pair<std::string, std::string>> same{
        {"♭", "b"}, {"♯", "#"}, {"−", "-"}, {"–", "-"}, {"△", "^"}, {"Δ", "^"}, {"°", "o"}, {"º", "o"}, {"ø", "0"}, {"Ø", "0"},
        {"⁰", "0"}, {"¹", "1"}, {"²", "2"}, {"³", "3"}, {"⁴", "4"}, {"⁵", "5"}, {"⁶", "6"}, {"⁷", "7"}, {"⁸", "8"}, {"⁹", "9"}, {"⁺", "+"}, {"⁻", "-"}};
    for (const auto& [from, to] : same)
        for (size_t at; (at = text.find(from)) != std::string::npos;) text.replace(at, from.size(), to);
    std::erase_if(text, [](char c) { return c == '(' || c == ')' || c == ',' || c == ' '; });
    while (!text.empty() && (text.back() == '.' || text.back() == ':' || text.back() == ';')) text.pop_back();
    return text;
}

/** What can follow the root. The names on the right are those of MusicXML. */
std::optional<std::string> kindOf(const std::string& text) {
    static const std::map<std::string, std::string> kinds = [] {
        std::map<std::string, std::string> result;
        const auto add = [&](const char* kind, const char* names) {
            std::istringstream all(names);
            for (std::string name; all >> name;) result[name] = kind;
        };
        add("major", "maj M add9 add2");
        add("minor", "m mi min - madd9");
        add("dominant", "7 7b9 7-9 7#9 7b5 7#11 7b13 7alt");
        // A small flat is easily misread or missed.
        add("dominant", "769 79");
        add("major-seventh", "maj7 M7 ma7 Maj7 MAJ7 j7 ^7 ^ maj7#11");
        add("minor-seventh", "m7 mi7 min7 -7");
        add("half-diminished", "m7b5 m7-5 mi7b5 min7b5 -7b5 m765 m75 07");
        add("diminished", "dim o");
        add("diminished-seventh", "dim7 o7");
        add("augmented", "aug + #5");
        add("augmented-seventh", "aug7 +7 7+ 7#5");
        add("suspended-fourth", "sus sus4 7sus 7sus4 9sus4");
        add("suspended-second", "sus2");
        add("major-sixth", "6 69 6/9");
        add("minor-sixth", "m6 mi6 min6");
        add("dominant-ninth", "9");
        add("major-ninth", "maj9 M9 ma9");
        add("minor-ninth", "m9 mi9 min9");
        add("dominant-11th", "11");
        add("minor-11th", "m11");
        add("dominant-13th", "13");
        add("major-13th", "maj13");
        add("minor-13th", "m13");
        add("major-minor", "mmaj7 mM7 m^7");
        add("power", "5");
        // These are for the fingers of a pianist, and only close to the letter.
        add("major", "1 2 3 4 8");
        return result;
    }();
    if (text.empty()) return "major";
    const auto found = kinds.find(text);
    if (found == kinds.end()) return std::nullopt;
    return found->second;
}

/** Reads a letter with its sign from the start of a text, and removes it there. */
std::optional<ChordName::Tone> takeTone(std::string& text) {
    if (text.empty() || text[0] < 'A' || text[0] > 'H') return std::nullopt;
    ChordName::Tone tone{text[0], 0};
    if (text.size() > 1 && (text[1] == 'b' || text[1] == '#')) tone.second = text[1] == 'b' ? -1 : 1;
    text.erase(0, tone.second ? 2 : 1);
    return tone;
}

double middleOf(const FoundText& f) { return (f.corners[0].y + f.corners[2].y) / 2; }
double heightOf(const FoundText& f) { return f.corners[3].y - f.corners[0].y; }

int lettersIn(const std::string& text) {
    return static_cast<int>(std::count_if(text.begin(), text.end(), [](unsigned char c) { return std::isalpha(c) || c >= 0x80; }));
}

struct Word {
    ChordName name;
    double x;
};

/** The names in one line of text. Empty if anything else is in it, apart from numbers for the fingers. */
std::vector<Word> namesIn(const FoundText& found) {
    std::vector<Word> result;
    std::istringstream words(found.text);
    size_t i = 0;
    for (std::string word; words >> word; i++) {
        if (std::all_of(word.begin(), word.end(), [](unsigned char c) { return std::isdigit(c) || std::ispunct(c); })) continue;
        const auto name = parseChordName(word);
        if (!name || i >= found.words.size()) return {};
        const auto& c = found.corners;
        result.push_back({*name, c[0].x + (c[1].x - c[0].x) * std::clamp(found.words[i], 0.0, 1.0)});
    }
    return result;
}

}  // namespace

std::optional<ChordName> parseChordName(const std::string& printed) {
    std::string text = plain(printed);
    if (text == "N.C" || text == "NC") return ChordName{{'C', 0}, "none", "N.C.", std::nullopt};
    const auto root = takeTone(text);
    if (!root) return std::nullopt;
    std::optional<ChordName::Tone> bass;
    if (const auto slash = text.rfind('/'); slash != std::string::npos && text.substr(slash) != "/9") {
        std::string rest = text.substr(slash + 1);
        bass = takeTone(rest);
        if (!bass || !rest.empty()) return std::nullopt;
        text.erase(slash);
    }
    const auto kind = kindOf(text);
    if (!kind) return std::nullopt;
    if (text.size() == 1 && std::string("12348").find(text) != std::string::npos) text.clear();
    if (*kind == "half-diminished") text = "m7b5";
    if (text == "769" || text == "79") text = "7b9";
    return ChordName{*root, *kind, text, bass};
}

namespace {

/** Adds the names that can be read at one size, in pixels per space of the staff. */
void addNames(std::vector<std::vector<PrintedChord>>& result, const ModelLoader& load, const cv::Mat& page, const std::vector<System>& systems, double size) {
    // High notes push the names up, but rarely further than this, in spaces of the staff.
    constexpr double most = 8, largest = 4;
    // It needs memory for every pixel, so it gets the enlarged strip in pieces. They overlap by more than the longest name.
    constexpr int pieceWidth = 1600;
    constexpr double overlap = 7;
    // Handwriting and stains are read with less confidence than print.
    constexpr double certain = 0.9;

    struct Piece {
        size_t system;
        double left, scale;
        bool isFirst, isLast;
    };
    std::vector<Piece> pieces;
    std::vector<cv::Mat> pictures;
    std::vector<double> levels(systems.size());
    for (size_t i = 0; i < systems.size(); i++) {
        const Staff& staff = systems[i].staves.front();
        const double unit = staff.unit;
        double room = most * unit;
        if (i > 0) {
            const auto above = lineAlong(systems[i - 1].staves.back(), page.cols, false), here = lineAlong(staff, page.cols, true);
            std::vector<double> gaps;
            for (size_t x = 0; x < here.size(); x++) gaps.push_back(here[x] - above[x]);
            room = std::min(room, median(gaps));
        }
        const Strip strip = cutAbove(page, staff, static_cast<int>(room + unit));
        if (strip.image.empty()) continue;
        levels[i] = strip.level;
        const int start = std::max(0, static_cast<int>(staff.minX - 2 * unit)), stop = std::min(page.cols, static_cast<int>(staff.maxX + 2 * unit));
        const double scale = std::clamp(size / unit, 1.0, largest);
        const int width = static_cast<int>(pieceWidth / scale), step = std::max(1, width - static_cast<int>(overlap * unit));
        for (int left = start; left < stop; left += step) {
            const int right = std::min(stop, left + width);
            cv::resize(strip.image.colRange(left, right), pictures.emplace_back(), {}, scale, scale, cv::INTER_CUBIC);
            pieces.push_back({i, static_cast<double>(left), scale, left == start, right == stop});
            if (right == stop) break;
        }
    }
    const auto texts = readTexts(load, pictures);

    // Put together again, in the coordinates of the page's columns and the strip's rows.
    std::vector<std::vector<FoundText>> strips(systems.size());
    for (size_t p = 0; p < pieces.size(); p++) {
        const auto& [system, left, scale, isFirst, isLast] = pieces[p];
        for (FoundText f : texts[p]) {
            // A word that was cut in two is whole in the next piece.
            const bool isCut = (!isFirst && f.corners[0].x < 3) || (!isLast && f.corners[1].x > static_cast<float>(pictures[p].cols - 4));
            if (isCut) continue;
            for (auto& c : f.corners) c = {static_cast<float>(c.x / scale + left), static_cast<float>(c.y / scale)};
            auto& all = strips[system];
            const auto isSame = [&](const FoundText& o) { return std::abs(middleOf(o) - middleOf(f)) < heightOf(f) / 2 && o.corners[0].x < f.corners[1].x && o.corners[1].x > f.corners[0].x; };
            if (std::none_of(all.begin(), all.end(), isSame)) all.push_back(std::move(f));
        }
    }

    for (size_t i = 0; i < systems.size(); i++) {
        const auto& found = strips[i];
        auto& names = result[i];
        const Staff& staff = systems[i].staves.front();
        const double unit = staff.unit;
        for (const auto& f : found) {
            const double height = heightOf(f);
            if (f.confidence < certain || height > 3 * unit || height < 0.5 * unit || middleOf(f) > levels[i]) continue;
            // Words such as "A" also stand in lyrics and headings, but then with other words next to them.
            int others = 0, same = 0;
            for (const auto& o : found) {
                if (std::abs(middleOf(o) - middleOf(f)) > 0.7 * unit || o.confidence < 0.5) continue;
                if (!namesIn(o).empty()) same++;
                else if (lettersIn(o.text) > 1) others++;
            }
            if (others > same) continue;
            for (const auto& [name, x] : namesIn(f)) {
                const bool isOutside = x < staff.minX - 0.5 * unit || x > staff.maxX + 0.5 * unit;
                const bool isKnown = std::any_of(names.begin(), names.end(), [&](const PrintedChord& c) { return std::abs(c.x - x) < unit; });
                if (!isOutside && !isKnown) names.push_back({name, x, unit, 0});
            }
        }
    }
}

}  // namespace

std::vector<std::vector<PrintedChord>> readChordNames(const ModelLoader& load, const cv::Mat& page, const std::vector<System>& systems) {
    std::vector<std::vector<PrintedChord>> result(systems.size());
    // The model finds single letters best at these sizes. Each misses a few that the other one finds.
    addNames(result, load, page, systems, 75);
    // Most pages have no names at all.
    if (std::all_of(result.begin(), result.end(), [](const auto& row) { return row.empty(); })) return result;
    addNames(result, load, page, systems, 55);
    for (auto& row : result) sortBy(row, [](const PrintedChord& c) { return c.x; });
    return result;
}

void checkChordNames(std::vector<PrintedChord>& names) {
    std::set<char> letters;
    bool isPlain = true;
    for (const auto& [name, x, unit, system] : names) {
        letters.insert(name.root.first);
        isPlain &= name.text.empty() && !name.root.second && !name.bass;
    }
    // Letters such as A, B and C also mark the sections of a piece.
    const bool areSections = isPlain && !letters.empty() && *letters.begin() == 'A' && *letters.rbegin() - 'A' + 1 == static_cast<int>(letters.size());
    if (names.size() < 2 || areSections) {
        names.clear();
        return;
    }
    const auto hasH = [](const PrintedChord& p) { return p.name.root.first == 'H' || (p.name.bass && p.name.bass->first == 'H'); };
    if (std::none_of(names.begin(), names.end(), hasH)) return;
    const auto translate = [](ChordName::Tone& tone) {
        if (tone.first == 'B' && !tone.second) tone.second = -1;
        else if (tone.first == 'H') tone.first = 'B';
    };
    for (auto& [name, x, unit, system] : names) {
        translate(name.root);
        if (name.bass) translate(*name.bass);
    }
}

}  // namespace quavy
