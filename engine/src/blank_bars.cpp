#include "blank_bars.h"

#include <algorithm>
#include <cstdlib>
#include <optional>
#include <string>

namespace quavy {
namespace {

/** From the middle of a sign to its right end, in spaces of the staff. */
double halfWidth(const Symbol& s) {
    if (s.is("clef")) return 1.5;
    // About one space for each sharp or flat.
    if (s.is("keySignature_")) return std::abs(std::stoi(s.rhythm.substr(std::string("keySignature_").size()))) / 2.0;
    return s.is("timeSignature") ? 1 : 0;
}

/** As the model writes it where a rest is printed. */
Chord barRest(const Staff& staff, double x) {
    const auto& heights = staff.at(x)->y;
    const auto rest = [&](const char* position, double y) {
        Symbol s{"rest_1", blank, blank, blank, blank, position};
        s.place = cv::Point2d(x, y);
        return s;
    };
    Chord result{rest("upper", heights[2])};
    if (staff.grand) result.push_back(rest("lower", heights[7]));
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
    // A bar begins after its signs. One further to the right, such as a new clef for the next bar, stands at the end.
    constexpr double nextTo = 6;
    // In a grand staff, the distance between both halves does not count.
    const auto& heights = staff.grid.front().y;
    const double space = (heights[4] - heights[0]) / 4;
    const auto places = placesOfLines(symbols, staff, space);
    std::vector<Chord> result;
    /** Where the last bar line or sign ends. */
    std::optional<double> left = staff.minX;
    bool isBlank = true;
    size_t lines = 0;
    for (auto& chord : toChords(symbols)) {
        if (std::any_of(chord.begin(), chord.end(), [](const Symbol& s) { return s.isTimed() || s.is("measureRest"); })) isBlank = false;
        if (const auto count = std::count_if(chord.begin(), chord.end(), [](const Symbol& s) { return s.isBarline(); })) {
            const auto right = places[lines];
            lines += static_cast<size_t>(count);
            if (isBlank && left && right && *right - *left >= narrowest * space) {
                const double middle = (*left + *right) / 2;
                if (staff.at(middle)) result.push_back(barRest(staff, middle));
            }
            left = places[lines - 1];
            isBlank = true;
        } else if (isBlank && left) {
            for (const auto& s : chord)
                if (const double half = halfWidth(s); half > 0 && s.place && s.place->x - *left <= nextTo * space) left = std::max(*left, s.place->x + half * space);
        }
        result.push_back(std::move(chord));
    }
    return fromChords(result);
}

}  // namespace quavy
