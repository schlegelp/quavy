// Follows homr's bounding_boxes.py.
#include "shapes.h"

#include <cmath>
#include <map>
#include <numeric>
#include <opencv2/geometry.hpp>
#include <opencv2/imgproc.hpp>

namespace clefcatch {
namespace {

using Contour = std::shared_ptr<const std::vector<cv::Point>>;

cv::RotatedRect toRect(double x, double y, double width, double height, double angle) {
    return {cv::Point2f(static_cast<float>(x), static_cast<float>(y)), cv::Size2f(static_cast<float>(width), static_cast<float>(height)),
            static_cast<float>(angle)};
}

/** Sets position and size so that the angle is between -45 and 45 degrees. */
void setBox(Shape& s, double x, double y, double width, double height, double angle) {
    if (angle > 135) angle -= 180;
    else if (angle < -135) angle += 180;
    else if (angle > 45) {
        angle -= 90;
        std::swap(width, height);
    } else if (angle < -45) {
        angle += 90;
        std::swap(width, height);
    }
    s.x = x, s.y = y, s.width = width, s.height = height, s.angle = angle;
}

bool overlap(const std::vector<cv::Point>& a, const std::vector<cv::Point>& b) {
    const std::vector<cv::Point2f> fa(a.begin(), a.end()), fb(b.begin(), b.end());
    std::vector<cv::Point2f> common;
    if (cv::intersectConvexConvex(fa, fb, common) > 0) return true;
    // Shapes that share only an edge or a corner count as touching.
    for (const auto& p : fa)
        if (cv::pointPolygonTest(b, p, false) >= 0) return true;
    for (const auto& p : fb)
        if (cv::pointPolygonTest(a, p, false) >= 0) return true;
    return false;
}

/** Groups shapes that touch directly or through others, in order of their first member. */
std::vector<std::vector<size_t>> groupTouching(const std::vector<Shape>& shapes) {
    std::vector<size_t> parent(shapes.size());
    std::iota(parent.begin(), parent.end(), size_t{0});
    const auto find = [&](size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    for (size_t i = 0; i < shapes.size(); i++)
        for (size_t j = i + 1; j < shapes.size(); j++)
            if (find(i) != find(j) && shapes[i].touches(shapes[j])) parent[find(j)] = find(i);
    std::map<size_t, size_t> groupOf;
    std::vector<std::vector<size_t>> groups;
    for (size_t i = 0; i < shapes.size(); i++) {
        const auto [entry, isNew] = groupOf.try_emplace(find(i), groups.size());
        if (isNew) groups.emplace_back();
        groups[entry->second].push_back(i);
    }
    return groups;
}

template <typename Make>
std::vector<Shape> mergeTouching(const std::vector<Shape>& shapes, Make make) {
    std::vector<Shape> result;
    for (const auto& group : groupTouching(shapes)) {
        std::vector<cv::Point> all;
        for (size_t i : group) all.insert(all.end(), shapes[i].contour->begin(), shapes[i].contour->end());
        const auto rect = cv::minAreaRect(all);
        result.push_back(make(rect.center.x, rect.center.y, rect.size.width, rect.size.height, rect.angle,
                              std::make_shared<const std::vector<cv::Point>>(std::move(all))));
    }
    return result;
}

bool hasSize(const cv::RotatedRect& r) { return r.size.width > 0 && r.size.height > 0; }

bool fits(const Shape& s, const SizeLimits& l) {
    return s.width >= l.minWidth && s.height >= l.minHeight && s.width <= l.maxWidth && s.height <= l.maxHeight;
}

std::vector<std::vector<cv::Point>> contoursOf(const cv::Mat& mask) {
    std::vector<std::vector<cv::Point>> contours;
    std::vector<cv::Vec4i> hierarchy;
    cv::findContours(mask, contours, hierarchy, cv::RETR_TREE, cv::CHAIN_APPROX_SIMPLE);
    return contours;
}

}  // namespace

Shape Shape::box(double x, double y, double width, double height, double angle, Contour contour) {
    Shape s;
    setBox(s, x, y, width, height, angle);
    s.contour = std::move(contour);
    std::array<cv::Point2f, 4> corners;
    toRect(x, y, width, height, angle).points(corners.data());
    for (const auto& c : corners) s.outline.emplace_back(static_cast<int>(c.x), static_cast<int>(c.y));
    return s;
}

Shape Shape::boxAround(std::vector<cv::Point> contour) {
    const auto r = cv::minAreaRect(contour);
    return box(r.center.x, r.center.y, r.size.width, r.size.height, r.angle, std::make_shared<const std::vector<cv::Point>>(std::move(contour)));
}

Shape Shape::ellipseFrom(double x, double y, double width, double height, double angle, Contour contour) {
    Shape s;
    setBox(s, x, y, width, height, angle);
    s.contour = std::move(contour);
    s.ellipse = true;
    cv::ellipse2Poly(cv::Point(static_cast<int>(x), static_cast<int>(y)), cv::Size(static_cast<int>(width / 2), static_cast<int>(height / 2)),
                     static_cast<int>(angle), 0, 360, 1, s.outline);
    return s;
}

Shape Shape::moved(double dx) const { return box(x + dx, y, width, height, angle, contour); }
Shape Shape::taller(double by) const { return box(x, y, width, height + by, angle, contour); }
Shape Shape::thicker(double by) const {
    return ellipse ? ellipseFrom(x, y, width + by, height + by, angle, contour) : box(x, y, width + by, height + by, angle, contour);
}

double Shape::centreAt(double atX) const { return (atX - x) * std::tan(angle / 180 * CV_PI) + y; }

cv::RotatedRect Shape::rotatedRect() const { return toRect(x, y, width, height, angle); }

bool Shape::mayTouch(const Shape& other) const {
    return std::hypot(x - other.x, y - other.y) <= std::max(width, height) + std::max(other.width, other.height);
}

bool Shape::touches(const Shape& other) const { return mayTouch(other) && overlap(outline, other.outline); }

bool Shape::touchesAny(const std::vector<Shape>& others) const {
    return std::any_of(others.begin(), others.end(), [&](const Shape& o) { return touches(o); });
}

bool Shape::intersects(const Shape& other) const {
    if (!mayTouch(other)) return false;
    std::vector<cv::Point2f> common;
    return cv::rotatedRectangleIntersection(rotatedRect(), other.rotatedRect(), common) != cv::INTERSECT_NONE;
}

std::vector<Shape> findBoxes(const cv::Mat& mask, const SizeLimits& limits, bool merge) {
    std::vector<Shape> result;
    for (auto& contour : contoursOf(mask)) {
        const auto r = cv::minAreaRect(contour);
        if (!hasSize(r)) continue;
        Shape s = Shape::box(r.center.x, r.center.y, r.size.width, r.size.height, r.angle,
                             std::make_shared<const std::vector<cv::Point>>(std::move(contour)));
        if (fits(s, limits)) result.push_back(std::move(s));
    }
    return merge ? mergeTouching(result, Shape::box) : result;
}

std::vector<Shape> findEllipses(const cv::Mat& mask, const SizeLimits& limits) {
    std::vector<Shape> result;
    for (auto& contour : contoursOf(mask)) {
        if (contour.size() < 5) continue;  // OpenCV cannot fit an ellipse to fewer points.
        const auto r = cv::fitEllipse(contour);
        if (!hasSize(r)) continue;
        Shape s = Shape::ellipseFrom(r.center.x, r.center.y, r.size.width, r.size.height, r.angle,
                                     std::make_shared<const std::vector<cv::Point>>(std::move(contour)));
        if (fits(s, limits)) result.push_back(std::move(s));
    }
    return mergeTouching(result, Shape::ellipseFrom);
}

}  // namespace clefcatch
