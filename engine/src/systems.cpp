// Follows homr's staff_relations.py. The networks look at cut-outs that follow
// the staff lines, so that a curled page changes them very little.
#include "systems.h"

#include <map>
#include <numeric>
#include <opencv2/imgproc.hpp>
#include <set>

#include "maths.h"
#include "segment.h"

namespace clefcatch {
namespace {

constexpr int pixelsPerUnit = 4;
constexpr int marginUnits = 10, startUnits = 14, endUnits = 16;
constexpr int staffRows = 16, outerRows = 12, gapRows = 40;
constexpr int channels = 5;

using Pair = std::pair<size_t, size_t>;

std::vector<double> interpolate(const std::vector<double>& at, const std::vector<double>& xs, const std::vector<double>& ys) {
    std::vector<double> result;
    for (double x : at) {
        if (x <= xs.front()) result.push_back(ys.front());
        else if (x >= xs.back()) result.push_back(ys.back());
        else {
            const size_t i = static_cast<size_t>(std::upper_bound(xs.begin(), xs.end(), x) - xs.begin()) - 1;
            result.push_back(ys[i] + (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) * (x - xs[i]));
        }
    }
    return result;
}

std::vector<double> gridX(const Staff& staff) {
    std::vector<double> xs;
    for (const auto& p : staff.grid) xs.push_back(p.x);
    return xs;
}

/** Height of a staff line at each x, level beyond the ends of the staff. */
std::vector<double> lineAt(const Staff& staff, size_t line, const std::vector<double>& x) {
    std::vector<double> ys;
    for (const auto& p : staff.grid) ys.push_back(p.y[line]);
    return interpolate(x, gridX(staff), ys);
}

double commonUnit(const Staff& a, const Staff& b) { return (a.unit + b.unit) / 2; }

/** The page shrunk to four pixels per staff space: darkness and four of the masks. */
struct SmallPage {
    std::vector<cv::Mat> layers;
    double scale = 1;

    SmallPage(const std::vector<Staff>& staves, const Masks& masks, const cv::Mat& grey) {
        std::vector<double> units;
        for (const auto& s : staves) units.push_back(s.unit);
        scale = std::min(1.0, pixelsPerUnit / median(units));
        const cv::Size size(std::max(1, roundEven(grey.cols * scale)), std::max(1, roundEven(grey.rows * scale)));
        for (const cv::Mat& layer : {cv::Mat(255 - grey), cv::Mat(masks.staff * 255), cv::Mat(masks.symbols * 255), cv::Mat(masks.stemsRests * 255),
                                     cv::Mat(masks.clefsKeys * 255)}) {
            cv::Mat small;
            cv::resize(layer, small, size, 0, 0, cv::INTER_AREA);
            small.convertTo(small, CV_32F);
            layers.push_back(small / 255.f);
        }
    }

