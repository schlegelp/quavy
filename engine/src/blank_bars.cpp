#include "blank_bars.h"

#include <algorithm>
#include <cstdlib>
#include <optional>

namespace quavy {
namespace {

/** From the middle of a clef, key or time signature to its right end, in spaces of the staff. 0 for everything else, and for a key without sharps or flats. */
double halfWidth(const Symbol& s) {
    if (s.is("clef")) return 1.5;
    // About one space for each sharp or flat.
    if (s.is("keySignature")) return std::abs(s.fifths()) / 2.0;
    return s.is("timeSignature") ? 1 : 0;
}

/** A rest for the whole bar, on the middle line of each staff. Written as the model writes a printed one. */
Chord barRest(const std::vector<double>& heights, bool grand, double x) {
    const auto rest = [&](const char* position, double y) {
        Symbol s{"rest_1", blank, blank, blank, blank, position};
        s.place = cv::Point2d(x, y);
        return s;
    };
    Chord result{rest("upper", heights[2])};
    if (grand) result.push_back(rest("lower", heights[7]));
    return result;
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

/** The place of each bar line among the symbols, where it is known. */
std::vector<std::optional<double>> placesOfLines(const std::vector<Symbol>& symbols, const Staff& staff, double space) {
    std::vector<std::optional<double>> result;
    for (const auto& s : symbols)
        if (s.isBarline()) result.push_back(s.place ? std::optional(s.place->x) : std::nullopt);
    // The model's places are rough. If it saw as many lines as are printed, take the exact ones.
    const auto printed = printedLines(staff, space);
    if (printed.size() == result.size()) std::copy(printed.begin(), printed.end(), result.begin());
    return result;
}

}  // namespace

std::vector<Symbol> fillBlankBars(const std::vector<Symbol>& symbols, const Staff& staff) {
    // In spaces of the staff. The model may read one bar line twice, or the line at the start of a row. Those lie closer together.
    constexpr double narrowest = 3;
    // Signs at the start of a bar are at most this far from its left end, or from the sign before. A sign further right, such as a new clef for the next bar, stands at the end.
    constexpr double farthestSign = 6;
    // In a grand staff, the distance between both halves does not count.
    const auto& heights = staff.grid.front().y;
    const double space = (heights[4] - heights[0]) / 4;
    const auto places = placesOfLines(symbols, staff, space);
    std::vector<Chord> result;
    /** Where the bar begins, after its signs. Empty if something is printed in it, or if the place is unknown. */
    std::optional<double> left = staff.minX;
    size_t linesSeen = 0;
    for (auto& chord : toChords(symbols)) {
        if (std::any_of(chord.begin(), chord.end(), [](const Symbol& s) { return s.isTimed() || s.is("measureRest"); })) left.reset();
        if (const auto count = std::count_if(chord.begin(), chord.end(), [](const Symbol& s) { return s.isBarline(); })) {
            const auto right = places[linesSeen];
            linesSeen += static_cast<size_t>(count);
            if (left && right && *right - *left >= narrowest * space) {
                const double middle = (*left + *right) / 2;
                if (const StaffPoint* here = staff.at(middle)) result.push_back(barRest(here->y, staff.grand, middle));
            }
            left = places[linesSeen - 1];
        } else if (left) {
            for (const auto& s : chord) {
                const double half = halfWidth(s);
                if (half == 0 || !s.place || s.place->x - *left > farthestSign * space) continue;
                left = std::max(*left, s.place->x + half * space);
            }
        }
        result.push_back(std::move(chord));
    }
    return fromChords(result);
}

}  // namespace quavy
