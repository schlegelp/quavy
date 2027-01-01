#include "chord_names.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <opencv2/imgproc.hpp>
#include <set>
#include <sstream>

#include "strip.h"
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

double middleOf(const Corners& c) { return (c[0].y + c[2].y) / 2; }
double heightOf(const Corners& c) { return c[3].y - c[0].y; }

struct Word {
    ChordName name;
    double x;
    bool isNumbered;
};

/** The names in one line of text. Empty if anything else is in it, apart from numbers for the fingers. */
std::vector<Word> namesIn(const FoundText& found) {
    std::vector<Word> result;
    /** The last name as it is printed, or "N." until its other half comes. */
    std::string last;
    double x = 0, before = 0;
    for (auto [at, word] : wordsOf(found.text)) {
        const double place = found.places[at], distance = (place - before) * static_cast<double>(found.text.size());
        before = place;
        if (std::all_of(word.begin(), word.end(), [](unsigned char c) { return std::isdigit(c) || std::ispunct(c); })) continue;
        const auto& c = found.corners;
        const double here = c[0].x + (c[1].x - c[0].x) * std::clamp(place, 0.0, 1.0);
        if (last == "N.") word = last + word;
        else x = here;
        if (word == "N.") {
            last = word;
            continue;
        }
        if (const auto name = parseChordName(word)) {
            result.push_back({*name, x, word.size() > 1 && std::all_of(word.begin() + 1, word.end(), [](unsigned char d) { return std::isdigit(d); })});
            last = word;
            continue;
        }
        // Some print has a little room within a name, such as "C7 (b9)". But "dim." means to play softer.
        const double letters = static_cast<double>(last.size()) + 2.5;
        last += word;
        const auto whole = result.empty() || distance > letters || word == "dim." ? std::nullopt : parseChordName(last);
        if (!whole || whole->root != result.back().name.root) return {};
        result.back().name = *whole;
        result.back().isNumbered = false;
    }
    return last == "N." ? std::vector<Word>{} : result;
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
    // These numbers are for the fingers of a pianist, and only close to the letter.
    if (text.size() == 1 && std::string("12348").find(text) != std::string::npos) text.clear();
    // A small flat is easily misread or missed.
    if (text == "769" || text == "79") text = "7b9";
    const auto kind = kindOf(text);
    if (!kind) return std::nullopt;
    if (*kind == "half-diminished") text = "m7b5";
    return ChordName{*root, *kind, text, bass};
}

