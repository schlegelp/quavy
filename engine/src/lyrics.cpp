#include "lyrics.h"

#include <algorithm>
#include <cmath>
#include <memory>
#include <opencv2/imgproc.hpp>
#include <set>

#include "chord_names.h"
#include "maths.h"
#include "repair.h"
#include "strip.h"

namespace quavy {
namespace {

/** What is below one staff. */
struct Row {
    Strip strip;
    double unit = 1;
    /** As in Syllable. */
    int staffNumber = 0, hand = 1;
    /** The columns of the page with the staff. */
    int start = 0, stop = 0;
    /** The last staff of a system. The names of chords for the next one can stand there too. */
    bool isLast = false;
};

struct Word {
    std::string text;
    /** The middles of the first and the last letter, and of the line of text. In pixels of the strip. */
    double left = 0, right = 0, y = 0;
    bool goesOn = false;
};

using Line = std::vector<Word>;

/** A staff of five lines. */
struct Single {
    std::shared_ptr<const Staff> staff;
    int number, hand;
};

/** The spaces below staves in which there can be words: between two staves of a system, or below a single one. */
std::vector<Row> rowsOf(const cv::Mat& page, const std::vector<System>& systems) {
    // Three verses fit into this, in spaces of the staff.
    constexpr double most = 14;
    std::vector<std::vector<Single>> singles;
    int number = 0;
    for (const auto& system : systems) {
        auto& all = singles.emplace_back();
        for (const auto& staff : system.staves) {
            const auto hands = staff.grand ? split(staff) : std::vector{std::make_shared<const Staff>(staff)};
            for (size_t h = 0; h < hands.size(); h++) all.push_back({hands[h], number, static_cast<int>(h) + 1});
            number++;
        }
    }
    std::vector<Row> rows;
    for (size_t s = 0; s < singles.size(); s++) {
        for (size_t i = 0; i < singles[s].size(); i++) {
            const Staff& staff = *singles[s][i].staff;
            const bool isLast = i + 1 == singles[s].size();
            if (isLast && i > 0) continue;
            const Staff* next = !isLast ? singles[s][i + 1].staff.get() : s + 1 < singles.size() && !singles[s + 1].empty() ? singles[s + 1].front().staff.get() : nullptr;
            const double unit = staff.unit, room = next ? std::min(most * unit, roomBetween(staff, *next, page.cols)) : most * unit;
            if (room < 3 * unit) continue;
            Row row{cutBelow(page, staff, static_cast<int>(room + unit)), unit, singles[s][i].number, singles[s][i].hand};
            if (row.strip.image.empty()) continue;
            row.start = std::max(0, static_cast<int>(staff.minX - unit));
            row.stop = std::min(page.cols, static_cast<int>(staff.maxX + unit));
            row.isLast = isLast;
            rows.push_back(std::move(row));
        }
    }
    return rows;
}

/** The model also knows Chinese, and sees its characters in some chords of notes. */
bool isLatin(const std::string& text) {
    for (size_t i = 0; i < text.size(); i++) {
        const auto c = static_cast<unsigned char>(text[i]);
        // Three bytes, except for quotation marks and the like, and for letters with two accents.
        if (c >= 0xE0 && !(c == 0xE2 && static_cast<unsigned char>(text[i + 1]) == 0x80) && !(c == 0xE1 && static_cast<unsigned char>(text[i + 1]) >= 0xB8)) return false;
        if (c >= 0xCD && c < 0xE0) return false;
    }
    return true;
}

/** Instructions for playing also stand below a staff. Some of them can be words of a song too. */
enum class Meaning { Word, Either, Instruction };

/** Only the letters, as small ones. */
std::string plain(const std::string& text) {
    std::string result;
    for (char c : text)
        if (isLetter(static_cast<unsigned char>(c))) result += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return result;
}

Meaning meaningOf(const std::string& text) {
    static const std::set<std::string> sure{"p", "pp", "ppp", "mp", "mf", "f", "ff", "fff", "fp", "sf", "sfz", "sfp", "fz", "rf", "rfz", "cresc", "decresc", "rit", "ritard", "rall", "accel", "tr", "ped", "legato", "leggiero", "espr", "stacc", "lh", "rh"};
    static const std::set<std::string> either{"dim", "ten", "dolce", "simile", "sim", "cantabile", "sonoro", "marcato", "instrumental", "tempo", "rubato", "poco", "sempre", "subito", "intro", "verse", "chorus", "bridge", "interlude", "outro", "coda"};
    const std::string word = plain(text);
    return sure.contains(word) ? Meaning::Instruction : either.contains(word) ? Meaning::Either : Meaning::Word;
}

/** Removes long instructions, also if they are printed in pieces, as in "cre - scen - do". */
void removeLongInstructions(Line& line) {
    static const std::set<std::string> names{"crescendo", "decrescendo", "diminuendo", "ritardando", "ritenuto", "rallentando", "accelerando", "espressivo", "smorzando", "morendo", "calando", "sostenuto", "leggero", "staccato", "sforzando", "tocoda", "dsalcoda", "dcalcoda", "dsalfine", "dcalfine", "seeadditionallyrics"};
    for (auto first = line.begin(); first != line.end();) {
        std::string text;
        const auto last = std::find_if(first, first + std::min<std::ptrdiff_t>(5, line.end() - first), [&](const Word& w) { return names.contains(text += plain(w.text)); });
        first = names.contains(text) ? line.erase(first, last + 1) : first + 1;
    }
}

/** Whether this is the small print at the foot of a page. */
bool isSmallPrint(const Line& line) {
    static const std::set<std::string> signs{"copyright", "copyrighted", "reserved", "publishing", "publishers", "publications", "edition", "verlag"};
    return std::any_of(line.begin(), line.end(), [](const Word& w) { return signs.contains(plain(w.text)); });
}

/** Cuts a line of text into syllables. Everything that is no word is left out. "start" is the column of the strip where the picture begins. */
void addWords(Line& to, const FoundText& found, double scale, int start) {
    const auto& c = found.corners;
    const double left = start + c[0].x / scale, width = (c[1].x - c[0].x) / scale, middle = (c[0].y + c[3].y) / 2 / scale, slope = (c[1].y - c[0].y) / std::max(1.f, c[1].x - c[0].x);
    std::string text = found.text;
    // As many bytes, so that the places stay right.
    for (const char* dash : {"–", "—", "−"})
        for (size_t at; (at = text.find(dash)) != std::string::npos;) text.replace(at, 3, " - ");
    for (const auto& [at, whole] : wordsOf(text, " -_")) {
        // The number of a verse.
        const size_t first = std::min(whole.find_first_not_of("0123456789.,"), whole.size()), end = at + whole.size();
        const std::string word = whole.substr(first);
        if (std::none_of(word.begin(), word.end(), isLetter) || std::any_of(word.begin(), word.end(), [](unsigned char b) { return std::isdigit(b); }) || !isLatin(word)) continue;
        const double from = left + width * found.places[at + first], until = left + width * found.places[end - 1];
        const size_t next = text.find_first_not_of(' ', end);
        to.push_back({word, from, until, middle + slope * ((from + until) / 2 - left), next != std::string::npos && text[next] == '-'});
    }
}

/** The lines of text below a staff. On a curled page they can drift up or down, so each word is compared with the one before it. */
std::vector<Line> linesOf(Line words, double unit) {
    sortBy(words, [](const Word& w) { return w.left; });
    std::vector<Line> lines;
    for (auto& word : words) {
        const auto distance = [&](const Line& line) { return std::abs(line.back().y - word.y); };
        const auto closest = std::min_element(lines.begin(), lines.end(), [&](const Line& a, const Line& b) { return distance(a) < distance(b); });
        if (closest == lines.end() || distance(*closest) > unit) lines.push_back({std::move(word)});
        // Two boxes can have the same letters at their ends.
        else if (word.left >= closest->back().right + 0.5 * unit) closest->push_back(std::move(word));
        else if (word.text.size() > closest->back().text.size()) closest->back() = std::move(word);
    }
    return lines;
}

/** Fills gaps in the lines with words from another reading. */
void addMissing(std::vector<Line>& lines, const Line& more, double unit) {
    for (const Word& word : more) {
        for (Line& line : lines) {
            const auto next = std::find_if(line.begin(), line.end(), [&](const Word& w) { return w.right > word.left - 0.5 * unit; });
            const Word& near = next == line.end() ? line.back() : *next;
            if (std::abs(near.y - word.y) > 0.8 * unit) continue;
            if (next == line.end() || next->left > word.right + 0.5 * unit) line.insert(next, word);
            break;
        }
    }
}

/** Some small letters look like large ones, so that "so" is read as "SO". */
void fixCase(Line& line) {
    const auto isAlike = [](const std::string& text) { return text.size() > 1 && text.find_first_not_of("COSUVWXZ") == std::string::npos; };
    const auto isLarge = [](const std::string& text) { return text.size() > 1 && std::none_of(text.begin(), text.end(), [](char c) { return std::islower(static_cast<unsigned char>(c)); }); };
    // Some songs are printed in large letters only.
    if (2 * std::count_if(line.begin(), line.end(), [&](const Word& w) { return isLarge(w.text); }) > static_cast<std::ptrdiff_t>(line.size())) return;
    for (size_t i = 0; i < line.size(); i++) {
        std::string letters = line[i].text;
        while (!letters.empty() && std::ispunct(static_cast<unsigned char>(letters.back()))) letters.pop_back();
        if (!isAlike(letters)) continue;
        const bool isStart = i == 0 || std::string(".!?").find(line[i - 1].text.back()) != std::string::npos;
        for (size_t k = isStart ? 1 : 0; k < letters.size(); k++) line[i].text[k] = static_cast<char>(std::tolower(static_cast<unsigned char>(line[i].text[k])));
    }
}

/** Whether there is a short dash at this height, somewhere between two columns. A long line below the letters means something else. */
bool hasDash(const cv::Mat& strip, double from, double to, double y, double unit) {
    const cv::Rect box = cv::Rect(cv::Point(static_cast<int>(from), static_cast<int>(y - 0.9 * unit)), cv::Point(static_cast<int>(to), static_cast<int>(y + 1.1 * unit))) & cv::Rect(0, 0, strip.cols, strip.rows);
    if (to - from < 3 || box.empty()) return false;
    cv::Mat labels, stats, centres;
    const int count = cv::connectedComponentsWithStats(strip(box) < 150, labels, stats, centres);
    for (int i = 1; i < count; i++) {
        const double width = stats.at<int>(i, cv::CC_STAT_WIDTH) / unit, height = stats.at<int>(i, cv::CC_STAT_HEIGHT) / unit, middle = (box.y + centres.at<double>(i, 1) - y) / unit;
        if (width >= 0.25 && width <= 0.9 && height <= 0.35 && width > 1.5 * height && middle > -0.35 && middle < 0.3) return true;
    }
    return false;
}

void findHyphens(Line& line, const Row& row) {
    const double unit = row.unit;
    for (size_t i = 0; i < line.size(); i++) {
        const double start = line[i].right + 0.45 * unit, end = i + 1 < line.size() ? line[i + 1].left - 0.3 * unit : std::min<double>(row.stop, start + 8 * unit);
        // No word goes on after a comma or a full stop.
        const bool isEnd = std::string(",.!?;:").find(line[i].text.back()) != std::string::npos;
        line[i].goesOn = !isEnd && (line[i].goesOn || hasDash(row.strip.image, start, end, line[i].y, unit));
    }
}

/** Leaves out what is no lyrics. The hyphens must be known. */
void keepLyrics(std::vector<Line>& lines, const Row& row) {
    // Everything below its first line belongs to it.
    double foot = 1e9;
    for (const Line& line : lines)
        if (isSmallPrint(line)) foot = std::min(foot, line.front().y - row.unit);
    std::erase_if(lines, [&](Line& line) {
        if (line.front().y > foot) return true;
        removeLongInstructions(line);
        // By their letters, because of "a tempo" and "ten years".
        size_t all = 0, instructed = 0;
        std::vector<Meaning> meanings;
        for (size_t i = 0; i < line.size(); i++) {
            // The end of a word, as in "Spi-rit".
            const bool isEnd = i > 0 && line[i - 1].goesOn && meanings[i - 1] == Meaning::Word;
            meanings.push_back(isEnd ? Meaning::Word : meaningOf(line[i].text));
            const size_t letters = plain(line[i].text).size();
            all += letters;
            if (meanings[i] != Meaning::Word) instructed += letters;
        }
        const auto least = 2 * instructed >= all ? Meaning::Either : Meaning::Instruction;
        for (size_t i = line.size(); i-- > 0;)
            if (meanings[i] >= least) line.erase(line.begin() + static_cast<std::ptrdiff_t>(i));
        // Notes can look like this.
        if (line.size() == 1 && plain(line.front().text) == "ho") line.clear();
        const auto chords = std::count_if(line.begin(), line.end(), [](const Word& w) { return parseChordName(w.text).has_value(); });
        // Stains and noteheads look like single letters.
        size_t letters = 0;
        for (const Word& w : line) letters += w.text.size();
        return letters < 2 || (row.isLast && 2 * chords > static_cast<std::ptrdiff_t>(line.size()));
    });
}

/** A part of a line without large gaps. */
struct Stretch {
    Line words;
    /** Its middle, in spaces of the staff. */
    double y = 0;
    int verse = 1;
};

/** From top to bottom. */
std::vector<Stretch> stretchesOf(const std::vector<Line>& lines, const Row& row) {
    std::vector<Stretch> result;
    for (const Line& line : lines) {
        for (size_t i = 0; i < line.size(); i++) {
            if (i == 0 || line[i].left - line[i - 1].right > 8 * row.unit) result.emplace_back();
            Stretch& s = result.back();
            s.words.push_back(line[i]);
            s.y += (line[i].y / row.unit - s.y) / static_cast<double>(s.words.size());
        }
    }
    sortBy(result, [](const Stretch& s) { return s.y; });
    return result;
}

void numberVerses(std::vector<Stretch>& stretches) {
    const auto above = [&](const Stretch& s) {
        const Stretch* closest = nullptr;
        for (const auto& o : stretches)
            if (o.y < s.y && o.words.front().left < s.words.back().right && o.words.back().right > s.words.front().left) closest = &o;
        return closest;
    };
    /** Where the first verse is, and how far the next ones are apart. */
    double top = 1e9;
    std::vector<double> steps;
    for (const auto& s : stretches) {
        if (const auto* o = above(s)) {
            top = std::min(top, o->y);
            steps.push_back(s.y - o->y);
        }
    }
    // Counted from the one above, which comes first here. Where the first verse has no words, the second one keeps its height. Words for both can stand between them.
    for (auto& s : stretches) {
        if (const auto* o = above(s)) s.verse = o->verse + 1;
        else if (!steps.empty()) s.verse = 1 + std::max(0, static_cast<int>(std::lround((s.y - top) / median(steps) - 0.2)));
    }
}

/** For each row. "size" is in pixels for each space of the staff. */
std::vector<Line> readWords(TextReader& reader, const std::vector<Row>& rows, double size) {
    constexpr double certain = 0.8;
    std::vector<cv::Mat> pictures;
    std::vector<double> scales;
    for (const auto& row : rows) {
        scales.push_back(std::clamp(size / row.unit, 1.0, 4.0));
        cv::resize(row.strip.image.colRange(row.start, row.stop), pictures.emplace_back(), {}, scales.back(), scales.back(), cv::INTER_CUBIC);
    }
    const auto isWanted = [&](size_t i, const Corners& c) {
        const double height = (c[3].y - c[0].y) / scales[i] / rows[i].unit;
        return height > 0.8 && height < 4;
    };
    std::vector<Line> words(rows.size());
    reader.read(pictures, isWanted, [&](size_t i, const FoundText& found) {
        if (found.confidence >= certain) addWords(words[i], found, scales[i], rows[i].start);
    });
    return words;
}

}  // namespace

std::vector<Syllable> readLyrics(TextReader& reader, const cv::Mat& page, const std::vector<System>& systems) {
    const auto rows = rowsOf(page, systems);
    const auto words = readWords(reader, rows, 30);
    size_t count = 0;
    for (const auto& all : words) count += all.size();
    // Each size misses a few short words that the other one finds. Most pages have no lyrics at all.
    const auto more = count < 4 ? std::vector<Line>(rows.size()) : readWords(reader, rows, 22);

    std::vector<Syllable> result;
    for (size_t r = 0; r < rows.size(); r++) {
        const Row& row = rows[r];
        auto lines = linesOf(words[r], row.unit);
        addMissing(lines, more[r], row.unit);
        for (Line& line : lines) findHyphens(line, row);
        keepLyrics(lines, row);
        for (Line& line : lines) fixCase(line);
        auto stretches = stretchesOf(lines, row);
        numberVerses(stretches);
        sortBy(stretches, [](const Stretch& s) { return std::pair(s.verse, s.words.front().left); });
        for (const auto& s : stretches)
            for (const Word& w : s.words) result.push_back({w.text, s.verse, w.goesOn, (w.left + w.right) / 2, w.left, row.unit, row.staffNumber, row.hand});
    }
    return result;
}

void checkLyrics(std::vector<Syllable>& syllables) {
    if (syllables.size() < 8) syllables.clear();
}

}  // namespace quavy
