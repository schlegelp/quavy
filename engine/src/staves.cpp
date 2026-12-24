// Follows homr's staff_detection.py and find_peaks.py.
//
// The idea: a clef or bar line that crosses exactly five parallel lines is an
// "anchor", a place where there is surely a staff. From each anchor we follow
// the lines to the left and right.
#include "staves.h"

#include <map>
#include <memory>
#include <numeric>
#include <opencv2/imgproc.hpp>
#include <optional>
#include <set>
#include <tuple>

#include "maths.h"

namespace clefcatch {
namespace {

constexpr size_t linesPerStaff = 5;

double maxGap(double unit) { return 5 * unit; }

struct Range {
    int start = 0, stop = 0;
};

template <typename T, typename Key>
void sortBy(std::vector<T>& items, Key key) {
    std::stable_sort(items.begin(), items.end(), [&](const T& a, const T& b) { return key(a) < key(b); });
}

/** One staff line, made of pieces from left to right. */
struct Line {
    std::vector<Shape> pieces;
    std::set<int> ids;
    double minX = 0, maxX = 0, minY = 0, maxY = 0;

    explicit Line(std::vector<Shape> from) : pieces(std::move(from)) {
        sortBy(pieces, [](const Shape& s) { return s.x; });
        minX = minY = 1e18;
        maxX = maxY = -1e18;
        for (const auto& p : pieces) {
            ids.insert(p.id);
            minX = std::min(minX, p.left());
            maxX = std::max(maxX, p.right());
            minY = std::min(minY, p.top());
            maxY = std::max(maxY, p.bottom());
        }
    }

    const Shape* at(double x) const {
        constexpr double tolerance = 10;
        for (const auto& p : pieces)
            if (x >= p.left() - tolerance && x <= p.right() + tolerance) return &p;
        return nullptr;
    }

    double heightAt(double x) const {
        const Shape* piece = at(x);
        return (piece ? *piece : pieces.front()).centreAt(x);
    }

    bool contains(const Line& other) const { return std::includes(ids.begin(), ids.end(), other.ids.begin(), other.ids.end()); }

    Line mergedWith(const Line& other) const {
        auto all = pieces;
        auto known = ids;
        for (const auto& p : other.pieces)
            if (known.insert(p.id).second) all.push_back(p);
        return Line(std::move(all));
    }
};

struct Anchor {
    std::vector<Line> lines;
    Shape symbol;
    double unit = 0;
    Range zone;

    Anchor(std::vector<Line> from, Shape at) : lines(std::move(from)), symbol(std::move(at)) {
        std::vector<double> heights;
        double top = 1e18, bottom = -1e18;
        for (const auto& line : lines) {
            heights.push_back(line.pieces.front().centreAt(symbol.x));
            top = std::min(top, line.minY);
            bottom = std::max(bottom, line.maxY);
        }
        std::sort(heights.begin(), heights.end());
        std::vector<double> gaps;
        for (size_t i = 1; i < heights.size(); i++) gaps.push_back(std::abs(heights[i] - heights[i - 1]));
        unit = mean(gaps);
        constexpr int ledgerLines = 5;
        zone = {static_cast<int>(top - ledgerLines * unit), static_cast<int>(bottom + ledgerLines * unit)};
    }
};

/** A staff as found: lines can have gaps and different ends. */
struct Draft {
    std::vector<Line> lines;
    std::vector<Anchor> anchors;

    Draft mergedWith(const Draft& other) const {
        Draft result;
        for (size_t i = 0; i < lines.size(); i++) result.lines.push_back(other.lines[i].mergedWith(lines[i]));
        result.anchors = anchors;
        result.anchors.insert(result.anchors.end(), other.anchors.begin(), other.anchors.end());
        return result;
    }
};

struct RawStaff : Draft {
    Shape box;

