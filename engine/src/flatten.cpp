// Follows homr's staff_dewarping.py, staff_regions.py and the first half of staff_parsing.py.
#include "flatten.h"

#include <array>
#include <cmath>
#include <memory>
#include <opencv2/geometry.hpp>
#include <opencv2/imgproc.hpp>
#include <optional>

#include "maths.h"

namespace clefcatch {
namespace {

using Triangle = std::array<cv::Point2f, 3>;

bool isFlat(const Triangle& t) {
    const cv::Point2f a = t[1] - t[0], b = t[2] - t[0];
    return std::abs(a.x * b.y - a.y * b.x) / 2.0 < 1e-6;
}

/** Bends an image by moving points. In between, each triangle of points is moved as a whole. */
class Bend {
public:
    Bend() = default;

    Bend(const std::vector<cv::Point2f>& from, const std::vector<cv::Point2f>& to) {
        cv::Rect around = cv::boundingRect(from);
        around = {around.x - 10, around.y - 10, around.width + 20, around.height + 20};
        cv::Subdiv2D subdivision(around);
        for (const auto& p : from) subdivision.insert(p);
        std::vector<cv::Vec6f> found;
        subdivision.getTriangleList(found);
        const auto indexOf = [&](cv::Point2f p) -> std::optional<size_t> {
            size_t best = 0;
            const auto distance = [&](size_t i) { return std::hypot(from[i].x - p.x, from[i].y - p.y); };
            for (size_t i = 1; i < from.size(); i++)
                if (distance(i) < distance(best)) best = i;
            return distance(best) < 1e-3f ? std::optional(best) : std::nullopt;
        };
        for (const auto& t : found) {
            const auto a = indexOf({t[0], t[1]}), b = indexOf({t[2], t[3]}), c = indexOf({t[4], t[5]});
            if (!a || !b || !c) continue;
            const Piece piece{{from[*a], from[*b], from[*c]}, {to[*a], to[*b], to[*c]}, {}};
            // Skipping flat ones keeps the order of the others, which decides on shared edges.
            if (isFlat(piece.from) || isFlat(piece.to)) continue;
            pieces.push_back(piece);
            pieces.back().move = cv::getAffineTransform(piece.from.data(), piece.to.data());
        }
    }

    cv::Point2d apply(cv::Point2d p) const {
        for (const auto& piece : pieces)
            if (contains(piece.from, p)) return moved(piece.move, p);
        return p;
    }

    cv::Point2d undo(cv::Point2d p) const {
        for (const auto& piece : pieces) {
            if (!isInside(piece.to, p)) continue;
            cv::Mat inverse;
            cv::invertAffineTransform(piece.move, inverse);
            return moved(inverse, p);
        }
        return p;
    }

    cv::Mat apply(const cv::Mat& image) const {
        if (pieces.empty()) return image;
        constexpr int fill = 1;
        cv::Mat result(image.size(), CV_8U, cv::Scalar(fill));
        const cv::Rect all({0, 0}, image.size());
        for (const auto& piece : pieces) {
            const cv::Rect source = cv::boundingRect(std::vector(piece.from.begin(), piece.from.end()));
            const cv::Rect target = cv::boundingRect(std::vector(piece.to.begin(), piece.to.end()));
            const cv::Rect visible = source & all, clipped = target & all;
            if (visible.empty() || clipped.empty()) continue;
            Triangle a, b;
            std::vector<cv::Point> corners;
            for (size_t i = 0; i < 3; i++) {
                a[i] = piece.from[i] - cv::Point2f(source.tl());
                b[i] = piece.to[i] - cv::Point2f(target.tl());
                corners.emplace_back(static_cast<int>(b[i].x), static_cast<int>(b[i].y));
            }
            cv::Mat part, mask(target.size(), CV_8U, cv::Scalar(0));
            cv::warpAffine(image(visible), part, cv::getAffineTransform(a.data(), b.data()), target.size(), cv::INTER_LINEAR, cv::BORDER_CONSTANT,
                           cv::Scalar(fill));
            cv::fillConvexPoly(mask, corners, cv::Scalar(255));
            const cv::Rect inside(clipped.tl() - target.tl(), clipped.size());
            part(inside).copyTo(result(clipped), mask(inside));
        }
        return result;
    }

private:
    struct Piece {
        Triangle from, to;
        cv::Mat move;
    };
    std::vector<Piece> pieces;

