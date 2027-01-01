#include "chord_sheet.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <functional>
#include <opencv2/imgproc.hpp>
#include <set>

#include "maths.h"
#include "xml_writer.h"

namespace quavy {
namespace {

double leftOf(const FoundText& f) { return (f.corners[0].x + f.corners[3].x) / 2; }
double rightOf(const FoundText& f) { return (f.corners[1].x + f.corners[2].x) / 2; }
double heightOf(const FoundText& f) { return (f.corners[3].y - f.corners[0].y + f.corners[2].y - f.corners[1].y) / 2; }
/** The middle of the line of text at some column. */
double middleAt(const FoundText& f, double x) {
    const double left = (f.corners[0].y + f.corners[3].y) / 2, right = (f.corners[1].y + f.corners[2].y) / 2;
    return left + (right - left) * (x - leftOf(f)) / std::max(1.0, rightOf(f) - leftOf(f));
}
double middleOf(const FoundText& f) { return middleAt(f, (leftOf(f) + rightOf(f)) / 2); }

// ------------------------------------------------------------- Kinds of text

/** How many letters of a text name a section, such as "[Verse 2]" or "Intro:". 0 if it begins with something else. */
size_t labelAt(const std::string& text) {
    static const std::set<std::string> names{"intro", "introduction", "verse", "chorus", "refrain", "bridge", "prechorus", "interlude", "instrumental", "solo", "outro", "coda", "ending", "tag", "hook", "break", "strophe", "couplet", "zwischenspiel", "schluss"};
    size_t end = text.find_first_not_of(" [(");
    if (end == std::string::npos) return 0;
    const size_t start = end;
    while (end < text.size() && (isLetter(static_cast<unsigned char>(text[end])) || text[end] == '-')) end++;
    if (!names.contains(lettersOf(text.substr(start, end - start)))) return 0;
    while (end < text.size() && std::string(" 0123456789.:])").find(text[end]) != std::string::npos) end++;
    return end;
}

/** Strokes of the hand, such as "D DU UDU", or how to tune the strings. Those letters are no chords. */
bool isAdvice(const std::string& text) {
    static const std::set<std::string> tunings{"tuning", "tuned", "stimmung", "accordage"};
    for (const auto& [_, word] : wordsOf(text))
        if (tunings.contains(lettersOf(word))) return true;
    return text.find('U') != std::string::npos && text.find_first_not_of("DU .,-_|") == std::string::npos;
}

struct NamedPlace {
    ChordName name;
    double x = 0, y = 0;
    double confidence = 0;
    /** As in "[Am]". */
    bool isBracketed = false;
};

/** Cuts names that were read without a space between them, such as "AmC". A bar line also looks like a letter: "IAm". Gives the start of each. */
std::vector<std::pair<size_t, std::string>> namesIn(const std::string& word) {
    std::vector<std::pair<size_t, std::string>> result;
    const auto isBetween = [&](size_t at) { return at < word.size() && std::string("Il1',.-'").find(word[at]) != std::string::npos; };
    size_t from = 0;
    while (word.size() > 1 && isBetween(from)) from++;
    while (from < word.size()) {
        // The longest one that is a name.
        size_t end = word.size();
        while (end > from && !parseChordName(word.substr(from, end - from))) end--;
        if (end == from) return {};
        result.emplace_back(from, word.substr(from, end - from));
        from = end;
        while (isBetween(from)) from++;
    }
    // Only letters, such as "ABBA" or "CAGED".
    if (result.size() > 2 && result.size() == word.size()) return {};
    return result;
}

/** The chords in a line of text. Empty if it is about something else. */
std::vector<NamedPlace> chordsIn(const FoundText& found, size_t from = 0) {
    std::vector<NamedPlace> result;
    if (isAdvice(found.text)) return result;
    std::string text = found.text;
    std::fill_n(text.begin(), from, ' ');
    const bool isBracketed = text.find('[') != std::string::npos || text.find(']') != std::string::npos;
    // A bar line may have been read as part of the name.
    for (char& c : text)
        if (c == '|' || c == '[' || c == ']' || c == '_' || c == ';') c = ' ';
    // A large C alone is easily taken for a small one.
    if (text == "c") text = "C";
    size_t strange = 0, others = 0;
    std::string last;
    for (const auto& [at, word] : wordsOf(text)) {
        // The model takes some drawn signs for Chinese characters, which have three bytes.
        if (!lettersIn(word) || static_cast<unsigned char>(word[0]) >= 0xE2) continue;
        const auto names = namesIn(word);
        // Some print has a little room within a name, such as "C (add9)".
        if (const auto whole = names.empty() && !last.empty() ? parseChordName(last + word) : std::nullopt) {
            result.back().name = *whole;
            last.clear();
            continue;
        }
        // Bits of something else.
        if (names.empty()) (lettersIn(word) == 1 ? strange : others)++;
        for (const auto& [start, printed] : names) {
            const double x = leftOf(found) + (rightOf(found) - leftOf(found)) * found.places[at + start];
            result.push_back({*parseChordName(printed), x, middleAt(found, x), found.confidence, isBracketed});
            last = printed;
        }
    }
    return result.size() < 3 * others || (strange && result.size() < 2) ? std::vector<NamedPlace>{} : result;
}

bool isSmallPrint(const FoundText& f) {
    const std::string text = lettersOf(f.text);
    return f.text.find("©") != std::string::npos || text.find("copyright") != std::string::npos || text.find("rightsreserved") != std::string::npos;
}

// ------------------------------------------------------------- Reading

/** Text that overlaps with other text is the same, read twice. The longer reading wins. */
void addText(std::vector<FoundText>& all, FoundText found) {
    const double height = heightOf(found);
    std::vector<size_t> same;
    for (size_t i = 0; i < all.size(); i++) {
        const auto& o = all[i];
        const double shared = std::min(rightOf(o), rightOf(found)) - std::max(leftOf(o), leftOf(found));
        const double x = (std::max(leftOf(o), leftOf(found)) + std::min(rightOf(o), rightOf(found))) / 2;
        if (shared > 0.3 * std::min(rightOf(o) - leftOf(o), rightOf(found) - leftOf(found)) && std::abs(middleAt(o, x) - middleAt(found, x)) < 0.5 * std::min(height, heightOf(o))) same.push_back(i);
    }
    size_t letters = 0;
    for (size_t i : same) letters += lettersIn(all[i].text);
    if (!same.empty() && lettersIn(found.text) <= letters + (same.size() > 1 ? 0 : 1)) return;
    for (auto i = same.rbegin(); i != same.rend(); ++i) all.erase(all.begin() + static_cast<std::ptrdiff_t>(*i));
    all.push_back(std::move(found));
}

struct Text {
    std::vector<FoundText> lines;
    std::vector<NamedPlace> chords;
};

/** Reads the page in strips, because finding text needs memory for every pixel. */
Text readText(TextReader& reader, const cv::Mat& image) {
    constexpr int strip = 700, shared = 160;
    Text result;
    /** What was read with certainty at another size. */
    std::vector<Corners> known;
    // At each size, the model misses a few single letters that it finds at another one.
    for (const double scale : {0.75, 1.0, 0.6}) {
        // Most pages without staves are covers.
        if (scale == 0.6 && result.chords.empty()) break;
        const size_t before = known.size();
        cv::Mat scaled;
        cv::resize(image, scaled, {}, scale, scale, cv::INTER_AREA);
        std::vector<cv::Mat> strips;
        std::vector<int> tops;
        for (int top = 0; top == 0 || top + shared < scaled.rows; top += strip - shared) {
            tops.push_back(top);
            strips.push_back(scaled.rowRange(top, std::min(scaled.rows, top + strip)));
        }
        const auto isWanted = [&](size_t i, const Corners& c) {
            const float top = std::min(c[0].y, c[1].y), bottom = std::max(c[2].y, c[3].y);
            const auto height = static_cast<double>(c[3].y - c[0].y) / scale;
            const auto isSame = [&](const Corners& o) {
                const auto isClose = [&](size_t k) { return std::abs(c[k].x / scale - o[k].x) < 0.4 * height && std::abs((c[k].y + static_cast<float>(tops[i])) / scale - o[k].y) < 0.4 * height; };
                return isClose(0) && isClose(1);
            };
            if (std::any_of(known.begin(), known.begin() + static_cast<std::ptrdiff_t>(before), isSame)) return false;
            // What is cut off at the edge of this strip is whole in the next one.
            return (tops[i] == 0 || top > 3) && (tops[i] + strips[i].rows == scaled.rows || bottom < static_cast<float>(strips[i].rows - 4));
        };
        reader.read(strips, isWanted, [&](size_t i, FoundText found) {
            for (auto& c : found.corners) c = {static_cast<float>(c.x / scale), static_cast<float>((c.y + static_cast<float>(tops[i])) / scale)};
            if (heightOf(found) <= 0) return;
            if (found.confidence > 0.93) known.push_back(found.corners);
            // Names stay apart from the words, because they may be read better one by one.
            auto chords = found.confidence < 0.5 ? std::vector<NamedPlace>{} : chordsIn(found, labelAt(found.text));
            const double height = heightOf(found);
            for (auto& c : chords) {
                const auto same = std::find_if(result.chords.begin(), result.chords.end(), [&](const NamedPlace& o) { return std::abs(o.x - c.x) < (o.name.root == c.name.root ? 1.4 : 0.9) * height && std::abs(o.y - c.y) < 0.6 * height; });
                if (same == result.chords.end()) result.chords.push_back(std::move(c));
                else if (c.confidence > same->confidence) *same = std::move(c);
            }
            if ((chords.empty() || labelAt(found.text)) && found.confidence > 0.75 && lettersIn(found.text) > 0) addText(result.lines, std::move(found));
        });
    }
    return result;
}

// ------------------------------------------------------------- Straightening

/** Follows the tilt of the lines of text, which changes over a curled page. */
class Tilt {
public:
    Tilt(const std::vector<FoundText>& lines, double height, int columns) : width(columns) {
        std::vector<const FoundText*> used;
        for (const auto& f : lines)
            if (rightOf(f) - leftOf(f) > 3 * height) used.push_back(&f);
        for (int round = 0; round < 3 && used.size() >= 3; round++) {
            // A little pull towards no change, for pages with few lines.
            cv::Mat a = cv::Mat::zeros(static_cast<int>(used.size()) + terms, terms, CV_64F), b = cv::Mat::zeros(a.rows, 1, CV_64F);
            for (size_t i = 0; i < used.size(); i++) {
                const double length = rightOf(*used[i]) - leftOf(*used[i]), weight = std::sqrt(length / height);
                const auto values = valuesAt((leftOf(*used[i]) + rightOf(*used[i])) / 2, middleOf(*used[i]));
                for (int k = 0; k < terms; k++) a.at<double>(static_cast<int>(i), k) = weight * values[static_cast<size_t>(k)];
                b.at<double>(static_cast<int>(i)) = weight * slopeOf(*used[i]);
            }
            for (int k = 1; k < terms; k++) a.at<double>(static_cast<int>(used.size()) + k, k) = 0.3;
            cv::Mat solution;
            cv::solve(a, b, solution, cv::DECOMP_SVD);
            for (int k = 0; k < terms; k++) factors[static_cast<size_t>(k)] = solution.at<double>(k);
            std::vector<double> errors;
            for (const auto* f : used) errors.push_back(errorOf(*f));
            const double most = 3 * median(errors) + 0.002;
            std::erase_if(used, [&](const FoundText* f) { return errorOf(*f) > most; });
        }
    }

