// Tilted boxes and ellipses around the shapes found on the page.
#pragma once

#include <memory>
#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>
#include <vector>

namespace quavy {

struct Shape {
    double x = 0, y = 0, width = 0, height = 0;
    /** In degrees, always between -45 and 45. */
    double angle = 0;
    /** Outline with whole-number corners, used to check whether shapes touch. */
    std::vector<cv::Point> outline;
    /** The points that the shape was fitted around. */
    std::shared_ptr<const std::vector<cv::Point>> contour;
    /** Equal for staff line pieces that are the same; see numberFragments(). */
    int id = -1;

    static Shape box(double x, double y, double width, double height, double angle, std::shared_ptr<const std::vector<cv::Point>> contour = nullptr);
    static Shape boxAround(std::vector<cv::Point> contour);
    static Shape ellipseFrom(double x, double y, double width, double height, double angle, std::shared_ptr<const std::vector<cv::Point>> contour = nullptr);

    double left() const { return x - width / 2; }
    double right() const { return x + width / 2; }
    double top() const { return y - height / 2; }
    double bottom() const { return y + height / 2; }

    Shape moved(double dx) const;
    Shape taller(double by) const;
    /** Only for ellipses. */
    Shape thicker(double by) const;

    /** Height of the centre line at another x, following the slope. */
    double centreAt(double atX) const;
    bool touches(const Shape& other) const;
    bool touchesAny(const std::vector<Shape>& others) const;
    /** Like touches(), but with exact instead of whole-number corners. */
    bool intersects(const Shape& other) const;
    cv::RotatedRect rotatedRect() const;

private:
    bool mayTouch(const Shape& other) const;
};

struct SizeLimits {
    double minWidth = 0, minHeight = 0, maxWidth = 1e9, maxHeight = 1e9;
};

/** The outlines of the separate shapes in an image, and of the holes in them. */
std::vector<std::vector<cv::Point>> contoursOf(const cv::Mat& mask);

/** Finds the separate shapes in a 0/1 image. With merge, touching boxes become one. */
std::vector<Shape> findBoxes(const cv::Mat& mask, const SizeLimits& limits, bool merge);
std::vector<Shape> findEllipses(const cv::Mat& mask, const SizeLimits& limits);

/** The box around one of the shapes from cv::connectedComponentsWithStats(). */
inline cv::Rect boxOf(const cv::Mat& stats, int i) {
    return {stats.at<int>(i, cv::CC_STAT_LEFT), stats.at<int>(i, cv::CC_STAT_TOP), stats.at<int>(i, cv::CC_STAT_WIDTH), stats.at<int>(i, cv::CC_STAT_HEIGHT)};
}

}  // namespace quavy