namespace {

/** Adds the names that can be read at one size, in pixels per space of the staff. "isThorough" also reads long lines of text that were cut in two. */
void addNames(std::vector<std::vector<PrintedChord>>& result, TextReader& reader, const cv::Mat& page, const std::vector<System>& systems, double size, bool isThorough) {
    // High notes and the diagrams for guitar or ukulele push the names up, but rarely further than this, in spaces of the staff.
    constexpr double most = 13, largest = 4;
    // It needs memory for every pixel, so it gets the enlarged strip in pieces. They overlap by more than most names.
    constexpr int pieceWidth = 1600;
    constexpr double overlap = 7;
    // Handwriting and stains are read with less confidence than print.
    constexpr double certain = 0.9;

    /** What is above one system. The numbers are columns of the page. */
    struct Row {
        Strip strip;
        double scale = 1;
        int start = 0, stop = 0, width = 0, step = 1;
    };
    struct Piece {
        size_t system;
        int left;
    };
    std::vector<Row> rows;
    std::vector<Piece> all;
    for (size_t i = 0; i < systems.size(); i++) {
        const Staff& staff = systems[i].staves.front();
        const double unit = staff.unit;
        double room = most * unit;
        if (i > 0) room = std::min(room, roomBetween(systems[i - 1].staves.back(), staff, page.cols));
        Row& row = rows.emplace_back();
        row.strip = cutAbove(page, staff, static_cast<int>(room + unit));
        if (row.strip.image.empty()) continue;
        row.start = std::max(0, static_cast<int>(staff.minX - 2 * unit));
        row.stop = std::min(page.cols, static_cast<int>(staff.maxX + 2 * unit));
        row.scale = std::clamp(size / unit, 1.0, largest);
        row.width = static_cast<int>(pieceWidth / row.scale);
        row.step = std::max(1, row.width - static_cast<int>(overlap * unit));
        for (int left = row.start; left < row.stop; left += row.step) {
            all.push_back({i, left});
            if (left + row.width >= row.stop) break;
        }
    }

    // Put together again, in the coordinates of the page's columns and the strip's rows.
    std::vector<std::vector<FoundText>> strips(systems.size());
    /** Returns new pieces for lines that are whole in none of these. */
    const auto readPieces = [&](const std::vector<Piece>& pieces) {
        std::vector<Piece> missed;
        std::vector<cv::Mat> pictures;
        for (const auto& [system, left] : pieces) {
            const Row& row = rows[system];
            cv::resize(row.strip.image.colRange(left, std::min(row.stop, left + row.width)), pictures.emplace_back(), {}, row.scale, row.scale, cv::INTER_CUBIC);
        }
        const auto onStrip = [&](size_t p, Corners corners) {
            const double scale = rows[pieces[p].system].scale;
            for (auto& c : corners) c = {static_cast<float>(c.x / scale + pieces[p].left), static_cast<float>(c.y / scale)};
            return corners;
        };
        const auto isNew = [&](size_t p, const Corners& corners) {
            const auto [system, left] = pieces[p];
            const Row& row = rows[system];
            // A line that was cut in two is whole in the next piece, unless it is long.
            if (left > row.start && corners[0].x < 3) return false;
            const Corners own = onStrip(p, corners);
            if (left + row.width < row.stop && corners[1].x > static_cast<float>(pictures[p].cols - 4)) {
                if (own[0].x <= static_cast<float>(left + row.step)) missed.push_back({system, std::max(row.start, static_cast<int>(own[0].x - systems[system].staves.front().unit))});
                return false;
            }
            return std::none_of(strips[system].begin(), strips[system].end(), [&](const FoundText& o) { return std::abs(middleOf(o.corners) - middleOf(own)) < heightOf(own) / 2 && o.corners[0].x < own[1].x && o.corners[1].x > own[0].x; });
        };
        reader.read(pictures, isNew, [&](size_t p, FoundText found) {
            found.corners = onStrip(p, found.corners);
            strips[pieces[p].system].push_back(std::move(found));
        });
        return missed;
    };
    if (const auto missed = readPieces(all); isThorough && !missed.empty()) readPieces(missed);

    for (size_t i = 0; i < systems.size(); i++) {
        auto& found = strips[i];
        // The letter of a section can stand above a chord. The name closest to the staff comes first.
        sortBy(found, [](const FoundText& f) { return -middleOf(f.corners); });
        auto& names = result[i];
        const Staff& staff = systems[i].staves.front();
        const double unit = staff.unit;
        for (const auto& f : found) {
            const double height = heightOf(f.corners);
            if (f.confidence < certain || height > 3.7 * unit || height < 0.5 * unit || middleOf(f.corners) > rows[i].strip.level) continue;
            // Words such as "A" also stand in lyrics and headings, but then with other words next to them.
            int others = 0, same = 0;
            for (const auto& o : found) {
                if (std::abs(middleOf(o.corners) - middleOf(f.corners)) > 0.7 * unit || o.confidence < 0.5) continue;
                if (!namesIn(o).empty()) same++;
                else if (lettersIn(o.text) > 1) others++;
            }
            if (others > same) continue;
            for (const auto& [name, x, isNumbered] : namesIn(f)) {
                const bool isOutside = x < staff.minX - 0.5 * unit || x > staff.maxX + 0.5 * unit;
                const bool isKnown = std::any_of(names.begin(), names.end(), [&](const PrintedChord& c) { return std::abs(c.x - x) < unit; });
                if (!isOutside && !isKnown) names.push_back({name, x, unit, staff.minX, staff.maxX, isNumbered});
            }
        }
    }
}

}  // namespace

