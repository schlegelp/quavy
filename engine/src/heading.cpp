#include "heading.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <opencv2/imgproc.hpp>

#include "maths.h"
#include "text.h"

namespace clefcatch {
namespace {

double topOf(const StaffPoint& p) { return p.y.front(); }

const Staff* highestStaff(const Page& page) {
    const auto height = [](const Staff& staff) {
        double sum = 0;
        for (const auto& p : staff.grid) sum += topOf(p);
        return sum / static_cast<double>(staff.grid.size());
    };
    const Staff* highest = nullptr;
    for (const auto& system : page.systems)
        for (const auto& staff : system.staves)
            if (!highest || height(staff) < height(*highest)) highest = &staff;
    return highest;
}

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
    const size_t last = grid.size() - 1, part = std::max<size_t>(1, grid.size() / 10);
    const auto slope = [&](size_t a, size_t b) { return b > a && grid[b].x > grid[a].x ? (smooth[b] - smooth[a]) / (grid[b].x - grid[a].x) : 0; };
    const double before = slope(0, std::min(part, last)), after = slope(last - std::min(part, last), last);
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

/** As a JSON text. Java can't take all of UTF-8, so other characters than ASCII are written as numbers. */
std::string quoted(const std::string& text) {
    std::string result = "\"";
    const auto escape = [&](unsigned value) {
        char code[8];
        std::snprintf(code, sizeof code, "\\u%04x", value);
        result += code;
    };
    for (size_t i = 0; i < text.size();) {
        const auto first = static_cast<unsigned char>(text[i]);
        const size_t length = first < 0x80 ? 1 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : 4;
        unsigned value = length == 1 ? first : first & (0xffu >> (length + 1));
        for (size_t k = 1; k < length && i + k < text.size(); k++) value = value << 6 | (static_cast<unsigned char>(text[i + k]) & 0x3f);
        i += length;
        if (value >= 0x10000) {
            escape(0xd800 + ((value - 0x10000) >> 10));
            escape(0xdc00 + ((value - 0x10000) & 0x3ff));
        } else if (value < 0x20 || value >= 0x7f || value == '"' || value == '\\') escape(value);
        else result += static_cast<char>(value);
    }
    return result + '"';
}

}  // namespace

Heading readHeading(Model& finder, Model& reader, const Page& page) {
    const Staff* staff = highestStaff(page);
    if (!staff || staff->unit <= 0) return {};
    const double unit = staff->unit;

    // On a curled page the text bends in the same way as the staff below it.
    const auto line = topLine(*staff, page.image.cols);
    const double level = median(line);
    const int bottom = std::min(page.image.rows, static_cast<int>(level + unit));
    // Enough for any heading, and it limits the memory that finding text needs.
    const int top = std::max(0, bottom - page.image.cols);
    if (bottom - top < 2 * unit) return {};
    cv::Mat across(bottom - top, page.image.cols, CV_32F), down(across.size(), CV_32F), straight;
    for (int y = 0; y < across.rows; y++) {
        for (int x = 0; x < across.cols; x++) {
            across.at<float>(y, x) = static_cast<float>(x);
            down.at<float>(y, x) = static_cast<float>(y + top + line[static_cast<size_t>(x)] - level);
        }
    }
    cv::remap(page.image, straight, across, down, cv::INTER_LINEAR, cv::BORDER_REPLICATE);

    Heading heading;
    heading.width = (staff->maxX - staff->minX) / unit;
    for (auto& found : readText(finder, reader, straight)) {
        const auto& c = found.corners;
        TextLine text;
        text.text = std::move(found.text);
        text.confidence = found.confidence;
        text.left = ((c[0].x + c[3].x) / 2 - staff->minX) / unit;
        text.right = ((c[1].x + c[2].x) / 2 - staff->minX) / unit;
        text.above = (level - top - (c[0].y + c[1].y + c[2].y + c[3].y) / 4) / unit;
        text.height = (cv::norm(c[0] - c[3]) + cv::norm(c[1] - c[2])) / 2 / unit;
        text.slope = (c[1].y - c[0].y) / std::max(1.f, c[1].x - c[0].x);
        heading.lines.push_back(std::move(text));
    }
    return heading;
}

std::string toJson(const Heading& heading) {
    // Fixed notation, so that the numbers don't depend on the language of the phone.
    const auto number = [](double v) { return std::to_string(static_cast<long>(std::lround(v * 1000))) + "e-3"; };
    std::string json = "{\"width\":" + number(heading.width) + ",\"lines\":[";
    for (const auto& l : heading.lines) {
        if (&l != &heading.lines.front()) json += ",";
        json += "{\"text\":" + quoted(l.text) + ",\"confidence\":" + number(l.confidence) + ",\"left\":" + number(l.left) + ",\"right\":" + number(l.right) +
                ",\"above\":" + number(l.above) + ",\"height\":" + number(l.height) + ",\"slope\":" + number(l.slope) + "}";
    }
    return json + "]}";
}

}  // namespace clefcatch
