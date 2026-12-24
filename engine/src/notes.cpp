// Follows homr's note_detection.py and bar_line_detection.py.
#include "notes.h"

#include <opencv2/imgproc.hpp>

#include "maths.h"

namespace clefcatch {

std::vector<HeadWithStem> pairWithStems(std::vector<Shape> heads, const std::vector<Shape>& stems) {
    std::stable_sort(heads.begin(), heads.end(), [](const Shape& a, const Shape& b) { return a.y < b.y; });
    std::vector<HeadWithStem> result;
    for (auto& head : heads) {
        const Shape reach = head.thicker(15);
        const auto stem = std::find_if(stems.begin(), stems.end(), [&](const Shape& s) { return s.touches(reach); });
        result.push_back({std::move(head), stem == stems.end() ? std::nullopt : std::optional(*stem)});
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

namespace {

struct Box {
    int x1, y1, x2, y2;
    int width() const { return x2 - x1; }
    int height() const { return y2 - y1; }
};

/** Shrinks a box from above and below until it fits the note head pixels. */
Box fitHeight(Box box, const cv::Mat& mask) {
    const cv::Rect inside = cv::Rect(cv::Point(box.x1, box.y1), cv::Point(box.x2, box.y2)) & cv::Rect({0, 0}, mask.size());
    int top = -1, bottom = -1;
    for (int y = inside.y; y < inside.br().y; y++) {
        if (!cv::countNonZero(mask.row(y).colRange(inside.x, inside.br().x))) continue;
        if (top < 0) top = y;
        bottom = y;
    }
    if (top >= 0) {
        box.y1 = top - 1;
        box.y2 = bottom + 1;
    }
    return box;
}

/** Splits a clump of touching note heads into boxes for the single heads. */
std::vector<Box> splitClump(const Box& box, const cv::Mat& mask, double unit) {
    constexpr double widthOfHead = 1.285714;  // compared with its height
    const double usual = widthOfHead * unit;
    std::vector<Box> result;
    if (std::abs(box.width() - usual) > std::abs(box.width() - 2 * usual) && box.width() > 1) {
        const int middle = roundEven((box.x1 + box.x2) / 2.0);
        std::vector<Box> halves;
        for (const Box& half : {fitHeight({box.x1, box.y1, middle, box.y2}, mask), fitHeight({middle, box.y1, box.x2, box.y2}, mask)}) {
            const auto parts = splitClump(half, mask, unit);
            halves.insert(halves.end(), parts.begin(), parts.end());
        }
        if (!halves.empty()) {
            for (const auto& half : halves) {
                const auto parts = splitClump(half, mask, unit);
                result.insert(result.end(), parts.begin(), parts.end());
            }
            return result;
        }
    }
    const int count = roundEven(box.height() / unit);
    for (int i = 0; i < count; i++) {
        const int step = box.height() / count;
        result.push_back({box.x1, box.y1 + i * step, box.x2, box.y1 + (i + 1) * step});
    }
    return result;
}

int positionOn(const StaffPoint& point, double y) {
    size_t closest = 0;
    for (size_t i = 1; i < point.y.size(); i++)
        if (std::abs(point.y[i] - y) < std::abs(point.y[closest] - y)) closest = i;
    return 2 * static_cast<int>(point.y.size() - closest) + roundEven(2 * (point.y[closest] - y) / point.unit) - 1;
}

}  // namespace

void addNotes(std::vector<Staff>& staves, const std::vector<HeadWithStem>& heads, const cv::Mat& headMask) {
    constexpr int ledgerLines = 4;
    for (auto& staff : staves) {
        for (const auto& [head, stem] : heads) {
            const StaffPoint* point = staff.at(head.x);
            if (!point) continue;
            if (head.y > point->y.back() + ledgerLines * staff.unit || head.y < point->y.front() - ledgerLines * staff.unit) continue;
            if (head.width < 0.5 * point->unit || head.height < 0.5 * point->unit) continue;

            const Box box{static_cast<int>(head.left()), static_cast<int>(head.top()), static_cast<int>(head.right()), static_cast<int>(head.bottom())};
            std::vector<NoteHead> single;
            const auto parts = splitClump(box, headMask, staff.unit);
            if (parts.size() <= 1) single.push_back({head.x, head.y, head.width, head.height});
            else {
                for (const auto& p : parts) {
                    single.push_back({static_cast<double>(roundEven((p.x1 + p.x2) / 2.0)), static_cast<double>(roundEven((p.y1 + p.y2) / 2.0)),
                                      static_cast<double>(p.width()), static_cast<double>(p.height())});
                }
            }
            for (auto& note : single) {
                const double unit = point->unit;
                if (note.width < 0.5 * unit || note.width > 3 * unit || note.height < 0.5 * unit || note.height > 2 * unit) continue;
                note.position = positionOn(*point, note.y);
                staff.notes.push_back(note);
            }
        }
    }
}

}  // namespace clefcatch
