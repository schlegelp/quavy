#include "tablature.h"

#include <algorithm>

namespace clefcatch {
namespace {

/** Whether there is a printed line at this distance from a line of the staff, along most of it. */
bool hasLine(const Staff& staff, const cv::Mat& image, size_t line, double distance) {
    int found = 0, looked = 0;
    for (const auto& p : staff.grid) {
        const double unit = staff.unit, y = p.y[line] + distance * unit;
        const int x = static_cast<int>(p.x), from = static_cast<int>(y - unit / 2), to = static_cast<int>(y + unit / 2);
        if (x < 0 || x >= image.cols || from < 0 || to >= image.rows) continue;
        double darkest, lightest;
        cv::minMaxLoc(image(cv::Range(from, to + 1), cv::Range(x, x + 1)), &darkest, &lightest);
        looked++;
        found += darkest < 0.75 * lightest;
    }
    return looked > 0 && found > 0.7 * looked;
}

bool hasClef(const Staff& staff, const cv::Mat& classes) {
    const cv::Rect start(cv::Point(static_cast<int>(staff.minX - staff.unit), static_cast<int>(staff.minY)),
                         cv::Point(static_cast<int>(staff.minX + 6 * staff.unit), static_cast<int>(staff.maxY)));
    const cv::Mat part = classes(start & cv::Rect(0, 0, classes.cols, classes.rows));
    return cv::countNonZero(part == ClefOrKey) > staff.unit * staff.unit / 2;
}

/** With one of six lines skipped, one gap is twice as wide as the others. */
bool isUneven(const Staff& staff) {
    size_t uneven = 0;
    for (const auto& p : staff.grid) {
        double widest = 0, narrowest = 1e9;
        for (size_t i = 0; i + 1 < p.y.size(); i++) {
            widest = std::max(widest, p.y[i + 1] - p.y[i]);
            narrowest = std::min(narrowest, p.y[i + 1] - p.y[i]);
        }
        uneven += widest > 1.6 * narrowest;
    }
    return 2 * uneven > staff.grid.size();
}

/** Five lines were found, but the tablature of a guitar has six. */
bool isTablature(const Staff& staff, const Page& page) {
    return hasLine(staff, page.image, 0, -1) || hasLine(staff, page.image, staff.grid.front().y.size() - 1, 1) || (isUneven(staff) && !hasClef(staff, page.classes));
}

/** The upper staff of two that were taken for the two hands of a piano. */
Staff upperOf(const Staff& grand) {
    std::vector<StaffPoint> points;
    for (const auto& p : grand.grid) points.emplace_back(p.x, std::vector<double>(p.y.begin(), p.y.begin() + 5));
    Staff upper(std::move(points));
    for (const auto& b : grand.barLines) upper.barLines.push_back(b);
    return upper;
}

}  // namespace

void removeTablature(Page& page) {
    double widest = 0;
    for (const auto& system : page.systems)
        for (const auto& staff : system.staves) widest = std::max(widest, staff.maxX - staff.minX);
    for (auto& system : page.systems) {
        for (auto& staff : system.staves)
            if (staff.grand) staff = upperOf(staff);
        std::erase_if(system.staves, [&](const Staff& staff) {
            const bool isDiagram = staff.maxX - staff.minX < 0.4 * widest && !hasClef(staff, page.classes);
            return isDiagram || isTablature(staff, page);
        });
    }
    std::erase_if(page.systems, [](const System& system) { return system.staves.empty(); });
}

}  // namespace clefcatch