    /** The height that a place would have in the middle of the page, if it followed the lines of text. */
    double flat(double x, double y) const {
        constexpr int steps = 24;
        const double step = (width / 2 - x) / steps;
        for (int i = 0; i < steps; i++, x += step) y += step * slopeAt(x, y);
        return y;
    }

private:
    static constexpr int terms = 5;
    double width;
    std::array<double, terms> factors{};

    std::array<double, terms> valuesAt(double x, double y) const {
        const double u = x / width - 0.5, v = y / width - 0.65;
        return {1, v, u, u * v, v * v};
    }
    double slopeAt(double x, double y) const {
        const auto values = valuesAt(x, y);
        double sum = 0;
        for (size_t k = 0; k < terms; k++) sum += factors[k] * values[k];
        return std::clamp(sum, -0.35, 0.35);
    }
    static double slopeOf(const FoundText& f) { return (middleAt(f, rightOf(f)) - middleAt(f, leftOf(f))) / std::max(1.0, rightOf(f) - leftOf(f)); }
    double errorOf(const FoundText& f) const { return std::abs(slopeAt((leftOf(f) + rightOf(f)) / 2, middleOf(f)) - slopeOf(f)); }
};

// ------------------------------------------------------------- Lines and diagrams

struct Drawn {
    /** Short upright lines between chords. */
    std::vector<cv::Point2d> barLines;
    /** Grids that show where to put the fingers. */
    std::vector<cv::Rect> diagrams;
};

/** "height" is that of a line of text. */
Drawn findDrawn(const cv::Mat& image, double height) {
    Drawn result;
    cv::Mat labels, stats, centres;
    const int count = cv::connectedComponentsWithStats(image < 225, labels, stats, centres);
    for (int i = 1; i < count; i++) {
        const cv::Rect box(stats.at<int>(i, cv::CC_STAT_LEFT), stats.at<int>(i, cv::CC_STAT_TOP), stats.at<int>(i, cv::CC_STAT_WIDTH), stats.at<int>(i, cv::CC_STAT_HEIGHT));
        const int area = stats.at<int>(i, cv::CC_STAT_AREA);
        if (box.height > 0.5 * height && box.height < 1.7 * height && box.width < 0.28 * height && box.width < box.height / 3 && area > 0.5 * box.height) result.barLines.emplace_back(box.x + box.width / 2.0, box.y + box.height / 2.0);
        else if (box.width > 0.9 * height && box.width < 5 * height && box.height > 0.9 * height && box.height < 5 * height && area < 0.6 * box.area()) result.diagrams.push_back(box);
    }
    sortBy(result.barLines, [](const cv::Point2d& p) { return p.x; });
    // Two lines next to each other end a section.
    std::vector<cv::Point2d> single;
    for (const auto& p : result.barLines)
        if (std::none_of(single.begin(), single.end(), [&](const cv::Point2d& o) { return p.x - o.x < 0.6 * height && std::abs(p.y - o.y) < 0.4 * height; })) single.push_back(p);
    result.barLines = std::move(single);
    return result;
}

/** What belongs to one height of the straightened page. */
template <typename T>
struct Level {
    std::vector<T> items;
    std::vector<double> heights;
    double y() const { return median(heights); }
};

template <typename T, typename Height>
std::vector<Level<T>> levelsOf(const std::vector<T>& items, double tolerance, Height heightOfItem) {
    std::vector<std::pair<double, const T*>> sorted;
    for (const auto& i : items) sorted.emplace_back(heightOfItem(i), &i);
    sortBy(sorted, [](const auto& p) { return p.first; });
    std::vector<Level<T>> levels;
    for (const auto& [y, item] : sorted) {
        if (levels.empty() || y - levels.back().y() > tolerance) levels.emplace_back();
        levels.back().items.push_back(*item);
        levels.back().heights.push_back(y);
    }
    return levels;
}

/** The signs above a diagram, for strings that are open or must not sound. Someone may sing "oo", but that is printed larger. "height" is that of most lines. */
bool areStringSigns(const FoundText& f, double height) {
    return f.text.find_first_not_of("xXoO0 ") == std::string::npos && (heightOf(f) < 0.7 * height || f.text.find_first_of("xX") != std::string::npos);
}

/** Cuts a line of text into words and syllables. */
void addWords(std::vector<SheetItem>& to, const FoundText& found, int verse, const std::vector<cv::Point2d>& barLines) {
    std::string text = withPlainDashes(found.text);
    // The lower end of a bar line looks like one.
    for (size_t i = 0; i < text.size(); i++) {
        const double x = leftOf(found) + (rightOf(found) - leftOf(found)) * found.places[i], height = heightOf(found);
        if (text[i] == '\'' && std::any_of(barLines.begin(), barLines.end(), [&](const cv::Point2d& p) { return std::abs(p.x - x) < 0.3 * height && p.y < middleAt(found, x) && p.y > middleAt(found, x) - 1.6 * height; })) text[i] = ' ';
    }
    for (char& c : text)
        if (c == '|') c = ' ';
    bool isStart = true;
    for (const auto& [at, whole] : wordsOf(text, " -_")) {
        // The number of a verse. Others are sung, as in "9 to 5".
        size_t first = whole.find_first_not_of("0123456789");
        if (isStart && first && first != std::string::npos && (whole[first] == '.' || whole[first] == ')')) first = std::min(whole.find_first_not_of("0123456789.,)"), whole.size());
        else first = 0;
        isStart = false;
        const std::string word = whole.substr(first);
        if (std::none_of(word.begin(), word.end(), [](char c) { return std::isdigit(static_cast<unsigned char>(c)) || isLetter(static_cast<unsigned char>(c)); })) continue;
        const double x = leftOf(found) + (rightOf(found) - leftOf(found)) * found.places[at + first];
        const size_t next = text.find_first_not_of(' ', at + whole.size());
        to.push_back({.kind = SheetItem::Word, .x = x, .text = word, .goesOn = next != std::string::npos && text[next] == '-', .verse = verse});
    }
}

Heading headingOf(const std::vector<FoundText>& lines, const std::function<double(const FoundText&)>& heightOn, double end) {
    Heading heading;
    heading.isSheet = true;
    double left = 1e9, right = 0;
    for (const auto& f : lines) left = std::min(left, leftOf(f)), right = std::max(right, rightOf(f));
    if (right <= left) return heading;
    // In hundredths of the text's width.
    const double unit = (right - left) / 100;
    heading.width = 100;
    for (const auto& f : lines) {
        const double above = (end - heightOn(f)) / unit;
        if (above > 0) heading.lines.push_back({.text = f.text, .confidence = f.confidence, .left = (leftOf(f) - left) / unit, .right = (rightOf(f) - left) / unit, .above = above, .height = heightOf(f) / unit});
    }
    return heading;
}

}  // namespace

std::optional<ChordSheet> readChordSheet(TextReader& reader, const cv::Mat& image) {
    /** Fewer are no song. They may be letters on a cover. */
    constexpr size_t fewest = 4;
    Text text = readText(reader, image);
    if (text.chords.size() < fewest) return std::nullopt;
    std::vector<double> heights;
    for (const auto& f : text.lines)
        if (lettersIn(f.text) > 5) heights.push_back(heightOf(f));
    if (heights.empty()) return std::nullopt;
    const double height = median(heights);
    const Tilt tilt(text.lines, height, image.cols);
    const auto flatText = [&](const FoundText& f) { return tilt.flat((leftOf(f) + rightOf(f)) / 2, middleOf(f)); };
    Drawn drawn = findDrawn(image, height);
    // Brackets look like bar lines. Pages with such names have none.
    if (2 * std::count_if(text.chords.begin(), text.chords.end(), [](const NamedPlace& c) { return c.isBracketed; }) > static_cast<std::ptrdiff_t>(text.chords.size())) drawn.barLines.clear();

    double foot = 1e9;
    for (const auto& f : text.lines)
        if (isSmallPrint(f) && middleOf(f) > image.rows / 3.0) foot = std::min(foot, flatText(f) - 0.4 * height);

    // The names of sections stand beside the first line, or above it.
    std::vector<std::pair<double, std::string>> labels;
    std::vector<FoundText> words;
    /** How many letters are such a name. A song can begin with the same word, such as "Bridge" or "Break". */
    const auto labelIn = [](const FoundText& f) {
        const size_t length = labelAt(f.text);
        return length == f.text.size() || f.text.substr(0, length).find_first_of(":])") != std::string::npos || !chordsIn(f, length).empty() ? length : 0;
    };
    for (const auto& f : text.lines) {
        // The number of a fret beside a diagram, and the signs above it.
        if (flatText(f) > foot || lettersOf(f.text) == "fr" || areStringSigns(f, height) || isAdvice(f.text)) continue;
        const size_t length = labelIn(f);
        if (length) {
            const size_t first = f.text.find_first_not_of(" [("), last = f.text.find_last_not_of(" :.])", length - 1);
            labels.emplace_back(flatText(f), f.text.substr(first, last - first + 1));
            if (length == f.text.size() || !chordsIn(f, length).empty()) continue;
        }
        // Words can follow, as in "Chorus: Let it be".
        std::fill_n(words.emplace_back(f).text.begin(), length, ' ');
    }
    const auto lines = levelsOf(words, 0.5 * height, flatText);

    // A word such as "A" stands among others.
    std::erase_if(text.chords, [&](const NamedPlace& c) {
        const double y = tilt.flat(c.x, c.y);
        return y > foot || std::any_of(words.begin(), words.end(), [&](const FoundText& f) { return lettersIn(f.text) > 3 && std::abs(flatText(f) - y) < 0.3 * height && leftOf(f) < c.x + 3 * height && rightOf(f) > c.x - 3 * height; });
    });
    auto rows = levelsOf(text.chords, 0.8 * height, [&](const NamedPlace& c) { return tilt.flat(c.x, c.y); });
    // Strokes of the hand that were read one by one.
    std::erase_if(rows, [&](const Level<NamedPlace>& row) {
        return std::all_of(row.items.begin(), row.items.end(), [](const NamedPlace& c) { return c.name.root == ChordName::Tone{'D', 0} && c.name.kind == "major" && c.name.text.empty() && !c.name.bass; }) &&
               std::any_of(text.lines.begin(), text.lines.end(), [&](const FoundText& f) { return f.text.find('U') != std::string::npos && isAdvice(f.text) && std::abs(flatText(f) - row.y()) < 0.5 * height; });
    });
    // Names above diagrams at the top only show how to hold the chords. In faint print, some of the diagrams are not found.
    const auto isSong = [&](const Level<NamedPlace>& row) {
        const auto isNear = [&](double y, double from, double to) { return y > row.y() + from * height && y < row.y() + to * height; };
        return std::any_of(labels.begin(), labels.end(), [&](const auto& l) { return isNear(l.first, -0.6, 0.6); }) ||
               std::any_of(lines.begin(), lines.end(), [&](const auto& l) { return isNear(l.y(), 0.2, 2); }) ||
               std::any_of(drawn.barLines.begin(), drawn.barLines.end(), [&](const cv::Point2d& p) { return isNear(tilt.flat(p.x, p.y), -0.5, 0.5); }) ||
               std::none_of(row.items.begin(), row.items.end(), [&](const NamedPlace& c) {
                   return std::any_of(drawn.diagrams.begin(), drawn.diagrams.end(), [&](const cv::Rect& d) { return d.x < c.x + height && d.x + d.width > c.x - 0.5 * height && d.y > c.y && d.y < c.y + 2.5 * height; });
               });
    };
    rows.erase(rows.begin(), std::find_if(rows.begin(), rows.end(), isSong));
    size_t count = 0;
    for (const auto& row : rows) count += row.items.size();
    if (count < fewest) return std::nullopt;

    /** The lines of words below each row of chords: the closest one, and those close to it. */
    std::vector<std::vector<const Level<FoundText>*>> below;
    for (size_t r = 0; r < rows.size(); r++) {
        auto& own = below.emplace_back();
        double last = rows[r].y() + 0.2 * height;
        for (const auto& line : lines) {
            if (line.y() < last || line.y() > last + 1.5 * height || (r + 1 < rows.size() && line.y() > rows[r + 1].y())) continue;
            own.push_back(&line);
            last = line.y() + 0.5 * height;
        }
    }
    // Several verses share their chords on most rows. Otherwise, these are lines without a chord of their own.
    const auto sung = std::count_if(below.begin(), below.end(), [](const auto& own) { return !own.empty(); });
    const bool hasVerses = 3 * std::count_if(below.begin(), below.end(), [](const auto& own) { return own.size() > 1; }) > 2 * sung;

    ChordSheet sheet;
    std::vector<double> places;
    std::set<const Level<FoundText>*> used;
    for (size_t r = 0; r < rows.size(); r++) {
        const auto& row = rows[r];
        SheetRow& result = sheet.rows.emplace_back();
        places.push_back(row.y());
        for (const auto& c : row.items) result.items.push_back({.kind = SheetItem::Chord, .x = c.x, .place = {c.x, c.y}, .name = c.name});
        if (!hasVerses && below[r].size() > 1) below[r].resize(1);
        for (size_t v = 0; v < below[r].size(); v++) {
            for (const auto& f : below[r][v]->items) addWords(result.items, f, static_cast<int>(v) + 1, drawn.barLines);
            used.insert(below[r][v]);
        }
    }
    // Lines between them without a chord of their own. Further below, the song is over.
    const double end = places.back() + 4 * height;
    for (const auto& line : lines) {
        if (used.contains(&line) || line.y() < places.front() || line.y() > end) continue;
        size_t letters = 0;
        for (const auto& f : line.items) letters += lettersIn(f.text);
        if (letters < 4) continue;
        const auto at = std::upper_bound(places.begin(), places.end(), line.y()) - places.begin();
        SheetRow extra;
        for (const auto& f : line.items) addWords(extra.items, f, 1, drawn.barLines);
        sheet.rows.insert(sheet.rows.begin() + at, std::move(extra));
        places.insert(places.begin() + at, line.y());
    }
    const auto hasChords = [](const SheetRow& row) { return std::any_of(row.items.begin(), row.items.end(), [](const SheetItem& i) { return i.kind == SheetItem::Chord; }); };
    for (const auto& p : drawn.barLines) {
        const double y = tilt.flat(p.x, p.y);
        const auto closest = std::min_element(places.begin(), places.end(), [&](double a, double b) { return std::abs(a - y) < std::abs(b - y); });
        auto& row = sheet.rows[static_cast<size_t>(closest - places.begin())];
        if (hasChords(row) && std::abs(*closest - y) < 0.55 * height) row.items.push_back({.kind = SheetItem::BarLine, .x = p.x});
    }
    for (const auto& [y, label] : labels) {
        const bool isBeside = std::any_of(lines.begin(), lines.end(), [&](const auto& l) { return std::abs(l.y() - y) < 0.7 * height; });
        auto i = static_cast<size_t>(std::lower_bound(places.begin(), places.end(), y - 0.6 * height) - places.begin());
        // Beside words, it belongs to the chords above them. So it does if nothing is close below.
        if (i > 0 && places[i - 1] > y - 1.6 * height && hasChords(sheet.rows[i - 1]) && (isBeside || i == places.size() || places[i] > y + 2 * height)) i--;
        if (i < places.size()) sheet.rows[i].label = label;
    }
    for (auto& row : sheet.rows) {
        // A word that starts below a chord may seem to start a little before it.
        for (auto& word : row.items) {
            if (word.kind != SheetItem::Word) continue;
            const auto chord = std::find_if(row.items.begin(), row.items.end(), [&](const SheetItem& i) { return i.kind == SheetItem::Chord && i.x > word.x && i.x < word.x + 0.5 * height; });
            if (chord != row.items.end()) word.x = chord->x;
        }
        // A bar line can touch the chord after it.
        sortBy(row.items, [&](const SheetItem& i) { return i.kind == SheetItem::BarLine ? i.x - 0.1 * height : i.x; });
    }
    std::erase_if(text.lines, [&](const FoundText& f) { return !chordsIn(f).empty() || lettersIn(f.text) < 3 || labelIn(f); });
    sheet.heading = headingOf(text.lines, flatText, places.front() - 0.5 * height);
    return sheet;
}

// ------------------------------------------------------------- Bars

namespace {

/** In sixteenth notes. The page doesn't say how long a bar is. */
constexpr int full = 16;

struct TimedWord {
    int time = 0;
    std::string text;
    bool goesOn = false;
};

struct SheetBar {
    struct Change {
        int time = 0;
        ChordName name;
        cv::Point2d place;
        int page = 0;
    };
    std::vector<Change> chords;
    /** By verse, counted from 0. */
    std::vector<std::vector<TimedWord>> words;
    std::string label;
    /** Whether its end is marked, so that nothing more belongs to it. */
    bool isClosed = false;

