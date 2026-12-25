#include "heading.h"

#include <algorithm>
#include <cmath>
#include <opencv2/imgproc.hpp>

#include "maths.h"
#include "text.h"

namespace clefcatch {
namespace {

double topOf(const StaffPoint& p) { return p.y.front(); }

/** The height of the top line at each pixel column. Beyond its ends, the line goes on straight. */
std::vector<double> topLine(const Staff& staff, int columns) {
    const auto& grid = staff.grid;
    const auto count = static_cast<std::ptrdiff_t>(grid.size());
    std::vector<double> smooth;
    for (std::ptrdiff_t i = 0; i < count; i++) {
        const std::ptrdiff_t reach = std::min({std::ptrdiff_t(2), i, count - 1 - i});
        double sum = 0;
        for (std::ptrdiff_t k = i - reach; k <= i + reach; k++) sum += topOf(grid[static_cast<size_t>(k)]);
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

/** The top part of the page down to the staff. On a curled page the text bends like the staff below it, so this straightens both. */
cv::Mat straighten(const cv::Mat& image, const std::vector<double>& line, double level, cv::Range rows) {
    cv::Mat across(rows.size(), image.cols, CV_32F), down(across.size(), CV_32F), result;
    for (int y = 0; y < across.rows; y++) {
        for (int x = 0; x < across.cols; x++) {
            across.at<float>(y, x) = static_cast<float>(x);
            down.at<float>(y, x) = static_cast<float>(y + rows.start + line[static_cast<size_t>(x)] - level);
        }
    }
    cv::remap(image, result, across, down, cv::INTER_LINEAR, cv::BORDER_REPLICATE);
    return result;
}

std::string quoted(const std::string& text) {
    std::string result = "\"";
    for (char c : text) {
        if (c == '"' || c == '\\') result += '\\';
        result += c;
    }
    return result + '"';
}

}  // namespace

Heading readHeading(const ModelLoader& load, const Page& page) {
    if (page.systems.empty()) return {};
    const Staff& staff = page.systems.front().staves.front();
    const double unit = staff.unit;
    if (unit <= 0) return {};

    const auto line = topLine(staff, page.image.cols);
    const double level = median(line);
    const int bottom = std::min(page.image.rows, static_cast<int>(level + unit));
    // Finding text needs memory for every pixel. Half the width is about 10 cm on paper, enough for any heading.
    const int top = std::max(0, bottom - page.image.cols / 2);
    if (bottom - top < 2 * unit) return {};

    Heading heading;
    heading.width = (staff.maxX - staff.minX) / unit;
    for (auto& found : readText(load, straighten(page.image, line, level, {top, bottom}))) {
        const auto& c = found.corners;
        TextLine text;
        text.text = std::move(found.text);
        text.confidence = found.confidence;
        text.left = ((c[0].x + c[3].x) / 2 - staff.minX) / unit;
        text.right = ((c[1].x + c[2].x) / 2 - staff.minX) / unit;
        text.above = (level - top - (c[0].y + c[1].y + c[2].y + c[3].y) / 4) / unit;
        text.height = (cv::norm(c[0] - c[3]) + cv::norm(c[1] - c[2])) / 2 / unit;
        text.slope = (c[1].y - c[0].y) / std::max(1.f, c[1].x - c[0].x);
        heading.lines.push_back(std::move(text));
    }
    return heading;
}

std::string toJson(const Heading& heading) {
    // Whole thousandths, such as 1500e-3: a decimal point could become a comma in some languages.
    const auto number = [](double v) { return std::to_string(std::lround(v * 1000)) + "e-3"; };
    std::string json = "{\"width\":" + number(heading.width) + ",\"lines\":[";
    for (const auto& l : heading.lines) {
        if (&l != &heading.lines.front()) json += ",";
        json += "{\"text\":" + quoted(l.text) + ",\"confidence\":" + number(l.confidence) + ",\"left\":" + number(l.left) + ",\"right\":" + number(l.right) +
                ",\"above\":" + number(l.above) + ",\"height\":" + number(l.height) + ",\"slope\":" + number(l.slope) + "}";
    }
    return json + "]}";
}

}  // namespace clefcatch
