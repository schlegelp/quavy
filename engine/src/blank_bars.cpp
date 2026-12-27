#include "blank_bars.h"

#include <algorithm>
#include <cstdlib>
#include <optional>

namespace quavy {
namespace {

/** From the middle of a clef, key or time signature to its right end, in spaces of the staff. Nothing for other symbols. */
std::optional<double> halfWidth(const Symbol& s) {
    if (s.is("clef")) return 1.5;
    // About one space for each sharp or flat. Naturals that end the last key are not known here.
    if (s.is("keySignature")) return std::abs(s.fifths()) / 2.0;
    if (s.is("timeSignature")) return 1;
    return std::nullopt;
}

/** Where bar lines are printed, without the one at the start of the row. The two lines of a double bar line count as one. */
std::vector<double> printedLines(const Staff& staff, double space) {
    std::vector<double> all, result;
    for (const auto& line : staff.barLines) all.push_back(line.x);
    std::sort(all.begin(), all.end());
    double last = staff.minX;
    for (double x : all) {
        if (x - last > 2 * space) result.push_back(x);
        last = x;
    }
    return result;
}

/** The bar lines among the symbols. */
struct Lines {
    /** Where they are known. */
    std::vector<std::optional<double>> places;
    /** More than are printed, as far as we can tell. So the model may have read one twice. */
    bool tooMany = false;
};

Lines linesAmong(const std::vector<Symbol>& symbols, const Staff& staff, double space) {
    Lines result;
    for (const auto& s : symbols)
        if (s.isBarline()) result.places.push_back(s.place ? std::optional(s.place->x) : std::nullopt);
    // Before all other symbols, it is the line at the start of the row.
    const std::ptrdiff_t first = !symbols.empty() && symbols.front().isBarline() ? 1 : 0;
    if (first) result.places.front() = staff.minX;
    // The model's places are rough. If it saw as many lines as are printed, take the exact ones.
    const auto printed = printedLines(staff, space);
    const size_t expected = printed.size() + static_cast<size_t>(first);
    if (expected == result.places.size()) std::copy(printed.begin(), printed.end(), result.places.begin() + first);
    result.tooMany = result.places.size() > expected;
    return result;
}

struct Gap {
    double from = 0, to = 0;
    double width() const { return to - from; }
};

}  // namespace

std::vector<Symbol> fillBlankBars(const std::vector<Symbol>& symbols, const Staff& staff) {
    // In a grand staff, the distance between both halves does not count.
    const auto& heights = staff.grid.front().y;
    const double space = (heights[4] - heights[0]) / 4;
    const auto [places, tooMany] = linesAmong(symbols, staff, space);
    // How much room a blank bar has at least, in spaces of the staff. Two readings of one bar line lie closer together.
    const double narrowest = tooMany ? 6 : 3;
    // Between signs and a repeat sign that starts there, it may be room for up to seven naturals instead.
    constexpr double narrowestBeforeRepeat = 10;
    std::vector<Chord> result;
    /** The right end of the last bar line or sign. Empty if there are notes or rests in the bar, or if the place is unknown. */
    std::optional<double> left = staff.minX;
    Gap widest;
    bool hasSigns = false;
    /** Where a rest for this bar belongs in the result: after its signs, but before the end of a first or second ending. */
    size_t start = 0;
    const auto goTo = [&](double from, double to) {
        if (const Gap gap{*left, from}; gap.width() > widest.width()) widest = gap;
        left = std::max(*left, to);
    };
    size_t linesSeen = 0;
    for (auto& chord : toChords(symbols)) {
        if (std::any_of(chord.begin(), chord.end(), [](const Symbol& s) { return s.isNoteOrRest(); })) left.reset();
        if (const auto count = std::count_if(chord.begin(), chord.end(), [](const Symbol& s) { return s.isBarline(); })) {
            const auto right = places[linesSeen];
            linesSeen += static_cast<size_t>(count);
            if (left && right) {
                goTo(*right, *right);
                const bool startsRepeat = std::any_of(chord.begin(), chord.end(), [](const Symbol& s) { return s.is("repeatStart"); });
                if (widest.width() >= (hasSigns && startsRepeat ? narrowestBeforeRepeat : narrowest) * space) {
                    Chord rests = barRest(staff.grand);
                    const double middle = (widest.from + widest.to) / 2;
                    if (const StaffPoint* here = staff.at(middle))
                        for (auto& rest : rests) rest.place = cv::Point2d(middle, here->y[rest.isLower() ? 7 : 2]);
                    result.insert(result.begin() + static_cast<std::ptrdiff_t>(start), std::move(rests));
                }
            }
            left = places[linesSeen - 1];
            widest = {};
            hasSigns = false;
            start = result.size() + 1;
        } else if (left) {
            for (const auto& s : chord) {
                const auto half = halfWidth(s);
                if (!half) continue;
                hasSigns = true;
                start = result.size() + 1;
                if (s.place) goTo(s.place->x - *half * space, s.place->x + *half * space);
            }
        }
        result.push_back(std::move(chord));
    }
    return fromChords(result);
}

}  // namespace quavy
