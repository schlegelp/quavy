#include "tablature.h"

#include <algorithm>
#include <memory>
#include <opencv2/imgproc.hpp>

#include "maths.h"
#include "repair.h"
#include "shapes.h"

namespace quavy {
namespace {

/** Five lines were found, but the tablature of a guitar has six. The line that was skipped can change along the staff. */
bool hasSixthLine(const Staff& staff, const cv::Mat& image) {
    int found = 0, looked = 0;
    for (const auto& p : staff.grid) {
        const int x = static_cast<int>(p.x);
        bool isInside = false, isLine = false;
        for (const double y : {p.y.front() - staff.unit, p.y.back() + staff.unit}) {
            const int from = static_cast<int>(y - staff.unit / 2), to = static_cast<int>(y + staff.unit / 2);
            if (x < 0 || x >= image.cols || from < 0 || to >= image.rows) continue;
            double darkest, lightest;
            cv::minMaxLoc(image(cv::Range(from, to + 1), cv::Range(x, x + 1)), &darkest, &lightest);
            isInside = true;
            isLine |= darkest < 0.75 * lightest;
        }
        looked += isInside;
        found += isLine;
    }
    return looked > 0 && found > 0.7 * looked;
}

/** How much of the start of the staff looks like a clef, in squares between two lines. */
double clefSize(const Staff& staff, const cv::Mat& classes) {
    const cv::Rect start(cv::Point(static_cast<int>(staff.minX - staff.unit), static_cast<int>(staff.minY)),
                         cv::Point(static_cast<int>(staff.minX + 6 * staff.unit), static_cast<int>(staff.maxY)));
    const cv::Mat part = classes(start & cv::Rect(0, 0, classes.cols, classes.rows));
    return cv::countNonZero(part == ClefOrKey) / (staff.unit * staff.unit);
}

/** The letters "TAB" look a little like a clef too, with a size of up to 2. */
bool hasClef(const Staff& staff, const cv::Mat& classes) { return clefSize(staff, classes) > 2.1; }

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

struct Cells {
    int count = 0;
    /** How much of the box they fill, from 0 to 1. */
    double share = 0;
};

/** The closed cells in a drawing. "shape" is not 0 where something is drawn. */
Cells cellsOf(const cv::Mat& shape, double unit) {
    cv::Mat cells, stats, centres;
    const int count = cv::connectedComponentsWithStats(shape == 0, cells, stats, centres, 4);
    Cells result;
    for (int i = 1; i < count; i++) {
        const cv::Rect cell = boxOf(stats, i);
        const int area = stats.at<int>(i, cv::CC_STAT_AREA);
        const bool isOpen = cell.x == 0 || cell.y == 0 || cell.br().x == shape.cols || cell.br().y == shape.rows;
        if (isOpen || area < 0.05 * unit * unit) continue;
        result.count++;
        result.share += area / static_cast<double>(shape.total());
    }
    return result;
}

/** A chord diagram has many closed cells, which fill much of it. Those of a ukulele are at least 3 by 4. Whole notes on ledger lines have small ones. */
bool isGrid(const Cells& cells) { return cells.count >= 6 && cells.share > 0.2; }

}  // namespace

void removeTablature(Page& page) {
    double widest = 0;
    std::vector<double> units;
    for (const auto& system : page.systems) {
        for (const auto& staff : system.staves) {
            widest = std::max(widest, staff.maxX - staff.minX);
            const auto halves = staff.grand ? split(staff) : std::vector{std::make_shared<const Staff>(staff)};
            for (const auto& half : halves)
                if (hasClef(*half, page.classes)) units.push_back(half->unit);
        }
    }
    const auto isTablature = [&](const Staff& staff) {
        // Losing music is worse than keeping a tablature.
        if (hasClef(staff, page.classes)) return false;
        const bool isDiagram = staff.maxX - staff.minX < 0.4 * widest && clefSize(staff, page.classes) < 0.5;
        // The lines of a tablature are mostly further apart than those for notes.
        const bool isWide = !units.empty() && staff.unit > 1.25 * median(units);
        return isDiagram || isWide || isUneven(staff) || hasSixthLine(staff, page.image);
    };
    bool isFound = false, isBelowNotes = false;
    for (auto& system : page.systems) {
        // Notes and their tablature may have been taken for the two hands of a piano.
        for (auto& staff : system.staves) {
            if (!staff.grand) continue;
            const auto both = split(staff);
            if (both.empty()) continue;
            const bool isUpper = isTablature(*both[0]), isLower = isTablature(*both[1]);
            if (isUpper || isLower) staff = *both[isUpper ? 1 : 0];
            isBelowNotes |= isLower && !isUpper;
        }
        bool hasNotes = false;
        std::erase_if(system.staves, [&](const Staff& staff) {
            const bool isGone = !staff.grand && isTablature(staff);
            isFound |= isGone;
            isBelowNotes |= isGone && hasNotes;
            hasNotes |= !isGone;
            return isGone;
        });
    }
    // Below notes with a clef, something small in the place of a clef is most likely "TAB".
    const auto hasLetters = [&](const Staff& staff) { return !staff.grand && !hasClef(staff, page.classes) && clefSize(staff, page.classes) > 0.5; };
    for (auto& system : page.systems) {
        const bool hasNotes = std::any_of(system.staves.begin(), system.staves.end(), [&](const Staff& staff) { return staff.grand || hasClef(staff, page.classes); });
        if (isFound && hasNotes) std::erase_if(system.staves, hasLetters);
    }
    // Some books print the clef only once, so a page may have none. If no tablature
    // is joined to notes above it, though, all of the page is tablature.
    if (units.empty() && isFound && !isBelowNotes) page.systems.clear();
    std::erase_if(page.systems, [](const System& system) { return system.staves.empty(); });
}

cv::Mat withoutDiagrams(const cv::Mat& image, const std::vector<System>& systems) {
    std::vector<double> units;
    for (const auto& system : systems)
        for (const auto& staff : system.staves)
            // Not staff.unit, because that of a grand staff includes the gap between the hands.
            for (const auto& p : staff.grid) units.push_back((p.y[4] - p.y[0]) / 4);
    if (units.empty()) return image;
    const double unit = median(units);
    const int margin = cvRound(0.15 * unit);
    const cv::Rect page(0, 0, image.cols, image.rows);
    cv::Mat ink, labels, stats, centres, result = image;
    cv::adaptiveThreshold(image, ink, 255, cv::ADAPTIVE_THRESH_MEAN_C, cv::THRESH_BINARY_INV, 2 * static_cast<int>(1.5 * unit) + 1, 8);
    const int count = cv::connectedComponentsWithStats(ink, labels, stats, centres);
    /** Also just above a staff, or up to "below" spaces under it. */
    const auto isOnStaff = [&](const cv::Rect& shape, double below) {
        return std::any_of(systems.begin(), systems.end(), [&](const System& system) {
            return std::any_of(system.staves.begin(), system.staves.end(), [&](const Staff& staff) {
                const StaffPoint* p = staff.at(shape.x + shape.width / 2.0);
                return p && shape.br().y > p->y.front() - 0.3 * unit && shape.y < p->y.back() + below * unit;
            });
        });
    };
    for (int i = 1; i < count; i++) {
        const cv::Rect box = boxOf(stats, i);
        if (box.width < 2 * unit || box.width > 8 * unit || box.height < 2 * unit || box.height > 9 * unit) continue;
        if (isOnStaff(box, 0.3) || !isGrid(cellsOf(labels(box) == i, unit))) continue;
        // Most pages have none, and phones have little memory.
        if (result.data == image.data) result = image.clone();
        const cv::Scalar paper = cv::mean(image(box), ink(box) == 0);
        const auto paint = [&](const cv::Rect& drawn) {
            const cv::Rect wider(drawn.x - margin, drawn.y - margin, drawn.width + 2 * margin, drawn.height + 2 * margin);
            result(wider & page).setTo(paper);
        };
        paint(box);
        // The signs for open strings above it are smaller than notes. Those of a large diagram are larger.
        const double largest = std::clamp(0.27 * box.width, 0.95 * unit, 1.15 * unit);
        for (int k = 1; k < count; k++) {
            const cv::Rect sign = boxOf(stats, k);
            const double middle = sign.x + sign.width / 2.0;
            const bool isAbove = middle > box.x - 0.5 * unit && middle < box.br().x + 0.5 * unit && sign.y > box.y - largest - 0.5 * unit && sign.br().y < box.y + 0.5 * unit;
            // A dot of the staff above looks the same.
            if (!isAbove || sign.height >= largest || sign.width > box.width || isOnStaff(sign, 1.6)) continue;
            // In a blurred photo, circles next to each other can touch.
            if (sign.width < largest || cellsOf(labels(sign) == k, unit).count > 1) paint(sign);
        }
    }
    return result;
}

}  // namespace quavy