    /** Adds the pixels at the given places (rows of y, one x per column) to the model input. */
    void cut(const std::vector<double>& x, const std::vector<std::vector<double>>& rows, std::vector<float>& to) const {
        cv::Mat mapX(static_cast<int>(rows.size()), static_cast<int>(x.size()), CV_32F), mapY(mapX.size(), CV_32F);
        for (int r = 0; r < mapX.rows; r++) {
            for (int c = 0; c < mapX.cols; c++) {
                mapX.at<float>(r, c) = static_cast<float>(x[static_cast<size_t>(c)] * scale);
                mapY.at<float>(r, c) = static_cast<float>(rows[static_cast<size_t>(r)][static_cast<size_t>(c)] * scale);
            }
        }
        for (const auto& layer : layers) {
            cv::Mat part;
            cv::remap(layer, part, mapX, mapY, cv::INTER_LINEAR, cv::BORDER_CONSTANT, cv::Scalar(0));
            to.insert(to.end(), part.begin<float>(), part.end<float>());
        }
    }
};

/** Fills the rows between given heights evenly. counts[i] rows lie between heights i and i+1. */
std::vector<std::vector<double>> rowsBetween(const std::vector<std::vector<double>>& heights, const std::vector<int>& counts) {
    std::vector<std::vector<double>> rows;
    for (size_t i = 0; i < counts.size(); i++) {
        for (int r = 0; r < counts[i]; r++) {
            const double share = static_cast<double>(r) / counts[i];
            std::vector<double> row;
            for (size_t c = 0; c < heights[i].size(); c++) row.push_back(heights[i][c] + share * (heights[i + 1][c] - heights[i][c]));
            rows.push_back(std::move(row));
        }
    }
    return rows;
}

std::vector<double> plus(std::vector<double> values, double by) {
    for (double& v : values) v += by;
    return values;
}

/** Runs the network and turns its output into one set of probabilities per pair. */
std::vector<std::vector<double>> predict(Model& model, const std::vector<const char*>& names, std::vector<Ort::Value> values) {
    const auto output = model.run(names, values, {"logits"});
    const auto shape = output[0].GetTensorTypeAndShapeInfo().GetShape();
    const float* data = output[0].GetTensorData<float>();
    std::vector<std::vector<double>> result;
    for (int64_t i = 0; i < shape[0]; i++, data += shape[1]) {
        std::vector<double> row(data, data + shape[1]);
        const double top = *std::max_element(row.begin(), row.end());
        double sum = 0;
        for (double& v : row) sum += v = std::exp(v - top);
        for (double& v : row) v /= sum;
        result.push_back(std::move(row));
    }
    return result;
}

// ------------------------------------------------ Pieces side by side

/** Height of the middle line at x. Beyond the ends it follows the slope of the last stretch. */
double middleAt(const Staff& staff, double x) {
    const auto xs = gridX(staff);
    std::vector<double> ys;
    for (const auto& p : staff.grid) ys.push_back((p.y.front() + p.y.back()) / 2);
    if ((xs.front() <= x && x <= xs.back()) || xs.size() < 2) return interpolate({x}, xs, ys)[0];
    const double reach = 20 * staff.unit;
    const bool after = x > xs.back();
    std::vector<double> nearX, nearY;
    for (size_t i = 0; i < xs.size(); i++) {
        if (after ? xs[i] < xs.back() - reach : xs[i] > xs.front() + reach) continue;
        nearX.push_back(xs[i]);
        nearY.push_back(ys[i]);
    }
    if (nearX.size() < 2) {
        const size_t i = after ? xs.size() - 2 : 0;
        nearX = {xs[i], xs[i + 1]};
        nearY = {ys[i], ys[i + 1]};
    }
    const double mx = mean(nearX), my = mean(nearY);
    double above = 0, below = 0;
    for (size_t i = 0; i < nearX.size(); i++) {
        above += (nearX[i] - mx) * (nearY[i] - my);
        below += (nearX[i] - mx) * (nearX[i] - mx);
    }
    return my + above / below * (x - mx);
}

double heightDifference(const Staff& left, const Staff& right) {
    const double middle = (left.maxX + right.minX) / 2;
    return middleAt(right, middle) - middleAt(left, middle);
}

/** Each staff with the closest one to its right at about the same height. */
std::vector<Pair> sideBySide(const std::vector<Staff>& staves) {
    std::vector<Pair> pairs;
    for (size_t i = 0; i < staves.size(); i++) {
        size_t best = i;
        for (size_t j = 0; j < staves.size(); j++) {
            const Staff &left = staves[i], &right = staves[j];
            if (i == j || right.minX <= left.minX || right.maxX <= left.maxX) continue;
            if (std::abs(heightDifference(left, right)) >= 4 * commonUnit(left, right)) continue;
            if (best == i || right.minX < staves[best].minX) best = j;
        }
        if (best != i) pairs.emplace_back(i, best);
    }
    return pairs;
}

// ------------------------------------------------ Staves below each other

/** Each staff with the next one below it that covers part of the same width. */
std::vector<Pair> belowEachOther(const std::vector<Staff>& staves) {
    std::vector<size_t> order(staves.size());
    std::iota(order.begin(), order.end(), size_t{0});
    std::stable_sort(order.begin(), order.end(), [&](size_t a, size_t b) { return staves[a].minY < staves[b].minY; });
    std::vector<Pair> pairs;
    for (size_t p = 0; p < order.size(); p++) {
        const Staff& upper = staves[order[p]];
        for (size_t q = p + 1; q < order.size(); q++) {
            const Staff& lower = staves[order[q]];
            const double shared = std::min(upper.maxX, lower.maxX) - std::max(upper.minX, lower.minX);
            if (shared > 0.3 * std::min(upper.maxX - upper.minX, lower.maxX - lower.minX) && lower.minY > upper.minY) {
                pairs.emplace_back(order[p], order[q]);
                break;
            }
        }
    }
    return pairs;
}

enum Relation { Separate, SameSystem, GrandStaff };

void addMarks(Staff& to, const Staff& from) {
    to.barLines.insert(to.barLines.end(), from.barLines.begin(), from.barLines.end());
    to.notes.insert(to.notes.end(), from.notes.begin(), from.notes.end());
}

/** One point of a grand staff. */
StaffPoint joinPoint(const StaffPoint& p, const std::vector<double>& ys, double angle) {
    auto all = p.y;
    all.insert(all.end(), ys.begin(), ys.end());
    std::sort(all.begin(), all.end());
    return {p.x, std::move(all), (p.angle + angle) / 2};
}

std::vector<StaffPoint> sharedPlaces(const Staff& upper, const Staff& lower) {
    std::map<int, const StaffPoint*> a, b;
    for (const auto& p : upper.grid) a[roundEven(p.x)] = &p;
    for (const auto& p : lower.grid) b[roundEven(p.x)] = &p;
    std::vector<StaffPoint> grid;
    for (const auto& [x, p] : a)
        if (const auto other = b.find(x); other != b.end()) grid.push_back(joinPoint(*p, other->second->y, other->second->angle));
    return grid;
}

Staff grandStaff(std::vector<StaffPoint> grid, const Staff& upper, const Staff& lower) {
    Staff result(std::move(grid));
    result.grand = true;
    addMarks(result, upper);
    addMarks(result, lower);
    return result;
}

Staff mergeGrandStaff(const Staff& upper, const Staff& lower) {
    auto grid = sharedPlaces(upper, lower);
    if (grid.size() < 2) {
        // The staves were measured at different places, so work out the lower one at those of the upper.
        grid.clear();
        for (const auto& p : upper.grid) {
            if (p.x < lower.minX || p.x > lower.maxX) continue;
            std::vector<double> ys;
            for (size_t line = 0; line < lower.grid[0].y.size(); line++) ys.push_back(lineAt(lower, line, {p.x})[0]);
            grid.push_back(joinPoint(p, ys, p.angle));
        }
        if (grid.empty()) return upper;
    }
    return grandStaff(std::move(grid), upper, lower);
}

}  // namespace

Staff mergeAtSharedPlaces(const Staff& upper, const Staff& lower) { return grandStaff(sharedPlaces(upper, lower), upper, lower); }

std::vector<Staff> joinPieces(Model& model, const std::vector<Staff>& staves, const Masks& masks, const cv::Mat& grey) {
    const auto pairs = sideBySide(staves);
    if (pairs.empty()) return staves;
    constexpr int endWidth = endUnits * pixelsPerUnit, gapWidth = 64, width = 2 * endWidth + gapWidth, height = 2 * outerRows + staffRows;
    const SmallPage page(staves, masks, grey);
    std::vector<float> cuts, features;
    for (const auto& [i, j] : pairs) {
        const Staff &left = staves[i], &right = staves[j];
        const double unit = commonUnit(left, right);
        // The end of the left staff, the gap, and the start of the right one.
        std::vector<double> x, blend;
        for (int k = 0; k < endWidth; k++) x.push_back(left.maxX + (static_cast<double>(k) / endWidth - 1) * endUnits * unit), blend.push_back(0);
        for (int k = 0; k < gapWidth; k++) {
            const double share = static_cast<double>(k) / (gapWidth - 1);
            x.push_back(left.maxX + share * (right.minX - left.maxX)), blend.push_back(share);
        }
        for (int k = 0; k < endWidth; k++) x.push_back(right.minX + static_cast<double>(k) / endWidth * endUnits * unit), blend.push_back(1);
        const auto mixed = [&](size_t line) {
            auto a = lineAt(left, line, x);
            const auto b = lineAt(right, line, x);
            for (size_t c = 0; c < a.size(); c++) a[c] = (1 - blend[c]) * a[c] + blend[c] * b[c];
            return a;
        };
        const auto top = mixed(0), bottom = mixed(4);
        page.cut(x, rowsBetween({plus(top, -3 * unit), top, bottom, plus(bottom, 3 * unit)}, {outerRows, staffRows, outerRows}), cuts);
        for (double f : {heightDifference(left, right) / unit, (right.minX - left.maxX) / unit / 10, std::log(left.unit / right.unit),
                         (left.maxX - left.minX) / unit / 100, (right.maxX - right.minX) / unit / 100})
            features.push_back(static_cast<float>(f));
    }
    const auto n = static_cast<int64_t>(pairs.size());
    std::vector<Ort::Value> values;
    values.push_back(Model::tensor(cuts, {n, channels, height, width}));
    values.push_back(Model::tensor(features, {n, 5}));
    const auto chances = predict(model, {"crop", "features"}, std::move(values));

    std::map<size_t, size_t> next;
    for (size_t k = 0; k < pairs.size(); k++)
        if (chances[k][1] > 0.5) next[pairs[k].first] = pairs[k].second;
    std::vector<size_t> order(staves.size());
    std::iota(order.begin(), order.end(), size_t{0});
    std::stable_sort(order.begin(), order.end(), [&](size_t a, size_t b) { return staves[a].minX < staves[b].minX; });
    std::set<size_t> used;
    std::vector<Staff> result;
    for (size_t i : order) {
        if (!used.insert(i).second) continue;
        Staff staff = staves[i];
        for (auto n2 = next.find(i); n2 != next.end() && used.insert(n2->second).second; n2 = next.find(n2->second)) {
            const Staff& right = staves[n2->second];
            auto grid = staff.grid;
            for (const auto& p : right.grid)
                if (p.x > staff.maxX) grid.push_back(p);
            Staff joined(std::move(grid));
            addMarks(joined, staff);
            addMarks(joined, right);
            staff = std::move(joined);
        }
        result.push_back(std::move(staff));
    }
    std::stable_sort(result.begin(), result.end(), [](const Staff& a, const Staff& b) { return a.minY < b.minY; });
    return result;
}

std::vector<System> groupStaves(Model& model, const std::vector<Staff>& staves, const Masks& masks, const cv::Mat& grey) {
    if (staves.empty()) return {};
    constexpr int height = 2 * (outerRows + staffRows) + gapRows, width = (marginUnits + startUnits) * pixelsPerUnit;
    const auto pairs = belowEachOther(staves);
    std::vector<std::vector<double>> chances;
    if (!pairs.empty()) {
        const SmallPage page(staves, masks, grey);
        std::vector<float> cuts;
        for (const auto& [i, j] : pairs) {
            // The left margin, where braces, brackets and the first bar line are.
            const Staff &upper = staves[i], &lower = staves[j];
            const double unit = commonUnit(upper, lower), left = std::min(upper.minX, lower.minX);
            std::vector<double> x;
            for (int c = 0; c < width; c++) x.push_back(left + (static_cast<double>(c) / pixelsPerUnit - marginUnits) * unit);
            const auto top = lineAt(upper, 0, x), bottom = lineAt(lower, 4, x);
            page.cut(x, rowsBetween({plus(top, -3 * unit), top, lineAt(upper, 4, x), lineAt(lower, 0, x), bottom, plus(bottom, 3 * unit)},
                                    {outerRows, staffRows, gapRows, staffRows, outerRows}), cuts);
        }
        std::vector<Ort::Value> values;
        values.push_back(Model::tensor(cuts, {static_cast<int64_t>(pairs.size()), channels, height, width}));
        chances = predict(model, {"crop"}, std::move(values));
    }

    std::vector<size_t> systemOf(staves.size());
    std::iota(systemOf.begin(), systemOf.end(), size_t{0});
    const auto find = [&](size_t i) {
        while (systemOf[i] != i) i = systemOf[i];
        return i;
    };
    for (size_t k = 0; k < pairs.size(); k++)
        if (chances[k][Separate] < 0.5) systemOf[find(pairs[k].second)] = find(pairs[k].first);

    // Pairs of staves for one player. Each staff is in one pair at most; the surest pairs go first.
    std::vector<size_t> candidates;
    for (size_t k = 0; k < pairs.size(); k++)
        if (chances[k][GrandStaff] == *std::max_element(chances[k].begin(), chances[k].end()) && chances[k][Separate] < 0.5) candidates.push_back(k);
    std::stable_sort(candidates.begin(), candidates.end(), [&](size_t a, size_t b) { return chances[a][GrandStaff] > chances[b][GrandStaff]; });
    std::map<size_t, size_t> lowerOf;
    std::set<size_t> used, lowerStaves;
    for (size_t k : candidates) {
        const auto [upper, lower] = pairs[k];
        if (used.contains(upper) || used.contains(lower)) continue;
        used.insert({upper, lower});
        lowerOf[upper] = lower;
        lowerStaves.insert(lower);
    }

    std::map<size_t, System> systems;
    for (size_t i = 0; i < staves.size(); i++) {
        if (lowerStaves.contains(i)) continue;
        const auto lower = lowerOf.find(i);
        systems[find(i)].staves.push_back(lower == lowerOf.end() ? staves[i] : mergeGrandStaff(staves[i], staves[lower->second]));
    }
    std::set<size_t> uncertain;
    for (size_t k = 0; k < pairs.size(); k++)
        if (find(pairs[k].first) == find(pairs[k].second) && chances[k][Separate] > 1 - 0.9) uncertain.insert(find(pairs[k].first));
    std::vector<System> result;
    for (auto& [root, system] : systems) {
        std::stable_sort(system.staves.begin(), system.staves.end(), [](const Staff& a, const Staff& b) { return a.minY < b.minY; });
        system.certain = system.staves.size() > 1 && !uncertain.contains(root);
        result.push_back(std::move(system));
    }
    std::stable_sort(result.begin(), result.end(), [](const System& a, const System& b) { return a.staves[0].minY < b.staves[0].minY; });
    return result;
}

}  // namespace clefcatch
