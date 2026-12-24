// Follows homr's autocrop.py, resize.py and color_adjust.py.
#include "prepare.h"

#include "clefcatch/engine.h"

#include <array>
#include <opencv2/geometry.hpp>
#include <opencv2/imgproc.hpp>

#include "maths.h"

namespace clefcatch {
namespace {

// Light and shadow change how bright paper is, but hardly its colour.
constexpr float maxColourDifference = 0.07f;

using Colour = std::array<float, 3>;

/** Colour without brightness: each channel divided by the sum of all three. */
Colour colourOf(const cv::Vec3b& p) {
    const float b = p[0] + 1.f, g = p[1] + 1.f, r = p[2] + 1.f;
    const float sum = b + g + r;
    return {b / sum, g / sum, r / sum};
}

float difference(const Colour& a, const Colour& b) {
    return std::abs(a[0] - b[0]) + std::abs(a[1] - b[1]) + std::abs(a[2] - b[2]);
}

Colour medianColour(const std::vector<cv::Vec3b>& pixels) {
    Colour result{};
    std::vector<float> channel(pixels.size());
    for (size_t c = 0; c < 3; c++) {
        for (size_t i = 0; i < pixels.size(); i++) channel[i] = colourOf(pixels[i])[c];
        result[c] = static_cast<float>(median(channel));
    }
    return result;
}

bool isPaper(const cv::Mat& strip, const Colour& paper) {
    if (strip.empty()) return true;
    std::vector<cv::Vec3b> pixels;
    pixels.reserve(strip.total());
    for (int y = 0; y < strip.rows; y++) {
        const auto* row = strip.ptr<cv::Vec3b>(y);
        pixels.insert(pixels.end(), row, row + strip.cols);
    }
    return difference(medianColour(pixels), paper) <= maxColourDifference;
}

/** Fills what lies beside the sheet, such as the corners of a desk, with the paper colour. */
cv::Mat removeSurroundings(const cv::Mat& crop, const std::vector<cv::Point>& sheet, const std::vector<cv::Vec3b>& paper) {
    cv::Mat beside(crop.size(), CV_8U, cv::Scalar(1));
    std::vector<cv::Point> hull;
    cv::convexHull(sheet, hull);
    cv::fillPoly(beside, std::vector<std::vector<cv::Point>>{hull}, cv::Scalar(0));

    cv::Vec3d paperColour;
    std::vector<double> channel(paper.size());
    for (int c = 0; c < 3; c++) {
        for (size_t i = 0; i < paper.size(); i++) channel[i] = paper[i][c];
        paperColour[c] = median(channel);
    }
    const double paperBrightness = (paperColour[0] + paperColour[1] + paperColour[2]) / 3;
    const Colour paperTone = medianColour(paper);

    cv::Mat smooth;
    cv::blur(crop, smooth, cv::Size(7, 7));
    cv::Mat background(crop.size(), CV_8U, cv::Scalar(0));
    for (int y = 0; y < crop.rows; y++) {
        const auto* from = smooth.ptr<cv::Vec3b>(y);
        const auto* outside = beside.ptr<uchar>(y);
        auto* to = background.ptr<uchar>(y);
        for (int x = 0; x < crop.cols; x++) {
            if (!outside[x]) continue;
            const auto& p = from[x];
            // The colour of dark pixels is noise; ink in a shadow must stay.
            const bool bright = (p[0] + p[1] + p[2]) / 3.0 > 0.25 * paperBrightness;
            to[x] = bright && difference(colourOf(p), paperTone) > maxColourDifference;
        }
    }
    // Include the pixels at the edge, which mix paper and background.
    cv::dilate(background, background, cv::Mat::ones(5, 5, CV_8U));
    cv::Mat result = crop.clone();
    result.setTo(cv::Scalar(static_cast<uchar>(paperColour[0]), static_cast<uchar>(paperColour[1]), static_cast<uchar>(paperColour[2])),
                 background & beside);
    return result;
}

}  // namespace

cv::Mat cropToPaper(const cv::Mat& photo, cv::Point& origin) {
    origin = {0, 0};
    cv::Mat grey;
    cv::cvtColor(photo, grey, cv::COLOR_BGR2GRAY);
    std::array<int, 256> histogram{};
    for (int y = 0; y < photo.rows; y++) {
        const auto* row = photo.ptr<cv::Vec3b>(y);
        for (int x = 0; x < photo.cols; x++) histogram[row[x][0]]++;
    }
    const int dominant = static_cast<int>(std::max_element(histogram.begin(), histogram.end()) - histogram.begin());

    cv::Mat bright, shape;
    cv::threshold(grey, bright, dominant - 30, 255, cv::THRESH_BINARY);
    cv::morphologyEx(bright, shape, cv::MORPH_CLOSE, cv::Mat::ones(7, 7, CV_8U));
    cv::morphologyEx(shape, shape, cv::MORPH_ERODE, cv::Mat::ones(9, 9, CV_8U));

    std::vector<std::vector<cv::Point>> contours;
    cv::findContours(shape, contours, cv::RETR_EXTERNAL, cv::CHAIN_APPROX_SIMPLE);
    double largest = 0;
    const std::vector<cv::Point>* sheet = nullptr;
    for (const auto& contour : contours) {
        const double area = cv::contourArea(contour);
        if (area > largest) {
            largest = area;
            sheet = &contour;
        }
    }
    if (!sheet) return photo;

    const cv::Rect box = cv::boundingRect(*sheet);
    const int width = photo.cols, height = photo.rows;
    if (box.width < width * 0.25 || box.height < height * 0.25) return photo;

    // A tenth of the paper's pixels is enough to know its colour.
    std::vector<cv::Vec3b> paper;
    size_t count = 0;
    for (int y = box.y; y < box.br().y; y++) {
        for (int x = box.x; x < box.br().x; x++) {
            if (bright.at<uchar>(y, x) && count++ % 10 == 0) paper.push_back(photo.at<cv::Vec3b>(y, x));
        }
    }
    if (paper.empty()) return photo;
    const Colour tone = medianColour(paper);

    // The shape was shrunk above, so keep a margin for staves near the edge.
    const int margin = std::max(5, std::max(width, height) / 100);
    int left = std::max(0, box.x - margin), top = std::max(0, box.y - margin);
    int right = std::min(width, box.br().x + margin), bottom = std::min(height, box.br().y + margin);
    // Where the strip beside the sheet is paper too, for instance in a shadow, keep it.
    const cv::Range rows(top, bottom), columns(left, right);
    const bool keepLeft = isPaper(photo(rows, cv::Range(0, left)), tone);
    const bool keepRight = isPaper(photo(rows, cv::Range(right, width)), tone);
    const bool keepTop = isPaper(photo(cv::Range(0, top), columns), tone);
    const bool keepBottom = isPaper(photo(cv::Range(bottom, height), columns), tone);
    if (keepLeft) left = 0;
    if (keepRight) right = width;
    if (keepTop) top = 0;
    if (keepBottom) bottom = height;
    if (left == 0 && top == 0 && right == width && bottom == height) return photo;

    origin = {left, top};
    std::vector<cv::Point> moved;
    for (const auto& p : *sheet) moved.push_back(p - origin);
    // A copy, because filters would otherwise look at pixels outside the crop.
    return removeSurroundings(photo(cv::Range(top, bottom), cv::Range(left, right)).clone(), moved, paper);
}

namespace {

constexpr int precisionBits = 22;

struct Weights {
    int first = 0;
    std::vector<int> values;
};

double bicubic(double x) {
    constexpr double a = -0.5;
    x = std::abs(x);
    if (x < 1) return ((a + 2) * x - (a + 3)) * x * x + 1;
    if (x < 2) return (((x - 5) * x + 8) * x - 4) * a;
    return 0;
}

std::vector<Weights> weightsFor(int from, int to) {
    const double scale = static_cast<double>(from) / to;
    const double filterScale = std::max(scale, 1.0);
    const double support = 2 * filterScale;
    std::vector<Weights> result(static_cast<size_t>(to));
    for (int i = 0; i < to; i++) {
        const double centre = (i + 0.5) * scale;
        const int first = std::max(0, static_cast<int>(centre - support + 0.5));
        const int last = std::min(from, static_cast<int>(centre + support + 0.5));
        std::vector<double> exact;
        double sum = 0;
        for (int x = first; x < last; x++) {
            exact.push_back(bicubic((x - centre + 0.5) * (1 / filterScale)));
            sum += exact.back();
        }
        auto& weights = result[static_cast<size_t>(i)];
        weights.first = first;
        for (double w : exact) {
            const double scaled = (sum != 0 ? w / sum : w) * (1 << precisionBits);
            weights.values.push_back(static_cast<int>(scaled < 0 ? scaled - 0.5 : scaled + 0.5));
        }
    }
    return result;
}

uchar toByte(int sum) { return cv::saturate_cast<uchar>(sum >> precisionBits); }

}  // namespace

cv::Mat scaleToModelWidth(const cv::Mat& image) {
    constexpr int target = 1920;
    if (image.cols == target) return image;
    const int height = roundEven(image.rows * (static_cast<double>(target) / image.cols));
    constexpr int half = 1 << (precisionBits - 1);

    const auto across = weightsFor(image.cols, target);
    cv::Mat wide(image.rows, target, CV_8UC3);
    cv::parallel_for_(cv::Range(0, image.rows), [&](const cv::Range& range) {
        for (int y = range.start; y < range.end; y++) {
            const auto* from = image.ptr<cv::Vec3b>(y);
            auto* to = wide.ptr<cv::Vec3b>(y);
            for (int x = 0; x < target; x++) {
                const auto& w = across[static_cast<size_t>(x)];
                cv::Vec3i sum(half, half, half);
                for (size_t k = 0; k < w.values.size(); k++) {
                    const auto& p = from[w.first + static_cast<int>(k)];
                    for (int c = 0; c < 3; c++) sum[c] += p[c] * w.values[k];
                }
                to[x] = {toByte(sum[0]), toByte(sum[1]), toByte(sum[2])};
            }
        }
    });
    if (height == image.rows) return wide;

    const auto down = weightsFor(image.rows, height);
    cv::Mat result(height, target, CV_8UC3);
    cv::parallel_for_(cv::Range(0, height), [&](const cv::Range& range) {
        std::vector<int> sums(static_cast<size_t>(target) * 3);
        for (int y = range.start; y < range.end; y++) {
            const auto& w = down[static_cast<size_t>(y)];
            std::fill(sums.begin(), sums.end(), half);
            for (size_t k = 0; k < w.values.size(); k++) {
                const auto* from = wide.ptr<uchar>(w.first + static_cast<int>(k));
                for (size_t i = 0; i < sums.size(); i++) sums[i] += from[i] * w.values[k];
            }
            auto* to = result.ptr<uchar>(y);
            for (size_t i = 0; i < sums.size(); i++) to[i] = toByte(sums[i]);
        }
    });
    return result;
}

bool isSideways(const cv::Mat& photo) {
    cv::Mat grey, small, ink;
    cv::cvtColor(photo, grey, cv::COLOR_BGR2GRAY);
    const double scale = 1200.0 / std::max(grey.cols, grey.rows);
    cv::resize(grey, small, {}, scale, scale, cv::INTER_AREA);
    cv::adaptiveThreshold(small, ink, 1, cv::ADAPTIVE_THRESH_MEAN_C, cv::THRESH_BINARY_INV, 15, 8);
    // Staff lines are by far the most common long thin lines on a page.
    constexpr int length = 31;
    cv::Mat across, upright;
    cv::morphologyEx(ink, across, cv::MORPH_OPEN, cv::Mat::ones(1, length, CV_8U));
    cv::morphologyEx(ink, upright, cv::MORPH_OPEN, cv::Mat::ones(length, 1, CV_8U));
    return cv::countNonZero(upright) > cv::countNonZero(across);
}

cv::Mat removeFaintMarks(const cv::Mat& photo) {
    // Compared with the paper around it. The upper limit is delicate: with our
    // first ten photos, 0.88 lost staff lines and 0.96 left ghost staves.
    constexpr float black = 0.25f, white = 0.92f;
    cv::Mat grey, small, paper;
    cv::cvtColor(photo, grey, cv::COLOR_BGR2GRAY);
    cv::resize(grey, small, {}, 0.25, 0.25, cv::INTER_AREA);
    cv::dilate(small, small, cv::Mat::ones(9, 9, CV_8U));
    cv::medianBlur(small, small, 51);
    cv::resize(small, paper, grey.size());
    cv::Mat result(grey.size(), CV_8U);
    for (int y = 0; y < grey.rows; y++) {
        const auto *from = grey.ptr<uchar>(y), *around = paper.ptr<uchar>(y);
        auto* to = result.ptr<uchar>(y);
        for (int x = 0; x < grey.cols; x++) {
            const float brightness = static_cast<float>(from[x]) / static_cast<float>(std::max<int>(around[x], 1));
            to[x] = static_cast<uchar>(std::clamp((brightness - black) / (white - black), 0.f, 1.f) * 255);
        }
    }
    cv::cvtColor(result, result, cv::COLOR_GRAY2BGR);
    return result;
}

cv::Mat evenOutContrast(const cv::Mat& image) {
    cv::Mat grey, result;
    cv::cvtColor(image, grey, cv::COLOR_BGR2GRAY);
    cv::createCLAHE(1.0, cv::Size(8, 8))->apply(grey, result);
    return result;
}

}  // namespace clefcatch
