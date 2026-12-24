// Follows homr's inference_segnet.py and noise_filtering.py.
#include "segment.h"

#include <opencv2/imgproc.hpp>

#include "clefcatch/engine.h"

namespace clefcatch {

cv::Mat segment(Model& model, const cv::Mat& grey) {
    constexpr int window = 320;
    constexpr size_t batchSize = 1;
    constexpr size_t area = static_cast<size_t>(window) * window;
    std::vector<cv::Point> places;
    // The last window of each row and column is moved back to fit, so it overlaps its neighbour.
    for (int y = 0; y < std::max(grey.rows, window); y += window)
        for (int x = 0; x < std::max(grey.cols, window); x += window)
            places.emplace_back(std::max(0, std::min(x, grey.cols - window)), std::max(0, std::min(y, grey.rows - window)));

    std::array<Ort::Float16_t, 256> asFloat;
    for (size_t i = 0; i < 256; i++) asFloat[i] = Ort::Float16_t(static_cast<float>(i));

    cv::Mat sum(grey.size(), CV_16U, cv::Scalar(0)), count(grey.size(), CV_16U, cv::Scalar(0));
    for (size_t start = 0; start < places.size(); start += batchSize) {
        const size_t n = std::min(batchSize, places.size() - start);
        std::vector<Ort::Float16_t> input(n * 3 * area, asFloat[255]);
        for (size_t i = 0; i < n; i++) {
            const cv::Rect part = cv::Rect(places[start + i], cv::Size(window, window)) & cv::Rect({0, 0}, grey.size());
            for (int y = 0; y < part.height; y++) {
                const uchar* row = grey.ptr<uchar>(part.y + y) + part.x;
                for (size_t c = 0; c < 3; c++) {
                    Ort::Float16_t* to = &input[(i * 3 + c) * area + static_cast<size_t>(y) * window];
                    for (int x = 0; x < part.width; x++) to[x] = asFloat[row[x]];
                }
            }
        }
        std::vector<Ort::Value> values;
        values.push_back(Model::tensor(input, {static_cast<int64_t>(n), 3, window, window}));
        const auto output = model.run({"input"}, values, {"output"});
        const auto* labels = output[0].GetTensorData<uint8_t>();
        for (size_t i = 0; i < n; i++) {
            const cv::Rect part = cv::Rect(places[start + i], cv::Size(window, window)) & cv::Rect({0, 0}, grey.size());
            const cv::Mat patch(window, window, CV_8U, const_cast<uint8_t*>(labels + i * area));
            cv::add(sum(part), patch({0, 0, part.width, part.height}), sum(part), cv::noArray(), CV_16U);
            cv::add(count(part), 1, count(part));
        }
    }
    // Where windows overlap, homr averages the class numbers. That has no real
    // meaning, but the later steps are tuned to it.
    cv::Mat classes(grey.size(), CV_8U);
    for (int y = 0; y < grey.rows; y++)
        for (int x = 0; x < grey.cols; x++)
            classes.at<uchar>(y, x) = static_cast<uchar>(sum.at<ushort>(y, x) / count.at<ushort>(y, x));
    return classes;
}

namespace {

/** Average strength of fine detail. Staff lines have little, fabric has a lot. */
double noiseIn(const cv::Mat& tile) {
    static const cv::Mat kernel = cv::Mat_<double>({3, 3}, {1, -2, 1, -2, 4, -2, 1, -2, 1});
    cv::Mat detail;
    cv::filter2D(tile, detail, CV_64F, kernel, {-1, -1}, 0, cv::BORDER_DEFAULT | cv::BORDER_ISOLATED);
    return cv::norm(detail, cv::NORM_L1) / static_cast<double>(tile.total());
}

/** Returns an empty image when nothing needs to be blanked out. */
cv::Mat areasWithoutNoise(const cv::Mat& staff) {
    constexpr int limit = 50;
    const int tileHeight = staff.rows / 20, tileWidth = staff.cols / 20;
    if (!tileHeight || !tileWidth) return {};
    const cv::Mat scaled = staff * 255;
    const auto tileAt = [&](int row, int column) {
        return cv::Rect(column * tileWidth, row * tileHeight, tileWidth, tileHeight) & cv::Rect({0, 0}, staff.size());
    };
    cv::Mat grid((staff.rows + tileHeight - 1) / tileHeight, (staff.cols + tileWidth - 1) / tileWidth, CV_8U);
    for (int r = 0; r < grid.rows; r++)
        for (int c = 0; c < grid.cols; c++) grid.at<uchar>(r, c) = static_cast<uchar>(static_cast<int>(noiseIn(scaled(tileAt(r, c)))));

    const auto noisy = [&](int r, int c) {
        return r >= 0 && c >= 0 && r < grid.rows && c < grid.cols && grid.at<uchar>(r, c) > limit;
    };
    cv::Mat mask(staff.size(), CV_8U, cv::Scalar(0));
    size_t blanked = 0;
    for (int r = 0; r < grid.rows; r++) {
        for (int c = 0; c < grid.cols; c++) {
            if (noisy(r, c) && (noisy(r - 1, c) || noisy(r + 1, c) || noisy(r, c - 1) || noisy(r, c + 1))) blanked++;
            else mask(tileAt(r, c)).setTo(255);
        }
    }
    // If most of the page seems noisy, the estimate is wrong.
    if (blanked == 0 || static_cast<double>(blanked) / static_cast<double>(grid.total()) > 0.5) return {};
    return mask;
}

}  // namespace

Masks splitClasses(const cv::Mat& classes, cv::Mat& grey) {
    const auto only = [&](PixelClass wanted) { return cv::Mat((classes == wanted) & 1); };
    Masks masks{only(StaffLine), only(OtherSymbol), only(StemOrRest), only(NoteHeadPixel), only(ClefOrKey)};
    const cv::Mat keep = areasWithoutNoise(masks.staff);
    if (!keep.empty()) {
        for (cv::Mat* m : {&masks.staff, &masks.symbols, &masks.stemsRests, &masks.noteHeads, &masks.clefsKeys, &grey}) *m &= keep;
    }
    // Makes the thin staff lines a little stronger.
    cv::dilate(masks.staff, masks.staff, cv::getStructuringElement(cv::MORPH_ELLIPSE, cv::Size(1, 2)));
    return masks;
}

}  // namespace clefcatch