    static cv::Point2d moved(const cv::Mat& m, cv::Point2d p) {
        const double x = static_cast<float>(p.x), y = static_cast<float>(p.y);
        return {m.at<double>(0, 0) * x + m.at<double>(0, 1) * y + m.at<double>(0, 2), m.at<double>(1, 0) * x + m.at<double>(1, 1) * y + m.at<double>(1, 2)};
    }

    static bool contains(const Triangle& t, cv::Point2d at) {
        const auto [x, y] = cv::Point2f(at);
        const float whole = (t[1].y - t[2].y) * (t[0].x - t[2].x) + (t[2].x - t[1].x) * (t[0].y - t[2].y);
        if (std::abs(whole) < 1e-10f) return false;
        const float a = ((t[1].y - t[2].y) * (x - t[2].x) + (t[2].x - t[1].x) * (y - t[2].y)) / whole;
        const float b = ((t[2].y - t[0].y) * (x - t[2].x) + (t[0].x - t[2].x) * (y - t[2].y)) / whole;
        const float c = 1 - a - b;
        return a >= -1e-10f && b >= -1e-10f && c >= -1e-10f;
    }

    static bool isInside(const Triangle& t, cv::Point2d p) {
        const auto side = [&](const cv::Point2f& a, const cv::Point2f& b) { return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); };
        const double d1 = side(t[0], t[1]), d2 = side(t[1], t[2]), d3 = side(t[2], t[0]);
        return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    }
};

/** Follows the middle line of the staff at several heights and finds how to make it level. */
Bend straighten(const Staff& staff, const cv::Mat& image) {
    std::vector<cv::Point2f> from{{0, 0}, {static_cast<float>(image.cols), 0}}, to = from;
    const auto add = [&](int x, int y, int level) {
        from.emplace_back(static_cast<float>(x), static_cast<float>(y));
        to.emplace_back(static_cast<float>(x), static_cast<float>(level));
    };
    constexpr int margin = 10;
    const int step = image.rows / 6;
    std::optional<double> first;
    for (int y = 2; step > 0 && y < image.rows - 2; y += step) {
        std::vector<cv::Point> line;
        for (int x = 2; x < image.cols; x += 80) {
            const StaffPoint* p = staff.at(x);
            if (!p) continue;
            if (!first) first = p->y[2];
            const int shifted = y + static_cast<int>(p->y[2] - *first);
            if (x >= margin && x <= image.cols - margin && shifted >= margin && shifted <= image.rows - margin) line.emplace_back(x, shifted);
        }
        if (line.size() <= 2) continue;
        double sum = 0;
        for (const auto& p : line) sum += p.y;
        const int level = static_cast<int>(sum / static_cast<double>(line.size()));
        add(0, line.front().y, level);
        for (const auto& p : line) add(p.x, p.y, level);
        add(image.cols, line.back().y, level);
    }
    add(0, image.rows, image.rows);
    add(image.cols, image.rows, image.rows);
    try {
        return {from, to};
    } catch (const cv::Exception&) {
        return {};  // Without straightening the staff can still be read, just less well.
    }
}

/** Whitens large dark areas at the edge, such as a shadow or the table. */
void removeDarkEdges(cv::Mat& image, double unit) {
    cv::Mat dark;
    cv::threshold(image, dark, 97, 255, cv::THRESH_BINARY_INV);
    std::vector<std::vector<cv::Point>> contours;
    std::vector<cv::Vec4i> hierarchy;
    cv::findContours(dark, contours, hierarchy, cv::RETR_TREE, cv::CHAIN_APPROX_SIMPLE);
    for (const auto& contour : contours) {
        const cv::Rect box = cv::boundingRect(contour);
        if (box.width < 2 * unit || box.height < 2 * unit) continue;
        const bool atEdge = box.x == 0 || box.y == 0 || box.br().x == image.cols || box.br().y == image.rows;
        if (atEdge && cv::mean(dark(box))[0] >= 127) image(box).setTo(255);
    }
}

/** Cuts out a rectangle, limited to the image. */
cv::Mat cut(const cv::Mat& image, const std::array<double, 4>& box, cv::Point& origin) {
    const auto limit = [](double v, int size) { return std::max(0, std::min(size - 1, roundEven(v))); };
    origin = {limit(box[0], image.cols), limit(box[1], image.rows)};
    return image(cv::Range(origin.y, std::max(origin.y, limit(box[3], image.rows))), cv::Range(origin.x, std::max(origin.x, limit(box[2], image.cols)))).clone();
}

template <typename Move>
Staff transformed(const Staff& staff, Move move) {
    std::vector<StaffPoint> grid;
    for (const auto& p : staff.grid) {
        std::vector<double> xs, ys;
        for (double y : p.y) {
            const cv::Point2d q = move(cv::Point2d(p.x, y));
            xs.push_back(q.x);
            ys.push_back(q.y);
        }
        grid.emplace_back(mean(xs), std::move(ys), p.angle);
    }
    Staff result(std::move(grid));
    result.grand = staff.grand;
    for (const auto& b : staff.barLines) result.barLines.push_back(move(b));
    for (auto n : staff.notes) {
        const cv::Point2d q = move(cv::Point2d(n.x, n.y));
        n.x = q.x, n.y = q.y;
        result.notes.push_back(n);
    }
    return result;
}

}  // namespace

