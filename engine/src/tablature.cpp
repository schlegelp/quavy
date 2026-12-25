#include "tablature.h"

#include <algorithm>
#include <memory>

#include "maths.h"
#include "repair.h"

namespace clefcatch {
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

}  // namespace clefcatch
