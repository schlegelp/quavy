#include "lyrics.h"

#include <algorithm>
#include <cmath>
#include <opencv2/imgproc.hpp>
#include <set>

#include "chord_names.h"
#include "maths.h"
#include "strip.h"
#include "text.h"

namespace quavy {
namespace {

/** What is below one staff. */
struct Row {
    Strip strip;
    double unit = 1;
    /** The middle of the staff. */
    double staffY = 0;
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

/** The spaces below staves in which there can be words: between two staves of a system, or below a single one. */
std::vector<Row> rowsOf(const cv::Mat& page, const std::vector<System>& systems) {
    // Three verses fit into this, in spaces of the staff.
    constexpr double most = 14;
    std::vector<Row> rows;
    /** "line" is the bottom line of the staff, and "next" the top line of the one below. */
    const auto add = [&](const Staff& staff, size_t line, const std::vector<double>* next, bool isLast) {
        const auto here = lineAlong(staff, page.cols, line);
        // That of a grand staff counts the space between the hands too.
        std::vector<double> units;
        for (const auto& p : staff.grid) units.push_back((p.y[line] - p.y[line - 4]) / 4);
        const double unit = median(units);
        double room = most * unit;
        if (next) {
            std::vector<double> gaps;
            for (size_t x = 0; x < here.size(); x++) gaps.push_back((*next)[x] - here[x]);
            room = std::min(room, median(gaps));
        }
        if (room < 3 * unit) return;
        Row row;
        row.unit = unit;
        row.strip = cutBelow(page, here, unit, static_cast<int>(room + unit));
        if (row.strip.image.empty()) return;
        const auto first = lineAlong(staff, page.cols, line - 4);
        row.staffY = (median(first) + median(here)) / 2;
        row.start = std::max(0, static_cast<int>(staff.minX - unit));
        row.stop = std::min(page.cols, static_cast<int>(staff.maxX + unit));
        row.isLast = isLast;
        rows.push_back(std::move(row));
    };
    for (size_t s = 0; s < systems.size(); s++) {
        const auto& staves = systems[s].staves;
        for (size_t i = 0; i < staves.size(); i++) {
            const Staff& staff = staves[i];
            // The ten lines of a grand staff are two staves of five.
            if (bottomLine(staff) == 9) {
                const auto lower = lineAlong(staff, page.cols, 5);
                add(staff, 4, &lower, false);
            }
            const bool isLast = i + 1 == staves.size();
            if (isLast && (staves.size() > 1 || bottomLine(staff) == 9)) continue;
            const Staff* next = !isLast ? &staves[i + 1] : s + 1 < systems.size() ? &systems[s + 1].staves.front() : nullptr;
            const auto nextLine = next ? lineAlong(*next, page.cols, 0) : std::vector<double>{};
            add(staff, bottomLine(staff), next ? &nextLine : nullptr, isLast);
        }
    }
    return rows;
}

bool isLetter(unsigned char c) { return std::isalpha(c) || c >= 0x80; }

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

Meaning meaningOf(const std::string& text) {
    static const std::set<std::string> sure{"p", "pp", "ppp", "mp", "mf", "f", "ff", "fff", "fp", "sf", "sfz", "sfp", "fz", "rf", "rfz", "cresc", "decresc", "rit", "ritard", "rall", "accel", "tr", "ped", "legato", "leggiero", "espr", "stacc", "lh", "rh"};
    static const std::set<std::string> either{"dim", "ten", "dolce", "simile", "sim", "cantabile", "sonoro", "marcato", "instrumental", "tempo", "rubato", "poco", "ho", "sempre", "subito"};
    std::string plain;
    for (char c : text)
        if (isLetter(static_cast<unsigned char>(c))) plain += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return sure.contains(plain) ? Meaning::Instruction : either.contains(plain) ? Meaning::Either : Meaning::Word;
}

/** Cuts a line of text into syllables. Everything that is no word is left out. */
void addWords(Line& to, const FoundText& found, double scale) {
    const auto& c = found.corners;
    const double left = c[0].x / scale, width = (c[1].x - c[0].x) / scale, middle = (c[0].y + c[3].y) / 2 / scale, slope = (c[1].y - c[0].y) / std::max(1.f, c[1].x - c[0].x);
    std::string text = found.text;
    // One byte each, so that the places stay right.
    const auto isBetween = [](char b) { return b == ' ' || b == '-' || b == '_'; };
    for (const char* dash : {"–", "—", "−"})
        for (size_t at; (at = text.find(dash)) != std::string::npos;) text.replace(at, 3, " - ");
    for (size_t at = 0; at < text.size();) {
        if (isBetween(text[at])) {
            at++;
            continue;
        }
        size_t end = at;
        while (end < text.size() && !isBetween(text[end])) end++;
        // The number of a verse.
        size_t first = at;
        while (first < end && (std::isdigit(static_cast<unsigned char>(text[first])) || text[first] == '.' || text[first] == ',')) first++;
        const std::string word = text.substr(first, end - first);
        if (std::any_of(word.begin(), word.end(), [](char b) { return isLetter(static_cast<unsigned char>(b)); }) && std::none_of(word.begin(), word.end(), [](char b) { return std::isdigit(static_cast<unsigned char>(b)); }) && isLatin(word)) {
            const double from = left + width * found.places[first], until = left + width * found.places[end - 1];
            const size_t next = text.find_first_not_of(' ', end);
            to.push_back({word, from, until, middle + slope * ((from + until) / 2 - left), next != std::string::npos && text[next] == '-'});
        }
        at = end;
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

/** A part of a line without large gaps. */
struct Stretch {
    size_t line, first, last;
    double y;
    int verse = 1;
};

}  // namespace

std::vector<Syllable> readLyrics(const ModelLoader& load, const cv::Mat& page, const std::vector<System>& systems) {
    constexpr double certain = 0.8;
    const auto rows = rowsOf(page, systems);
    /** From both readings. */
    std::vector<Line> words(rows.size()), more(rows.size());
    // In pixels for each space of the staff. Each size misses a few short words that the other one finds.
    for (auto* reading : {&words, &more}) {
        const double size = reading == &words ? 30 : 22;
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
        readTexts(load, pictures, isWanted, [&](size_t i, const FoundText& found) {
            if (found.confidence >= certain) addWords((*reading)[i], found, scales[i]);
        });
        // Most pages have no lyrics at all.
        size_t count = 0;
        for (const auto& all : words) count += all.size();
        if (count < 4) break;
    }

    std::vector<std::vector<Line>> lines;
    std::vector<std::vector<Stretch>> stretches(rows.size());
    for (size_t r = 0; r < rows.size(); r++) {
        const Row& row = rows[r];
        for (Line* all : {&words[r], &more[r]}) {
            for (Word& w : *all) {
                w.left += row.start;
                w.right += row.start;
            }
        }
        lines.push_back(linesOf(std::move(words[r]), row.unit));
        addMissing(lines[r], more[r], row.unit);
        std::erase_if(lines[r], [&](Line& line) {
            const auto instructions = std::count_if(line.begin(), line.end(), [](const Word& w) { return meaningOf(w.text) != Meaning::Word; });
            const auto least = 2 * instructions >= static_cast<std::ptrdiff_t>(line.size()) ? Meaning::Either : Meaning::Instruction;
            std::erase_if(line, [&](const Word& w) { return meaningOf(w.text) >= least; });
            const auto chords = std::count_if(line.begin(), line.end(), [](const Word& w) { return parseChordName(w.text).has_value(); });
            // Stains and noteheads look like single letters.
            size_t letters = 0;
            for (const Word& w : line) letters += w.text.size();
            return letters < 2 || (row.isLast && 2 * chords > static_cast<std::ptrdiff_t>(line.size()));
        });
        for (size_t l = 0; l < lines[r].size(); l++) {
            Line& line = lines[r][l];
            findHyphens(line, row);
            fixCase(line);
            for (size_t i = 0; i < line.size(); i++) {
                const double y = (line[i].y - row.strip.level) / row.unit;
                if (i == 0 || line[i].left - line[i - 1].right > 8 * row.unit) stretches[r].push_back({l, i, i, 0});
                Stretch& s = stretches[r].back();
                s.last = i;
                s.y += (y - s.y) / static_cast<double>(i - s.first + 1);
            }
        }
        sortBy(stretches[r], [](const Stretch& s) { return s.y; });
        const auto above = [&](const Stretch& s) {
            const Stretch* closest = nullptr;
            for (const auto& o : stretches[r]) {
                const bool overlaps = lines[r][o.line][o.first].left < lines[r][s.line][s.last].right && lines[r][o.line][o.last].right > lines[r][s.line][s.first].left;
                if (o.line != s.line && o.y < s.y && overlaps) closest = &o;
            }
            return closest;
        };
        /** Where the first verse is, and how far the next ones are apart. */
        double top = 1e9;
        std::vector<double> steps;
        for (const auto& s : stretches[r]) {
            if (const auto* o = above(s)) {
                top = std::min(top, o->y);
                steps.push_back(s.y - o->y);
            }
        }
        // Counted from the one above, which comes first here. Where the first verse has no words, the second one keeps its height. Words for both can stand between them.
        for (auto& s : stretches[r]) {
            if (const auto* o = above(s)) s.verse = o->verse + 1;
            else if (!steps.empty()) s.verse = 1 + std::max(0, static_cast<int>(std::lround((s.y - top) / median(steps) - 0.2)));
        }
    }

    std::vector<Syllable> result;
    for (size_t r = 0; r < rows.size(); r++) {
        const Row& row = rows[r];
        sortBy(stretches[r], [&](const Stretch& s) { return std::pair(s.verse, lines[r][s.line][s.first].left); });
        for (const auto& s : stretches[r]) {
            for (size_t i = s.first; i <= s.last; i++) {
                const Word& w = lines[r][s.line][i];
                result.push_back({w.text, s.verse, i > 0 && lines[r][s.line][i - 1].goesOn, w.goesOn, (w.left + w.right) / 2, w.left, row.unit, row.staffY, 0, static_cast<int>(r)});
            }
        }
    }
    return result;
}

}  // namespace quavy