StaffImage flattenStaff(const Staff& staff, const std::vector<System>& systems, const cv::Mat& page) {
    // Take in some space above and below, but nothing of the next staves.
    double above = 0, below = 1e12;
    for (const auto& system : systems) {
        for (const auto& other : system.staves) {
            if (other.minX > staff.maxX || staff.minX > other.maxX) continue;
            if (other.minY < staff.minY) above = std::max(above, other.maxY);
            if (other.maxY > staff.maxY) below = std::min(below, other.minY);
        }
    }
    const int left = static_cast<int>(staff.minX - 2 * staff.unit), right = static_cast<int>(staff.maxX + 2 * staff.unit);
    const int top = static_cast<int>(std::max(staff.minY - 4 * staff.unit, above)), bottom = static_cast<int>(std::min(staff.maxY + 4 * staff.unit, below));
    const double w = std::max(1, right - left), h = std::max(1, bottom - top);
    cv::Size size;
    if (h / w > static_cast<double>(StaffImage::height) / StaffImage::width) size = {static_cast<int>(w / h * StaffImage::height), StaffImage::height};
    else size = {StaffImage::width, static_cast<int>(h / w * StaffImage::width)};
    size.width = std::max(size.width, 1);
    size.height = std::max(size.height, 1);
    const double scale = size.height / h;

    cv::Mat scaled;
    cv::resize(page, scaled, cv::Size(static_cast<int>(page.cols * scale), static_cast<int>(page.rows * scale)));
    const double pageScaleX = static_cast<double>(scaled.cols) / page.cols, pageScaleY = static_cast<double>(scaled.rows) / page.rows;
    std::array<double, 4> region{};
    const std::array<int, 4> edges{left, top, right, bottom};
    for (size_t i = 0; i < 4; i++) region[i] = std::nearbyint(edges[i] * scale);
    cv::Point outer, inner;
    cv::Mat image = cut(scaled, {region[0] - 10, region[1] - 50, region[2] + 10, region[3] + 50}, outer);
    const cv::Point2d origin(outer.x / scale, outer.y / scale);
    const Staff local = transformed(staff, [&](cv::Point2d p) { return (p - origin) * scale; });

    const auto bend = std::make_shared<Bend>(straighten(local, image));
    image = cut(bend->apply(image), {region[0] - outer.x, region[1] - outer.y, region[2] - outer.x, region[3] - outer.y}, inner);
    if (image.empty()) image = cv::Mat(1, 1, CV_8U, cv::Scalar(255));
    removeDarkEdges(image, local.unit);

    const double finalX = static_cast<double>(size.width) / image.cols, finalY = static_cast<double>(size.height) / image.rows;
    const int offset = (StaffImage::height - size.height) / 2;
    cv::Mat fitted, canvas(StaffImage::height, StaffImage::width, CV_8U, cv::Scalar(255));
    cv::resize(image, fitted, size);
    fitted.copyTo(canvas({0, offset, size.width, size.height}));

    return {canvas,
            transformed(local,
                        [&](cv::Point2d p) {
                            const cv::Point2d q = bend->apply(p);
                            return cv::Point2d((q.x - inner.x) * finalX, (q.y - inner.y) * finalY + offset);
                        }),
            [=](cv::Point2d p) {
                const cv::Point2d q = bend->undo({p.x / finalX + inner.x, (p.y - offset) / finalY + inner.y});
                return cv::Point2d((q.x + outer.x) / pageScaleX, (q.y + outer.y) / pageScaleY);
            }};
}

}  // namespace clefcatch