    explicit RawStaff(Draft draft) : Draft(std::move(draft)) {
        std::vector<cv::Point> all;
        for (const auto& line : lines)
            for (const auto& piece : line.pieces) all.insert(all.end(), piece.contour->begin(), piece.contour->end());
        box = Shape::boxAround(std::move(all));
    }
};

/** True if one line, continued to the middle between both pieces, meets the other. */
bool continues(const Shape& a, const Shape& b, double unit) {
    const Shape& left = a.x > b.x ? b : a;
    const Shape& right = a.x > b.x ? a : b;
    const double middle = (left.x + right.x) * 0.5;
    if (middle - left.x - std::floor(left.width / 2) > maxGap(unit) || right.x - middle - std::floor(right.width / 2) > maxGap(unit)) return false;
    const double leftY = (middle - left.x) * std::tan(left.angle * CV_PI / 180.0) + left.y;
    const double rightY = (middle - right.x) * std::tan(right.angle * CV_PI / 180.0) + right.y;
    return std::abs(leftY - rightY) <= unit / 3;
}

/** Joins pieces into lines, from left to right. Returns the lines from top to bottom. */
std::vector<Line> connect(std::vector<const Shape*> pieces, double unit) {
    using Chain = std::shared_ptr<std::vector<const Shape*>>;
    std::stable_sort(pieces.begin(), pieces.end(), [](const Shape* a, const Shape* b) { return a->left() > b->left(); });
    std::vector<Chain> chains, active;
    double cleanedAt = 0;
    for (auto it = pieces.rbegin(); it != pieces.rend(); ++it) {
        const Shape* piece = *it;
        const double x = piece->left();
        if (x - cleanedAt > maxGap(unit)) {
            // Lines that ended too far to the left can't be continued any more.
            std::erase_if(active, [&](const Chain& c) { return !(x - c->back()->right() < maxGap(unit)); });
            cleanedAt = x;
        }
        if (piece->width < unit / 5) continue;
        bool connected = false;
        for (auto& chain : active) {
            if (continues(*chain->back(), *piece, unit)) {
                chain->push_back(piece);
                connected = true;
            }
        }
        if (!connected) {
            chains.push_back(std::make_shared<std::vector<const Shape*>>(1, piece));
            active.push_back(chains.back());
        }
    }
    sortBy(chains, [](const Chain& c) { return c->front()->y; });
    std::vector<Line> lines;
    for (const auto& chain : chains) {
        std::vector<Shape> copy;
        for (const Shape* s : *chain) copy.push_back(*s);
        lines.emplace_back(std::move(copy));
    }
    return lines;
}

bool areParallel(const std::vector<Line>& lines, double unit) {
    std::vector<double> angles;
    for (const auto& line : lines)
        for (const auto& p : line.pieces) angles.push_back(p.angle);
    if (angles.empty()) return false;
    const double average = mean(angles);
    for (const auto& line : lines)
        for (const auto& p : line.pieces)
            if (std::abs(p.angle - average) > 10 && p.width > 2 * unit) return false;
    return true;
}

/** True if two lines swap their order somewhere in the stretch that they share. */
bool areCrossing(const std::vector<Line>& lines) {
    for (size_t i = 0; i < lines.size(); i++) {
        for (size_t j = i + 1; j < lines.size(); j++) {
            const double start = std::max(lines[i].minX, lines[j].minX), stop = std::min(lines[i].maxX, lines[j].maxX);
            if (start >= stop) continue;
            const double first = lines[i].heightAt(start) - lines[j].heightAt(start);
            const double last = lines[i].heightAt(stop) - lines[j].heightAt(stop);
            if (first == 0 || last == 0 || (first > 0) != (last > 0)) return true;
        }
    }
    return false;
}

bool isCentredOnALine(const Shape& symbol, const std::vector<Line>& lines, double unit) {
    return std::any_of(lines.begin(), lines.end(), [&](const Line& line) {
        const Shape* piece = line.at(symbol.x);
        return piece && std::abs(piece->centreAt(symbol.x) - symbol.y) < unit;
    });
}

std::vector<Anchor> findAnchors(const std::vector<Shape>& fragments, const std::vector<Shape>& symbols, bool areClefs) {
    // The symbol itself hides the lines, so look a little to both sides as well.
    static const std::vector<int> besideClef{-10, 0, 10, 30, 60, 80}, besideBarLine{-10, -5, 0, 5, 10};
    std::vector<Anchor> result;
    for (const auto& centre : symbols) {
        for (int offset : areClefs ? besideClef : besideBarLine) {
            const Shape symbol = offset ? centre.moved(offset) : centre;
            const int unit = roundEven(symbol.height / (linesPerStaff - 1));
            const Shape taller = symbol.taller(unit);
            std::vector<const Shape*> crossing;
            for (const auto& f : fragments)
                if (f.intersects(taller)) crossing.push_back(&f);
            auto lines = connect(crossing, unit);
            if (lines.size() > linesPerStaff) std::erase_if(lines, [&](const Line& l) { return !(l.maxX - l.minX > 2 * unit); });
            if (lines.size() != linesPerStaff || !areParallel(lines, unit) || areCrossing(lines)) continue;
            if (!areClefs && !isCentredOnALine(symbol, lines, unit)) continue;
            result.emplace_back(std::move(lines), symbol);
        }
    }
    return result;
}

std::vector<Anchor> withoutUnusualSizes(std::vector<Anchor> anchors) {
    std::vector<double> units;
    for (const auto& a : anchors) units.push_back(a.unit);
    const double average = mean(units), spread = deviation(units);
    // The tiny margin keeps equal sizes from being dropped through rounding.
    std::erase_if(anchors, [&](const Anchor& a) { return std::abs(a.unit - average) > 3 * spread + 1e-9; });
    return anchors;
}

/** True when the anchor lies on these lines, and on no line with another number. */
bool fitsLines(const Anchor& anchor, const std::vector<Line>& lines) {
    bool matched = false;
    for (size_t i = 0; i < anchor.lines.size(); i++) {
        for (size_t j = 0; j < lines.size(); j++) {
            if (!lines[j].contains(anchor.lines[i])) continue;
            if (i != j) return false;
            matched = true;
        }
    }
    return matched;
}

/** Follows the lines of every anchor across the page. */
std::vector<RawStaff> followLines(const std::vector<Anchor>& anchors, const std::vector<Shape>& fragments) {
    std::vector<std::shared_ptr<Draft>> staves;
    for (const auto& anchor : anchors) {
        const auto existing = std::find_if(staves.begin(), staves.end(), [&](const auto& staff) {
            for (size_t i = 0; i < anchor.lines.size(); i++)
                if (staff->lines[i].contains(anchor.lines[i])) return true;
            return false;
        });
        std::vector<const Shape*> nearby;
        for (const auto& f : fragments)
            if (f.y >= anchor.zone.start && f.y <= anchor.zone.stop) nearby.push_back(&f);
        const auto connected = connect(nearby, anchor.unit);

        Draft draft;
        draft.anchors = {anchor};
        for (const auto& line : anchor.lines) {
            std::vector<const Line*> matches;
            for (const auto& c : connected)
                if (c.contains(line)) matches.push_back(&c);
            draft.lines.push_back(matches.size() == 1 ? *matches[0] : line);
        }
        if (existing != staves.end()) {
            auto merged = std::make_shared<Draft>((*existing)->mergedWith(draft));
            staves.erase(existing);
            staves.push_back(std::move(merged));
            continue;
        }

        // Anchors come in no fixed order. A new staff that starts further left
        // can run across earlier ones, which then belong to it.
        std::vector<std::shared_ptr<Draft>> covered;
        for (const auto& staff : staves) {
            const auto& own = staff->anchors;
            if (std::any_of(own.begin(), own.end(), [&](const Anchor& a) { return fitsLines(a, draft.lines); })) covered.push_back(staff);
        }
        const auto isCovered = [&](const auto& staff) { return std::find(covered.begin(), covered.end(), staff) != covered.end(); };
        if (!covered.empty()) {
            // A staff further left that isn't covered probably has the clef, so
            // it should win later on. In that case don't merge.
            const RawStaff raw(draft);
            const bool conflict = std::any_of(staves.begin(), staves.end(), [&](const auto& staff) {
                if (isCovered(staff)) return false;
                const RawStaff other(*staff);
                return other.box.left() < raw.box.left() && raw.box.touches(other.box);
            });
            if (conflict) covered.clear();
        }
        if (covered.empty()) {
            staves.push_back(std::make_shared<Draft>(std::move(draft)));
            continue;
        }
        Draft merged = *covered[0];
        for (size_t i = 1; i < covered.size(); i++) merged = merged.mergedWith(*covered[i]);
        merged = merged.mergedWith(draft);
        std::erase_if(staves, isCovered);
        staves.push_back(std::make_shared<Draft>(std::move(merged)));
    }
    std::vector<RawStaff> result;
    for (const auto& staff : staves) result.emplace_back(*staff);
    return result;
}

/** Where staves lie on top of each other, keeps the one with the most anchors. */
std::vector<RawStaff> withoutDuplicates(const std::vector<RawStaff>& staves) {
    std::vector<RawStaff> result;
    for (const auto& staff : staves) {
        std::vector<size_t> overlapping;
        for (size_t i = 0; i < result.size(); i++)
            if (staff.box.touches(result[i].box)) overlapping.push_back(i);
        if (overlapping.empty()) result.push_back(staff);
        else if (overlapping.size() == 1 && result[overlapping[0]].anchors.size() < staff.anchors.size()) {
            result.erase(result.begin() + static_cast<std::ptrdiff_t>(overlapping[0]));
            result.push_back(staff);
        }
    }
    return result;
}

/** False for the empty gutter between two book pages. */
bool gapHasInk(const Shape& left, const Shape& right, const cv::Mat& ink) {
    const cv::Rect gap(cv::Point(std::max(static_cast<int>(left.right()), 0), std::max(static_cast<int>(std::min(left.top(), right.top())), 0)),
                       cv::Point(static_cast<int>(right.left()), static_cast<int>(std::max(left.bottom(), right.bottom()))));
    if (static_cast<int>(right.left()) <= std::max(static_cast<int>(left.right()), 0)) return true;
    const cv::Rect inside = gap & cv::Rect({0, 0}, ink.size());
    if (inside.empty()) return false;
    cv::Mat columns;
    cv::reduce(ink(inside), columns, 0, cv::REDUCE_MAX);
    return cv::countNonZero(columns) >= 0.5 * inside.width;
}

/** True if right continues left after a short gap. One of the five lines may be off. */
bool sameRow(const RawStaff& left, const RawStaff& right) {
    std::vector<double> units;
    for (const auto* staff : {&left, &right})
        for (const auto& a : staff->anchors) units.push_back(a.unit);
    const double unit = mean(units), gap = right.box.left() - left.box.right();
    if (unit <= 0 || gap < 0 || gap > 15 * unit) return false;
    size_t matching = 0;
    for (size_t i = 0; i < left.lines.size(); i++) {
        const double a = left.lines[i].pieces.back().centreAt(left.lines[i].maxX);
        const double b = right.lines[i].pieces.front().centreAt(right.lines[i].minX);
        if (std::abs(a - b) <= unit / 2) matching++;
    }
    return matching >= linesPerStaff - 1;
}

std::vector<RawStaff> joinRows(std::vector<RawStaff> staves, const cv::Mat& ink) {
    sortBy(staves, [](const RawStaff& s) { return s.box.left(); });
    for (size_t i = 0; i < staves.size();) {
        size_t j = i + 1;
        while (j < staves.size() && !(sameRow(staves[i], staves[j]) && gapHasInk(staves[i].box, staves[j].box, ink))) j++;
        if (j == staves.size()) {
            i++;
            continue;
        }
        staves[i] = RawStaff(staves[i].mergedWith(staves[j]));
        staves.erase(staves.begin() + static_cast<std::ptrdiff_t>(j));
    }
    return staves;
}

// ------------------------------------------------ Staves without a known clef

/** Peaks that stand out by at least 1 and are at least `distance` apart; the highest win. */
std::vector<int> findPeaks(const std::vector<double>& v, double distance) {
    std::vector<int> peaks;
    const int n = static_cast<int>(v.size());
    const auto at = [&](int i) { return v[static_cast<size_t>(i)]; };
    for (int i = 1; i < n - 1;) {
        if (at(i) < at(i - 1)) {
            i++;
            continue;
        }
        int end = i;
        while (end < n - 1 && at(end) == at(end + 1)) end++;
        if (end < n - 1 && at(end) > at(end + 1)) peaks.push_back((i + end) / 2);
        i = end + 1;
    }
    std::erase_if(peaks, [&](int p) {
        if (at(p) < 0) return true;
        double left = at(p), right = at(p);
        for (int k = p - 1; k >= 0 && at(k) <= at(p); k--) left = std::min(left, at(k));
        for (int k = p + 1; k < n && at(k) <= at(p); k++) right = std::min(right, at(k));
        return at(p) - std::max(left, right) < 1;
    });
    auto byHeight = peaks;
    sortBy(byHeight, at);
    std::reverse(byHeight.begin(), byHeight.end());
    std::vector<int> kept;
    for (int p : byHeight)
        if (std::all_of(kept.begin(), kept.end(), [&](int k) { return std::abs(k - p) >= distance; })) kept.push_back(p);
    std::sort(kept.begin(), kept.end());
    return kept;
}

/** Looks for groups of exactly five evenly spaced lines in narrow vertical strips. */
std::vector<Shape> findFiveLines(const cv::Mat& staffMask, const std::vector<Range>& strips, double unit) {
    std::vector<Shape> result;
    for (const auto& strip : strips) {
        if (strip.stop <= strip.start) continue;
        std::vector<double> ink(1, 0.0);
        for (int y = 0; y < staffMask.rows; y++) ink.push_back(cv::countNonZero(staffMask.row(y).colRange(strip.start, strip.stop)));
        ink.push_back(0);
        const double average = mean(ink), spread = deviation(ink);
        if (spread == 0) continue;
        for (double& v : ink) v = (v - average) / spread;
        auto peaks = findPeaks(ink, 0.7 * unit);
        if (peaks.size() < linesPerStaff) continue;
        std::vector<double> gaps;
        for (size_t i = 1; i < peaks.size(); i++) gaps.push_back(peaks[i] - peaks[i - 1]);
        auto smallest = gaps;
        std::sort(smallest.begin(), smallest.end());
        smallest.resize(std::min(smallest.size(), static_cast<size_t>(std::max(5, roundEven(static_cast<double>(peaks.size()) * 0.2)))));
        const double limit = mean(smallest) * 1.5;
        for (size_t start = 0, i = 1; i <= peaks.size(); i++) {
            if (i < peaks.size() && gaps[i - 1] <= limit) continue;
            if (i - start == linesPerStaff) {
                // Minus one for the zero that was put in front.
                const int top = peaks[start] - 1, bottom = peaks[i - 1] - 1, width = strip.stop - strip.start;
                result.push_back(Shape::box(static_cast<int>(strip.start + width / 2.0), static_cast<int>((top + bottom) / 2.0), width, bottom - top, 0));
            }
            start = i;
        }
    }
    return result;
}

double averageUnit(const std::vector<Anchor>& anchors) {
    std::vector<double> units;
    for (const auto& a : anchors) units.push_back(a.unit);
    return mean(units);
}

/** Clefs line up below each other, so looks for missed ones above and below those found. */
std::vector<Shape> guessOtherClefs(const std::vector<Anchor>& clefAnchors, const cv::Mat& staffMask) {
    if (clefAnchors.empty()) return {};
    std::vector<Range> ranges;
    std::vector<Shape> known;
    for (const auto& a : clefAnchors) {
        ranges.push_back({std::max(static_cast<int>(a.symbol.left()), 0), std::min(static_cast<int>(a.symbol.right() + 10), staffMask.cols)});
        known.push_back(a.symbol);
    }
    sortBy(ranges, [](const Range& r) { return r.start; });
    std::vector<Range> strips;
    for (const auto& r : ranges) {
        if (!strips.empty() && r.start < strips.back().stop) strips.back().stop = r.stop;
        else strips.push_back(r);
    }
    auto found = findFiveLines(staffMask, strips, averageUnit(clefAnchors));
    std::erase_if(found, [&](const Shape& s) { return s.touchesAny(known); });
    return found;
}

using Column = std::pair<double, double>;

/** The horizontal stretch that the long staves cover. */
Column mainColumn(const std::vector<Column>& extents) {
    double longest = 0;
    for (const auto& [l, r] : extents) longest = std::max(longest, r - l);
    std::vector<double> lefts, rights;
    for (const auto& [l, r] : extents) {
        if (r - l < 0.75 * longest) continue;
        lefts.push_back(l);
        rights.push_back(r);
    }
    return {median(lefts), median(rights)};
}

double shareInColumn(double left, double right, const Column& column) {
    return right > left ? (std::min(right, column.second) - std::max(left, column.first)) / (right - left) : 0;
}

std::vector<RawStaff> findStavesWithoutClef(const std::vector<RawStaff>& staves, const std::vector<Anchor>& clefAnchors,
                                            const std::vector<Shape>& fragments, const cv::Mat& staffMask) {
    if (staves.empty() || clefAnchors.empty()) return {};
    const double unit = averageUnit(clefAnchors);
    const int stripWidth = std::max(10, static_cast<int>(2 * unit));
    std::vector<Range> strips;
    for (double share : {0.2, 0.35, 0.5, 0.65, 0.8}) {
        const int start = static_cast<int>(share * staffMask.cols);
        strips.push_back({start, std::min(staffMask.cols, start + stripWidth)});
    }
    std::vector<Shape> known;
    std::vector<Column> extents;
    for (const auto& s : staves) {
        known.push_back(s.box);
        extents.emplace_back(s.box.left(), s.box.right());
    }
    auto places = findFiveLines(staffMask, strips, unit);
    std::erase_if(places, [&](const Shape& s) { return s.touchesAny(known); });
    auto found = withoutDuplicates(followLines(withoutUnusualSizes(findAnchors(fragments, places, true)), fragments));
    const Column column = mainColumn(extents);
    std::erase_if(found, [&](const RawStaff& s) {
        const double l = s.box.left(), r = s.box.right();
        return r - l < (column.second - column.first) / 2 || shareInColumn(l, r, column) < 0.9 || s.box.touchesAny(known);
    });
    return found;
}

// ------------------------------------------------ Regular grid along each staff

constexpr int gridStep = 10;

/** Walks away from an anchor and notes the height of all five lines at each step. */
std::vector<StaffPoint> sample(const Anchor& anchor, const RawStaff& staff, const std::vector<int>& places) {
    std::vector<double> previous;
    for (const auto& line : anchor.lines) previous.push_back(line.pieces.front().centreAt(anchor.symbol.x));
    std::vector<StaffPoint> result;
    for (int x : places) {
        std::array<std::optional<double>, linesPerStaff> heights;
        std::vector<double> known, angles;
        for (size_t i = 0; i < linesPerStaff; i++) {
            const Shape* piece = staff.lines[i].at(x);
            if (!piece) continue;
            heights[i] = piece->centreAt(x);
            known.push_back(*heights[i]);
            angles.push_back(piece->angle);
        }
        if (known.empty()) continue;
        // Lines that come too close to each other can't be right. As in homr, the
        // position counts only the lines that were found.
        for (size_t i = 0; i + 1 < known.size(); i++)
            if (known[i + 1] - known[i] < 0.5 * anchor.unit) heights[i] = heights[i + 1] = std::nullopt;
        for (size_t i = 0; i < linesPerStaff; i++)
            if (heights[i] && std::abs(*heights[i] - previous[i]) > 0.5 * anchor.unit) heights[i] = std::nullopt;
        // Fill gaps from the neighbouring line, first downwards, then upwards.
        int last = -1;
        const auto fill = [&](int i) {
            auto& height = heights[static_cast<size_t>(i)];
            if (height) last = i;
            else if (last >= 0) height = *heights[static_cast<size_t>(last)] + anchor.unit * (i - last);
        };
        for (int i = 0; i < static_cast<int>(linesPerStaff); i++) fill(i);
        for (int i = static_cast<int>(linesPerStaff) - 1; i >= 0; i--) fill(i);
        if (last < 0) continue;
        previous.clear();
        for (const auto& h : heights) previous.push_back(*h);
        result.emplace_back(x, previous, mean(angles));
    }
    return result;
}

std::vector<StaffPoint> sampleStaff(const RawStaff& staff) {
    auto anchors = staff.anchors;
    sortBy(anchors, [](const Anchor& a) { return a.symbol.x; });
    const auto onGrid = [](double x) { return roundEven(x / gridStep) * gridStep; };
    const auto places = [](int from, int to) {
        std::vector<int> result;
        for (int x = from; x < to; x += gridStep) result.push_back(x);
        return result;
    };
    double from = std::floor(staff.box.left() / gridStep) * gridStep;
    const double end = (std::floor(staff.box.right() / gridStep) + 1) * gridStep;
    std::vector<StaffPoint> grid;
    for (size_t i = 0; i < anchors.size(); i++) {
        const double x = anchors[i].symbol.x;
        auto left = places(onGrid(from), onGrid(x));
        std::reverse(left.begin(), left.end());
        const bool isLast = i + 1 == anchors.size();
        const int start = isLast ? onGrid(x) : static_cast<int>(x);
        const int stop = isLast ? onGrid(end) : static_cast<int>((x + anchors[i + 1].symbol.x) / 2);
        from = stop;
        auto points = sample(anchors[i], staff, left);
        grid.insert(grid.end(), points.rbegin(), points.rend());
        points = sample(anchors[i], staff, places(start, stop));
        grid.insert(grid.end(), points.begin(), points.end());
    }
    return grid;
}

// ------------------------------------------------ Staves that don't belong to the page

std::vector<Staff> withoutPageEdges(const std::vector<Staff>& staves, cv::Size size) {
    std::vector<double> widths;
    for (const auto& s : staves) widths.push_back(s.maxX - s.minX);
    const double usual = mean(widths);
    std::vector<Staff> result;
    for (const auto& s : staves) {
        if (s.maxY >= size.height || s.minY < 0) continue;
        const bool atEdge = s.minX < 0.01 * size.width || s.maxX > 0.99 * size.width;
        if (atEdge && s.maxX - s.minX < usual / 2) continue;
        result.push_back(s);
    }
    return result;
}

/** If the photo shows two full pages side by side, keeps the left one. */
std::vector<Staff> leftPage(const std::vector<Staff>& staves) {
    std::vector<double> units;
    std::set<double> ends;
    for (const auto& s : staves) {
        units.push_back(s.unit);
        ends.insert(s.maxX);
    }
    const double unit = median(units);
    for (double split : ends) {
        std::vector<Staff> left;
        std::vector<double> leftWidths, rightWidths;
        double rightStart = 1e18;
        for (const auto& s : staves) {
            if (s.maxX <= split) {
                left.push_back(s);
                leftWidths.push_back(s.maxX - s.minX);
            } else {
                rightStart = std::min(rightStart, s.minX);
                rightWidths.push_back(s.maxX - s.minX);
            }
        }
        if (leftWidths.size() < 2 || rightWidths.size() < 2 || rightStart - split < 2 * unit) continue;
        if (median(leftWidths) >= median(rightWidths) / 2) return left;
    }
    return staves;
}

std::vector<Staff> withoutNeighbourPage(const std::vector<Staff>& all) {
    if (all.empty()) return all;
    auto staves = leftPage(all);
    std::vector<Column> extents;
    for (const auto& s : staves) extents.emplace_back(s.minX, s.maxX);
    const Column column = mainColumn(extents);
    std::erase_if(staves, [&](const Staff& s) {
        return s.maxX - s.minX < (column.second - column.first) / 2 && shareInColumn(s.minX, s.maxX, column) < 0.5;
    });
    return staves;
}

/** Gives equal pieces the same number, so that sets of pieces are quick to compare. */
void numberFragments(std::vector<Shape>& fragments) {
    std::map<std::tuple<double, double, double, double, double>, int> numbers;
    for (auto& f : fragments) f.id = numbers.try_emplace({f.x, f.y, f.width, f.height, f.angle}, static_cast<int>(numbers.size())).first->second;
}

}  // namespace

std::vector<Shape> splitWideFragments(const std::vector<Shape>& fragments) {
    constexpr int limit = 100;
    std::vector<Shape> result;
    for (Shape rest : fragments) {
        while (rest.width > limit) {
            const auto byX = [](const cv::Point& a, const cv::Point& b) { return a.x < b.x; };
            const int start = std::min_element(rest.contour->begin(), rest.contour->end(), byX)->x;
            std::vector<cv::Point> left, right;
            for (const auto& p : *rest.contour) (p.x < start + limit ? left : right).push_back(p);
            if (left.empty() || right.empty()) break;
            std::stable_sort(left.begin(), left.end(), byX);
            std::stable_sort(right.begin(), right.end(), byX);
            // Share a point, so that both parts stay connected.
            left.push_back(right.front());
            right.push_back(left.back());
            result.push_back(Shape::boxAround(std::move(left)));
            rest = Shape::boxAround(std::move(right));
        }
        result.push_back(rest);
    }
    return result;
}

double unitFromClefs(const std::vector<Shape>& fragments, const std::vector<Shape>& clefs) {
    auto numbered = fragments;
    numberFragments(numbered);
    std::vector<double> units;
    for (const auto& a : findAnchors(numbered, clefs, true)) units.push_back(a.unit);
    return median(units);
}

std::vector<Staff> findStaves(std::vector<Shape> fragments, const std::vector<Shape>& clefs, const std::vector<Shape>& barLines,
                              const cv::Mat& staffMask, const cv::Mat& symbolMask) {
    numberFragments(fragments);
    const auto clefAnchors = findAnchors(fragments, clefs, true);
    auto anchors = clefAnchors;
    const auto add = [&](const std::vector<Anchor>& more) { anchors.insert(anchors.end(), more.begin(), more.end()); };
    add(findAnchors(fragments, guessOtherClefs(clefAnchors, staffMask), true));
    add(findAnchors(fragments, barLines, false));
    anchors = withoutUnusualSizes(std::move(anchors));

    auto raw = joinRows(withoutDuplicates(followLines(anchors, fragments)), staffMask | symbolMask);
    const auto more = findStavesWithoutClef(raw, clefAnchors, fragments, staffMask);
    raw.insert(raw.end(), more.begin(), more.end());

    std::vector<Staff> staves;
    for (const auto& r : raw) {
        auto grid = sampleStaff(r);
        if (!grid.empty()) staves.emplace_back(std::move(grid));
    }
    staves = withoutNeighbourPage(withoutPageEdges(staves, staffMask.size()));
    sortBy(staves, [](const Staff& s) { return s.minY; });
    return staves;
}

}  // namespace clefcatch
