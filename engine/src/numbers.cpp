// Follows homr's number_recognition.py.
#include "numbers.h"

#include <array>
#include <cmath>
#include <map>
#include <opencv2/imgproc.hpp>
#include <set>

#include "maths.h"

namespace clefcatch {
namespace {

struct Lines {
    double top = 0, unit = 1;
};
using Span = std::pair<double, double>;

/** The five lines closest to the middle of the picture. */
Lines middleLines(const Staff& staff, int height) {
    const size_t count = staff.grid.front().y.size();
    std::vector<double> ys;
    for (size_t line = 0; line < count; line++) {
        std::vector<double> at;
        for (const auto& p : staff.grid)
            if (p.y.size() == count) at.push_back(p.y[line]);
        ys.push_back(median(at));
    }
    std::vector<double> best;
    for (size_t i = 0; i + 5 <= count; i += 5) {
        const std::vector<double> group(ys.begin() + static_cast<std::ptrdiff_t>(i), ys.begin() + static_cast<std::ptrdiff_t>(i + 5));
        if (best.empty() || std::abs(mean(group) - height / 2.0) < std::abs(mean(best) - height / 2.0)) best = group;
    }
    return {best[0], median(std::vector{best[1] - best[0], best[2] - best[1], best[3] - best[2], best[4] - best[3]})};
}

constexpr int pixelsPerUnit = 8, halfWidth = 3, unitsAbove = 5, unitsBelow = 1;
constexpr int cutWidth = 2 * halfWidth * pixelsPerUnit, cutHeight = (unitsAbove + 4 + unitsBelow) * pixelsPerUnit;

cv::Mat cutAround(const cv::Mat& image, double x, const Lines& lines) {
    const double scale = pixelsPerUnit / lines.unit;
    const cv::Mat move = cv::Mat_<float>({2, 3}, {static_cast<float>(scale), 0.f, static_cast<float>(cutWidth / 2.0 - x * scale), 0.f, static_cast<float>(scale),
                                                  static_cast<float>(unitsAbove * pixelsPerUnit - lines.top * scale)});
    cv::Mat result;
    cv::warpAffine(image, result, move, {cutWidth, cutHeight}, scale < 1 ? cv::INTER_AREA : cv::INTER_LINEAR, cv::BORDER_CONSTANT, cv::Scalar(255));
    return result;
}

struct Number {
    /** 0 if there is none. */
    int value = 0;
    double chance = 0;
};

/** Index of the most likely class, and its probability. */
std::pair<int, double> mostLikely(const float* scores, int classes) {
    const float* top = std::max_element(scores, scores + classes);
    double sum = 0;
    for (int i = 0; i < classes; i++) sum += std::exp(static_cast<double>(scores[i]) - *top);
    return {static_cast<int>(top - scores), 1 / sum};
}

/** The model gives one digit per slot, aligned to the right. Class 0 is an empty slot. */
Number toNumber(const float* scores, int slots) {
    constexpr int classes = 11;
    Number result{0, 1};
    bool started = false, valid = true;
    for (int s = 0; s < slots; s++) {
        const auto [digit, chance] = mostLikely(scores + s * classes, classes);
        result.chance *= chance;
        if (digit == 0) valid &= !started;  // no gaps within a number
        else {
            valid &= started || digit > 1;  // no leading zero
            result.value = result.value * 10 + digit - 1;
            started = true;
        }
    }
    if (!valid) result.value = 0;
    return result;
}

struct Reading {
    Number above, count;
    int below = 0;
    double timeChance = 0;
};

std::vector<Reading> readCuts(Model& model, const std::vector<cv::Mat>& cuts) {
    if (cuts.empty()) return {};
    std::vector<float> pixels;
    for (const auto& cut : cuts)
        for (int y = 0; y < cut.rows; y++)
            for (int x = 0; x < cut.cols; x++) pixels.push_back(static_cast<float>(cut.at<uchar>(y, x)) / 255.f);
    std::vector<Ort::Value> values;
    values.push_back(Model::tensor(pixels, {static_cast<int64_t>(cuts.size()), 1, cutHeight, cutWidth}));
    const auto output = model.run({"crops"}, values, {"numerator", "denominator", "count"});
    static constexpr std::array beatTypes{0, 1, 2, 4, 8, 16, 32};
    std::vector<Reading> result;
    for (size_t i = 0; i < cuts.size(); i++) {
        Reading r;
        r.above = toNumber(output[0].GetTensorData<float>() + i * 22, 2);
        r.count = toNumber(output[2].GetTensorData<float>() + i * 33, 3);
        const auto [type, chance] = mostLikely(output[1].GetTensorData<float>() + i * beatTypes.size(), static_cast<int>(beatTypes.size()));
        r.below = beatTypes[static_cast<size_t>(type)];
        r.timeChance = r.above.chance * chance;
        result.push_back(r);
    }
    return result;
}

constexpr double minChance = 0.6;

void readTimeSignatures(Model& model, const cv::Mat& image, const Lines& lines, std::vector<Symbol>& symbols) {
    std::vector<Symbol*> times;
    std::vector<cv::Mat> cuts;
    for (auto& s : symbols) {
        if (!s.is("timeSignature/") || !s.place) continue;
        times.push_back(&s);
        cuts.push_back(cutAround(image, s.place->x, lines));
    }
    const auto readings = readCuts(model, cuts);
    for (size_t i = 0; i < times.size(); i++) {
        const auto& r = readings[i];
        const bool usual = r.below == 2 || r.below == 4 || r.below == 8 || r.below == 16;
        if (r.above.value && usual && r.timeChance >= minChance)
            times[i]->rhythm = "timeSignature" + std::to_string(r.above.value) + "/" + std::to_string(r.below);
    }
}

// ------------------------------------------------ Rests over several bars

bool isOneBarline(const Symbol& s) {
    static const std::set<std::string> kinds{"barline", "doublebarline", "bolddoublebarline", "repeatStart", "repeatEnd", "repeatEndStart"};
    return kinds.contains(s.rhythm);
}
bool takesTime(const Symbol& s) { return s.isTimed() && !s.isGrace(); }

/** The numbers of the symbols in each bar. */
std::vector<std::vector<size_t>> barsOf(const std::vector<Symbol>& symbols) {
    std::vector<std::vector<size_t>> bars(1);
    const auto hasTime = [&](const std::vector<size_t>& bar) { return std::any_of(bar.begin(), bar.end(), [&](size_t i) { return takesTime(symbols[i]); }); };
    for (size_t i = 0; i < symbols.size(); i++) {
        if (!isOneBarline(symbols[i])) bars.back().push_back(i);
        else if (hasTime(bars.back())) bars.emplace_back();
    }
    std::erase_if(bars, [&](const auto& bar) { return !hasTime(bar); });
    return bars;
}

/** From where to where the staff lines are visible. */
Span visiblePart(const cv::Mat& image, const Lines& lines) {
    cv::Mat ink;
    cv::threshold(image, ink, 0, 1, cv::THRESH_BINARY_INV | cv::THRESH_OTSU);
    cv::Mat found(1, image.cols, CV_8U, cv::Scalar(0));
    for (int x = 0; x < image.cols; x++) {
        int count = 0;
        for (int i = 0; i < 5; i++) count += ink.at<uchar>(std::clamp(roundEven(lines.top + i * lines.unit), 0, image.rows - 1), x);
        found.at<uchar>(0, x) = count >= 3;
    }
    cv::morphologyEx(found, found, cv::MORPH_CLOSE, cv::Mat::ones(1, std::max(1, roundEven(lines.unit)), CV_8U));
    int first = -1, last = -1;
    for (int x = 0; x < found.cols; x++) {
        if (!found.at<uchar>(0, x)) continue;
        if (first < 0) first = x;
        last = x;
    }
    return first < 0 ? Span(0, image.cols) : Span(first, last);
}

/** Where each bar lies in the picture. */
std::vector<Span> barSpans(const cv::Mat& image, const Lines& lines, const Staff& staff, const std::vector<Symbol>& symbols) {
    const auto [start, end] = visiblePart(image, lines);
    std::vector<double> edges;
    for (const auto& b : staff.barLines)
        if (start + 4 * lines.unit < b.x && b.x < end - 2 * lines.unit) edges.push_back(b.x);
    std::sort(edges.begin(), edges.end());
    edges.insert(edges.begin(), start);
    edges.push_back(end);
    std::vector<Span> spans;
    for (size_t i = 0; i + 1 < edges.size(); i++)
        if (edges[i + 1] - edges[i] > 2 * lines.unit) spans.emplace_back(edges[i], edges[i + 1]);
    // A bar line before the first note, such as a repeat sign, has no bar before it.
    for (const auto& s : symbols) {
        if (takesTime(s)) break;
        if (!isOneBarline(s)) continue;
        if (!spans.empty()) spans.erase(spans.begin());
        break;
    }
    return spans;
}

/** The longest rest, if the bar has only rests and that one fills it. */
std::optional<size_t> fullBarRest(const std::vector<Symbol>& symbols, const std::vector<size_t>& bar, std::optional<Fraction> typical) {
    std::optional<size_t> longest;
    for (size_t i : bar) {
        const Symbol& s = symbols[i];
        if (!takesTime(s)) continue;
        if (!s.is("rest")) return std::nullopt;
        if (!longest || (!symbols[*longest].isMultiRest() && (s.isMultiRest() || s.duration().length > symbols[*longest].duration().length))) longest = i;
    }
    if (!longest || symbols[*longest].isMultiRest()) return longest;
    const Fraction length = symbols[*longest].duration().length;
    return length >= Fraction(1, 2) || (typical && length >= *typical) ? longest : std::nullopt;
}

void readLongRests(Model& model, const cv::Mat& image, const Lines& lines, const Staff& staff, std::vector<Symbol>& symbols) {
    const auto bars = barsOf(symbols);
    const auto spans = barSpans(image, lines, staff, symbols);
    const bool spansMatch = spans.size() == bars.size();
    std::vector<Fraction> lengths;
    for (const auto& bar : bars) {
        Fraction total;
        int count = 0;
        for (size_t i : bar) {
            if (!takesTime(symbols[i])) continue;
            total += symbols[i].duration().length;
            count++;
        }
        if (count > 1) lengths.push_back(total);
    }
    std::sort(lengths.begin(), lengths.end());
    const auto typical = lengths.empty() ? std::nullopt : std::optional(lengths[lengths.size() / 2]);

    struct Rest {
        size_t symbol, bar;
        std::optional<Span> span;
        Number number;
    };
    std::vector<Rest> rests;
    for (size_t b = 0; b < bars.size(); b++) {
        const auto rest = fullBarRest(symbols, bars[b], typical);
        if (!rest) continue;
        std::optional<Span> span;
        if (spansMatch) span = spans[b];
        else if (const auto& place = symbols[*rest].place)
            for (const auto& s : spans)
                if (!span && s.first <= place->x && place->x <= s.second) span = s;
        if (span) {
            // The number stands above the middle of the bar, not counting clef, key and time signature.
            double start = -1;
            for (size_t i : bars[b]) {
                const Symbol& s = symbols[i];
                if ((s.is("clef") || s.is("keySignature") || s.is("timeSignature")) && s.place && s.place->x > span->first) start = std::max(start, s.place->x);
            }
            if (start >= 0) span->first = start + 1.5 * lines.unit;
        }
        rests.push_back({*rest, b, span, {}});
    }
    // If two rests seem to be in the same place, we don't know which one the number belongs to.
    std::vector<Rest*> readable;
    std::vector<cv::Mat> cuts;
    for (auto& r : rests) {
        if (!r.span) continue;
        if (!spansMatch && std::count_if(rests.begin(), rests.end(), [&](const Rest& other) { return other.span == r.span; }) != 1) continue;
        readable.push_back(&r);
        cuts.push_back(cutAround(image, (r.span->first + r.span->second) / 2, lines));
    }
    const auto readings = readCuts(model, cuts);
    for (size_t i = 0; i < readable.size(); i++)
        if (readings[i].count.chance >= minChance) readable[i]->number = readings[i].count;

    std::set<size_t> dropped;
    for (const auto& r : rests) {
        Symbol& rest = symbols[r.symbol];
        int number = r.number.value;
        if (number < 1) {
            if (!rest.isMultiRest()) continue;
            number = 1;  // It is a long rest, but we can't tell how long.
        }
        // Other rests in this bar were misread parts of the same sign.
        for (size_t i : bars[r.bar])
            if (i != r.symbol && (symbols[i].is("rest") || symbols[i].is("chord"))) dropped.insert(i);
        if (number > 1) rest.rhythm = "rest_" + std::to_string(number) + "m";
        else {
            rest.rhythm = "measureRest";
            rest.pitch = rest.lift = rest.articulation = rest.slur = none;
        }
    }
    std::vector<Symbol> kept;
    for (size_t i = 0; i < symbols.size(); i++)
        if (!dropped.contains(i)) kept.push_back(std::move(symbols[i]));
    symbols = std::move(kept);
}

}  // namespace

std::vector<Symbol> readNumbers(Model& model, const StaffImage& staff, std::vector<Symbol> symbols) {
    const Lines lines = middleLines(staff.staff, staff.image.rows);
    if (lines.unit <= 0) return symbols;
    readTimeSignatures(model, staff.image, lines, symbols);
    if (!staff.staff.grand) readLongRests(model, staff.image, lines, staff.staff, symbols);
    return symbols;
}

}  // namespace clefcatch