    void add(const std::vector<std::pair<double, const SheetItem*>>& timed, int from);
};

/** Gives each word a time of its own, on eighth notes if there is room. */
void SheetBar::add(const std::vector<std::pair<double, const SheetItem*>>& timed, int from) {
    std::vector<std::vector<std::pair<double, const SheetItem*>>> verses;
    for (const auto& t : timed) {
        const auto verse = static_cast<size_t>(t.second->verse);
        if (verses.size() < verse) verses.resize(verse);
        verses[verse - 1].push_back(t);
    }
    if (words.size() < verses.size()) words.resize(verses.size());
    for (size_t v = 0; v < verses.size(); v++) {
        auto& line = words[v];
        const auto& all = verses[v];
        const int start = std::max(from, line.empty() ? 0 : line.back().time + 1), room = full - start, count = static_cast<int>(all.size());
        if (!count) continue;
        const int step = 2 * count <= room && start % 2 == 0 ? 2 : 1;
        int last = start - step;
        for (int i = 0; i < count; i++) {
            const auto& [time, word] = all[static_cast<size_t>(i)];
            // The others need room too.
            const int latest = full - step * (count - i), wanted = step * static_cast<int>(std::lround(time / step));
            const int at = std::max(last + step, std::min(latest, wanted));
            // Without room, they join the last one.
            if (at >= full) line.back().text += (line.back().goesOn ? "-" : " ") + word->text, line.back().goesOn = word->goesOn;
            else line.push_back({last = at, word->text, word->goesOn});
        }
    }
}

/** When each of some chords in a bar begins. Three of them have one that is twice as long. */
std::vector<int> timesFor(const std::vector<const SheetItem*>& chords, double end) {
    const size_t n = chords.size();
    if (n == 3) {
        const double a = chords[1]->x - chords[0]->x, b = chords[2]->x - chords[1]->x, c = end - chords[2]->x;
        if (a >= b && a >= c) return {0, 8, 12};
        return b > c ? std::vector{0, 4, 12} : std::vector{0, 4, 8};
    }
    std::vector<int> times;
    const int step = n <= 1 ? full : n == 2 ? 8 : n <= 4 ? 4 : n <= 8 ? 2 : 1;
    for (size_t i = 0; i < n; i++) times.push_back(std::min(full - 1, static_cast<int>(i) * step));
    return times;
}

std::vector<SheetBar> barsOf(const std::vector<std::shared_ptr<const ChordSheet>>& pages) {
    size_t lines = 0, chords = 0;
    for (const auto& page : pages) {
        if (!page) continue;
        for (const auto& row : page->rows)
            for (const auto& i : row.items) (i.kind == SheetItem::BarLine ? lines : chords) += i.kind != SheetItem::Word;
    }
    // Many songbooks have none. Then each chord gets a bar.
    const bool areDrawn = 4 * lines > chords;

    std::vector<SheetBar> bars;
    for (size_t p = 0; p < pages.size(); p++) {
        if (!pages[p]) continue;
        for (const auto& row : pages[p]->rows) {
            // So it does in a single row without them, such as an intro.
            const bool hasBars = areDrawn && std::any_of(row.items.begin(), row.items.end(), [](const SheetItem& i) { return i.kind == SheetItem::BarLine; });
            /** What is between two bar lines. */
            struct Cell {
                double left = -1, right = -1;
                std::vector<const SheetItem*> chords, words;
            };
            std::vector<Cell> cells(1);
            double end = 0;
            for (const auto& i : row.items) {
                end = std::max(end, i.x + 1);
                if (i.kind == SheetItem::BarLine ? hasBars : !hasBars && i.kind == SheetItem::Chord) {
                    cells.back().right = i.x;
                    cells.emplace_back().left = i.x;
                }
                if (i.kind == SheetItem::Chord) cells.back().chords.push_back(&i);
                if (i.kind == SheetItem::Word) cells.back().words.push_back(&i);
            }
            bool isLabelled = false;
            for (size_t c = 0; c < cells.size(); c++) {
                const Cell& cell = cells[c];
                const bool isFirst = c == 0, isLast = c + 1 == cells.size();
                if (cell.chords.empty() && cell.words.empty() && (isFirst || isLast)) {
                    // The line at the end of a row.
                    if (isLast && !isFirst && hasBars && !bars.empty()) bars.back().isClosed = true;
                    continue;
                }
                // Words before the first bar line of a row are sung at the end of the bar before.
                const bool isUpbeat = isFirst && cell.chords.empty() && cells.size() > 1;
                const bool goesOn = isUpbeat && !bars.empty() && !bars.back().isClosed;
                if (!goesOn) bars.emplace_back();
                SheetBar& bar = bars.back();
                if (!isLabelled && !goesOn) bar.label = row.label, isLabelled = true;
                std::vector<std::pair<double, const SheetItem*>> timed;
                if (isUpbeat) {
                    int from = cell.words.size() > 8 && !goesOn ? 0 : full / 2;
                    if (!bar.chords.empty()) from = std::max(from, bar.chords.back().time);
                    for (size_t i = 0; i < cell.words.size(); i++) timed.emplace_back(from + static_cast<double>((full - from) * static_cast<int>(i)) / static_cast<double>(cell.words.size()), cell.words[i]);
                    bar.add(timed, from);
                    continue;
                }
                const double right = cell.right > 0 ? cell.right : end + 0.15 * (end - std::max(0.0, cell.left));
                const auto times = timesFor(cell.chords, right);
                // From the chords and bar lines, whose times are known, to the words between them.
                std::vector<std::pair<double, double>> known;
                if (cell.chords.empty()) known.emplace_back(cell.left > 0 ? cell.left : cell.words.front()->x, 0);
                for (size_t i = 0; i < cell.chords.size(); i++) {
                    known.emplace_back(cell.chords[i]->x, times[i]);
                    bar.chords.push_back({times[i], cell.chords[i]->name, cell.chords[i]->place, static_cast<int>(p)});
                }
                known.emplace_back(std::max(right, known.back().first + 1), full);
                for (const auto* w : cell.words) {
                    size_t k = 0;
                    while (k + 2 < known.size() && known[k + 1].first <= w->x) k++;
                    const auto& [x0, t0] = known[k];
                    const auto& [x1, t1] = known[k + 1];
                    timed.emplace_back(t0 + (t1 - t0) * std::clamp((w->x - x0) / std::max(1.0, x1 - x0), 0.0, 1.0), w);
                }
                bar.add(timed, 0);
            }
        }
    }
    return bars;
}

// ------------------------------------------------------------- Writing

/** Lengths that can be written, for a time that begins at "from". */
std::vector<int> lengthsFor(int from, int to) {
    std::vector<int> result;
    while (from < to) {
        int length = 1;
        for (const int l : {16, 8, 4, 2})
            if (from % l == 0 && from + l <= to) {
                length = l;
                break;
            }
        result.push_back(length);
        from += length;
    }
    return result;
}

/** The notes of a chord, in semitones above its root, with the steps of the scale that they are on. */
std::vector<std::pair<int, int>> tonesOf(const std::string& kind) {
    const auto has = [&](const char* part) { return kind.find(part) != std::string::npos; };
    if (kind == "power") return {{0, 0}, {7, 4}};
    std::vector<std::pair<int, int>> tones{{0, 0}};
    if (has("suspended-fourth")) tones.emplace_back(5, 3);
    else if (has("suspended-second")) tones.emplace_back(2, 1);
    else tones.emplace_back(kind.starts_with("minor") || has("dimin") || kind == "major-minor" ? 3 : 4, 2);
    tones.emplace_back(has("dimin") ? 6 : has("augm") ? 8 : 7, 4);
    if (has("sixth")) tones.emplace_back(9, 5);
    else if (kind == "diminished-seventh") tones.emplace_back(9, 6);
    else if (kind.starts_with("major-") || kind == "major-minor") tones.emplace_back(11, 6);
    else if (has("dominant") || has("seventh") || kind.starts_with("minor-") || has("half")) tones.emplace_back(10, 6);
    return tones;
}

constexpr std::array<int, 7> semitonesOf{0, 2, 4, 5, 7, 9, 11};
int stepOf(char letter) { return (letter - 'C' + 7) % 7; }

/** How many sharps the key has that fits the chords best. Below 0, how many flats. */
int keyOf(const std::vector<SheetBar>& bars) {
    double most = -1;
    int best = 0;
    // Keys with few signs come first, because they are more common.
    for (const int fifths : {0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6}) {
        double fit = 0;
        for (const auto& bar : bars) {
            for (const auto& c : bar.chords) {
                if (c.name.kind == "none") continue;
                const auto [letter, sign] = c.name.root;
                const int root = semitonesOf[static_cast<size_t>(stepOf(letter))] + sign;
                // The notes of a key are seven fifths in a row.
                for (const auto& [semitones, _] : tonesOf(c.name.kind)) fit += ((root + semitones) * 7 - fifths + 1 + 1200) % 12 < 7;
                // As it is printed: G sharp or A flat.
                fit += 0.5 * (sign * fifths > 0);
            }
        }
        if (fit > most) most = fit, best = fifths;
    }
    return best;
}

void writeStart(xml::Writer& out, int fifths) {
    out.element("attributes", {}, [&] {
        out.value("divisions", full / 4);
        out.element("key", {}, [&] { out.value("fifths", fifths); });
        out.element("time", {}, [&] {
            out.value("beats", 4);
            out.value("beat-type", 4);
        });
        out.element("clef", {}, [&] {
            out.value("sign", "G");
            out.value("line", 2);
        });
    });
}

void writeChords(xml::Writer& out, const SheetBar& bar, std::optional<SheetBar::Change>& now) {
    auto changes = bar.chords;
    if (changes.empty() && now) {
        now->time = 0;
        changes = {*now};
    }
    if (changes.empty()) out.element("note", {}, [&] {
        out.empty("rest");
        out.value("duration", full);
        out.value("voice", 1);
        out.value("type", "whole");
    });
    for (size_t i = 0; i < changes.size(); i++) {
        const auto& c = changes[i];
        const bool isSilent = c.name.kind == "none";
        if (!isSilent) xml::writeHarmony(out, c.name);
        // The score view makes the strums from the names. Other programs, and a piano, play these notes.
        const auto tones = isSilent ? std::vector<std::pair<int, int>>{{0, 0}} : tonesOf(c.name.kind);
        for (const int length : lengthsFor(c.time, i + 1 < changes.size() ? changes[i + 1].time : full)) {
            for (const auto& [semitones, steps] : tones) {
                out.element("note", {}, [&] {
                    if (steps) out.empty("chord");
                    if (isSilent) out.empty("rest");
                    else out.element("pitch", {}, [&] {
                        const int root = stepOf(c.name.root.first), step = root + steps;
                        const int natural = semitonesOf[static_cast<size_t>(step % 7)] + 12 * (step / 7);
                        const int alter = semitonesOf[static_cast<size_t>(root)] + c.name.root.second + semitones - natural;
                        out.value("step", std::string(1, "CDEFGAB"[step % 7]));
                        if (alter) out.value("alter", alter);
                        out.value("octave", 3 + step / 7);
                    });
                    out.value("duration", length);
                    out.value("voice", 1);
                    out.value("type", xml::nameOf(full / length));
                    if (!steps) xml::writePlace(out, cv::Point(cvRound(c.place.x), cvRound(c.place.y)), c.page);
                });
            }
        }
    }
    if (!changes.empty()) now = changes.back();
}

void writeWords(xml::Writer& out, const SheetBar& bar, std::vector<bool>& isOpen) {
    if (!bar.label.empty()) out.element("direction", {{"placement", "above"}}, [&] { out.element("direction-type", {}, [&] { out.value("rehearsal", bar.label); }); });
    std::set<int> times{0, full};
    for (const auto& line : bar.words)
        for (const auto& w : line) times.insert(w.time);
    isOpen.resize(std::max(isOpen.size(), bar.words.size()));
    for (auto at = times.begin(); *at < full; ++at) {
        bool isFirst = true;
        for (const int length : lengthsFor(*at, *std::next(at))) {
            out.element("note", {}, [&] {
                out.empty("rest");
                out.value("duration", length);
                out.value("voice", 1);
                out.value("type", xml::nameOf(full / length));
                for (size_t v = 0; isFirst && v < bar.words.size(); v++) {
                    const auto word = std::find_if(bar.words[v].begin(), bar.words[v].end(), [&](const TimedWord& w) { return w.time == *at; });
                    if (word == bar.words[v].end()) continue;
                    out.element("lyric", {{"number", std::to_string(v + 1)}}, [&] {
                        out.value("syllabic", isOpen[v] ? (word->goesOn ? "middle" : "end") : word->goesOn ? "begin" : "single");
                        out.value("text", word->text);
                    });
                    isOpen[v] = word->goesOn;
                }
            });
            isFirst = false;
        }
    }
}

}  // namespace

std::string toMusicXml(const std::vector<std::shared_ptr<const ChordSheet>>& pages) {
    auto bars = barsOf(pages);
    if (bars.empty()) return "";
    std::vector<ChordName*> names;
    for (auto& bar : bars)
        for (auto& c : bar.chords) names.push_back(&c.name);
    translateGermanNames(names);
    const int fifths = keyOf(bars);
    xml::Writer out;
    out.text = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
    out.element("score-partwise", {{"version", "4.0"}}, [&] {
        out.element("identification", {}, [&] {
            out.element("encoding", {}, [&] { out.value("software", "Quavy"); });
            // The score view knows by this that the first part is to be strummed, see addStrumming() there.
            out.element("miscellaneous", {}, [&] { out.value("miscellaneous-field", "folk", {{"name", "quavy-strumming"}}); });
        });
        out.element("part-list", {}, [&] {
            out.element("score-part", {{"id", "strum"}}, [&] { out.value("part-name", "Chords"); });
            out.element("score-part", {{"id", "words"}}, [&] { out.value("part-name", "Words"); });
        });
        const auto writePart = [&](const char* id, const auto& write) {
            out.element("part", {{"id", id}}, [&] {
                for (size_t b = 0; b < bars.size(); b++) {
                    out.text += '\n';
                    out.element("measure", {{"number", std::to_string(b + 1)}}, [&] {
                        if (b == 0) writeStart(out, fifths);
                        write(bars[b]);
                    });
                }
            });
        };
        std::optional<SheetBar::Change> now;
        writePart("strum", [&](const SheetBar& bar) { writeChords(out, bar, now); });
        std::vector<bool> isOpen;
        writePart("words", [&](const SheetBar& bar) { writeWords(out, bar, isOpen); });
    });
    out.text += '\n';
    return std::move(out.text);
}

}  // namespace quavy