std::vector<std::vector<PrintedChord>> readChordNames(TextReader& reader, const cv::Mat& page, const std::vector<System>& systems) {
    std::vector<std::vector<PrintedChord>> result(systems.size());
    // The model finds single letters best at these sizes. Each misses a few that the other one finds.
    addNames(result, reader, page, systems, 75, false);
    // Most pages have no names at all.
    if (std::all_of(result.begin(), result.end(), [](const auto& row) { return row.empty(); })) return result;
    addNames(result, reader, page, systems, 55, true);
    for (auto& row : result) sortBy(row, [](const PrintedChord& c) { return c.x; });
    return result;
}

void checkChordNames(std::vector<PrintedChord>& names) {
    // Letters such as A, B and C also mark the sections of a piece. Often, they stand above the clef.
    const auto isLetter = [](const PrintedChord& p) { return p.name.kind == "major" && p.name.text.empty() && !p.name.root.second && !p.name.bass; };
    std::set<char> letters;
    for (const auto& p : names) letters.insert(p.name.root.first);
    if (!letters.empty() && *letters.begin() == 'A' && *letters.rbegin() - 'A' + 1 == static_cast<int>(letters.size()) && std::all_of(names.begin(), names.end(), isLetter)) names.clear();
    std::vector<size_t> sections;
    // The name for the first note follows closely.
    for (size_t i = 0; i + 1 < names.size(); i++)
        if (names[i + 1].system == names[i].system && names[i + 1].x < names[i].x + 10 * names[i].unit && isLetter(names[i]) && names[i].x < names[i].left + 2.5 * names[i].unit && names[i].name.root.first == static_cast<char>('A' + sections.size())) sections.push_back(i);
    if (sections.size() > 1)
        for (auto i = sections.rbegin(); i != sections.rend(); ++i) names.erase(names.begin() + static_cast<std::ptrdiff_t>(*i));

    // On a guitar, "C5" can also mean to press down all strings at the fifth fret. There is no chord "C3".
    std::set<std::string> numbers;
    for (const auto& p : names) numbers.insert(p.name.text);
    const auto canBeFret = [](const PrintedChord& p) { return p.isNumbered && p.name.root == ChordName::Tone{'C', 0}; };
    if (std::all_of(names.begin(), names.end(), canBeFret) && (numbers.size() > 1 || numbers.contains(""))) names.clear();
    if (names.size() < 2) names.clear();

    std::vector<ChordName*> all;
    for (auto& p : names) all.push_back(&p.name);
    translateGermanNames(all);
}

void translateGermanNames(const std::vector<ChordName*>& names) {
    // In German, H is B, and B is B flat. But one plain H can be a letter that was read wrong, and some write "Bb" to be clear.
    const auto isLetter = [](const ChordName* n) { return n->kind == "major" && n->text.empty() && !n->root.second && !n->bass; };
    const auto hasH = [](const ChordName* n) { return n->root.first == 'H' || (n->bass && n->bass->first == 'H'); };
    const bool isGerman = std::count_if(names.begin(), names.end(), hasH) > 1 || std::any_of(names.begin(), names.end(), [&](const ChordName* n) { return hasH(n) && !isLetter(n); });
    const bool hasFlat = std::any_of(names.begin(), names.end(), [](const ChordName* n) { return n->root == ChordName::Tone{'B', -1}; });
    const auto translate = [&](ChordName::Tone& tone) {
        if (tone.first == 'H') tone.first = 'B';
        else if (tone == ChordName::Tone{'B', 0} && isGerman && !hasFlat) tone.second = -1;
    };
    for (ChordName* n : names) {
        translate(n->root);
        if (n->bass) translate(*n->bass);
    }
}

}  // namespace quavy
