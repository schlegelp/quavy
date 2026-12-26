#include "strip.h"

#include <opencv2/imgproc.hpp>

#include "maths.h"

namespace quavy {

namespace {

/** The heights of the top or bottom line of a staff at each pixel column. Beyond its ends, the line goes on straight. */
std::vector<double> lineAlong(const Staff& staff, int columns, bool top) {
    const auto& grid = staff.grid;
    const auto count = static_cast<std::ptrdiff_t>(grid.size());
    std::vector<double> smooth;
    for (std::ptrdiff_t i = 0; i < count; i++) {
        const std::ptrdiff_t reach = std::min({std::ptrdiff_t(2), i, count - 1 - i});
        double sum = 0;
        for (std::ptrdiff_t k = i - reach; k <= i + reach; k++) sum += top ? grid[static_cast<size_t>(k)].y.front() : grid[static_cast<size_t>(k)].y.back();
        smooth.push_back(sum / static_cast<double>(2 * reach + 1));
    }
    const size_t last = grid.size() - 1, part = std::min(last, std::max<size_t>(1, grid.size() / 10));
    const auto slope = [&](size_t a, size_t b) { return grid[b].x > grid[a].x ? (smooth[b] - smooth[a]) / (grid[b].x - grid[a].x) : 0; };
    const double before = slope(0, part), after = slope(last - part, last);
    std::vector<double> result;
    size_t next = 0;
    for (int x = 0; x < columns; x++) {
        while (next <= last && grid[next].x < x) next++;
        if (next == 0) result.push_back(smooth[0] + before * (x - grid[0].x));
        else if (next > last) result.push_back(smooth[last] + after * (x - grid[last].x));
        else result.push_back(smooth[next - 1] + slope(next - 1, next) * (x - grid[next - 1].x));
    }
    return result;
}

}  // namespace

double roomBetween(const Staff& upper, const Staff& lower, int columns) {
    const auto above = lineAlong(upper, columns, false), below = lineAlong(lower, columns, true);
    std::vector<double> gaps;
    for (size_t x = 0; x < below.size(); x++) gaps.push_back(below[x] - above[x]);
    return median(gaps);
}

namespace {

/** The rows from "top" to "bottom", counted from the page's first one where the line is at its usual height. */
Strip straighten(const cv::Mat& page, const std::vector<double>& line, double level, double unit, int top, int bottom) {
    if (bottom - top < 2 * unit) return {};
    // On a curled page the text bends like the staff next to it, so this straightens both.
    cv::Mat across(bottom - top, page.cols, CV_32F), down(across.size(), CV_32F);
    for (int y = 0; y < across.rows; y++) {
        for (int x = 0; x < across.cols; x++) {
            across.at<float>(y, x) = static_cast<float>(x);
            down.at<float>(y, x) = static_cast<float>(y + top + line[static_cast<size_t>(x)] - level);
        }
    }
    Strip result{{}, level - top};
    cv::remap(page, result.image, across, down, cv::INTER_LINEAR, cv::BORDER_REPLICATE);
    return result;
}

}  // namespace

Strip cutBelow(const cv::Mat& page, const Staff& staff, int height) {
    const auto line = lineAlong(staff, page.cols, false);
    const double level = median(line);
    const int top = std::max(0, static_cast<int>(level - staff.unit / 2)), bottom = std::min(page.rows, top + height);
    return straighten(page, line, level, staff.unit, top, bottom);
}

Strip cutAbove(const cv::Mat& page, const Staff& staff, int height) {
    const double unit = staff.unit;
    if (unit <= 0) return {};
    const auto line = lineAlong(staff, page.cols, true);
    const double level = median(line);
    const int bottom = std::min(page.rows, static_cast<int>(level + unit)), top = std::max(0, bottom - height);
    return straighten(page, line, level, unit, top, bottom);
}

}  // namespace quavy
