// Follows homr's note_detection.py and bar_line_detection.py.
#include "notes.h"

#include <opencv2/imgproc.hpp>

#include "maths.h"

namespace clefcatch {

std::vector<Shape> stemsOf(const std::vector<Shape>& heads, const std::vector<Shape>& stems) {
    std::vector<Shape> result;
    for (const auto& head : heads) {
        const Shape reach = head.thicker(15);
        const auto stem = std::find_if(stems.begin(), stems.end(), [&](const Shape& s) { return s.touches(reach); });
        if (stem != stems.end()) result.push_back(*stem);
    }
    return result;
}

std::vector<Shape> pickBarLines(const std::vector<Shape>& lines, double unit) {
    std::vector<Shape> result;
    for (const auto& l : lines)
        if (l.height >= 3 * unit && l.width <= 2 * unit) result.push_back(l);
    return result;
}

void addBarLines(std::vector<Staff>& staves, const std::vector<Shape>& barLines) {
    for (const auto& line : barLines) {
        std::array<cv::Point2f, 4> corners;
        line.rotatedRect().points(corners.data());
        double x = 0, top = 1e18, bottom = -1e18;
        for (const auto& c : corners) {
            x += c.x / 4.0;
            top = std::min<double>(top, c.y);
            bottom = std::max<double>(bottom, c.y);
        }
        for (auto& staff : staves) {
            const StaffPoint* p = staff.at(x);
            // It must reach from the top line to the bottom line.
            if (p && top <= p->y.front() + 0.5 * p->unit && bottom >= p->y.back() - 0.5 * p->unit)
                staff.barLines.emplace_back(x, (p->y.front() + p->y.back()) / 2);
        }
    }
}

}  // namespace clefcatch
