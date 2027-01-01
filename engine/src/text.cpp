// Follows RapidOCR (https://github.com/RapidAI/RapidOCR, Apache-2.0), which runs
// the PP-OCR models. Two steps are left out: enlarging small pictures, because
// the callers do that where it helps, and checking for upside-down text.
#include "text.h"

#include <algorithm>
#include <cmath>
#include <opencv2/geometry.hpp>
#include <opencv2/imgproc.hpp>
#include <sstream>
#include <stdexcept>

#include "maths.h"
#include "shapes.h"

namespace quavy {
namespace {


/** Three equal colour channels with values from -1 to 1. */
std::vector<float> toInput(const cv::Mat& image) {
    std::vector<float> channels;
    channels.reserve(image.total() * 3);
    for (int c = 0; c < 3; c++)
        for (int y = 0; y < image.rows; y++)
            for (int x = 0; x < image.cols; x++) channels.push_back(static_cast<float>(image.at<uchar>(y, x)) / 127.5f - 1);
    return channels;
}

/** Clockwise from the top left. */
Corners cornersOf(const cv::RotatedRect& box) {
    Corners p;
    box.points(p.data());
    std::stable_sort(p.begin(), p.end(), [](const auto& a, const auto& b) { return a.x < b.x; });
    if (p[0].y > p[1].y) std::swap(p[0], p[1]);
    if (p[2].y > p[3].y) std::swap(p[2], p[3]);
    return {p[0], p[2], p[3], p[1]};
}

/** The average of the values inside a shape. */
double meanInside(const cv::Mat& values, const Corners& corners) {
    const cv::Rect box = cv::boundingRect(std::vector<cv::Point2f>(corners.begin(), corners.end())) & cv::Rect(0, 0, values.cols, values.rows);
    if (box.empty()) return 0;
    std::vector<cv::Point> shape;
    for (const auto& p : corners) shape.emplace_back(static_cast<int>(p.x) - box.x, static_cast<int>(p.y) - box.y);
    cv::Mat inside(box.size(), CV_8U, cv::Scalar(0));
    cv::fillPoly(inside, std::vector<std::vector<cv::Point>>{shape}, cv::Scalar(1));
    return cv::mean(values(box), inside)[0];
}

/** The model marks the core of each line of text. The boxes are grown to hold all of it. */
std::vector<Corners> findLines(Model& finder, const cv::Mat& image) {
    constexpr float minMark = 0.3f;
    constexpr double minMean = 0.5, growth = 1.6;
    constexpr int step = 32;  // The model needs multiples of this.
    const cv::Size size(std::max(1, cvRound(image.cols / static_cast<double>(step))) * step, std::max(1, cvRound(image.rows / static_cast<double>(step))) * step);
    cv::Mat scaled;
    cv::resize(image, scaled, size);
    auto pixels = toInput(scaled);
    std::vector<Ort::Value> values;
    values.push_back(Model::tensor(pixels, {1, 3, size.height, size.width}));
    auto output = finder.run({"x"}, values, {"fetch_name_0"});
    const cv::Mat marks(size, CV_32F, output[0].GetTensorMutableData<float>());

    cv::Mat marked = marks > minMark;
    cv::dilate(marked, marked, cv::Mat::ones(2, 2, CV_8U));
    std::vector<Corners> lines;
    for (const auto& shape : findBoxes(marked, {.minWidth = 3, .minHeight = 3}, false)) {
        cv::RotatedRect box = shape.rotatedRect();
        const float width = box.size.width, height = box.size.height;
        if (meanInside(marks, cornersOf(box)) < minMean) continue;
        const float more = static_cast<float>(width * height * growth / (width + height));  // half of it on each side
        box.size += cv::Size2f(more, more);
        Corners corners = cornersOf(box);
        for (auto& p : corners) {
            p.x = std::clamp(p.x * static_cast<float>(image.cols) / static_cast<float>(size.width), 0.f, static_cast<float>(image.cols - 1));
            p.y = std::clamp(p.y * static_cast<float>(image.rows) / static_cast<float>(size.height), 0.f, static_cast<float>(image.rows - 1));
        }
        lines.push_back(corners);
    }
    sortBy(lines, [](const Corners& c) { return std::pair(c[0].y, c[0].x); });
    return lines;
}

/** Cuts out a tilted line and turns it level. Empty if the text runs up or down. */
cv::Mat cutOut(const cv::Mat& image, const Corners& c) {
    const int width = static_cast<int>(std::max(cv::norm(c[0] - c[1]), cv::norm(c[2] - c[3])));
    const int height = static_cast<int>(std::max(cv::norm(c[0] - c[3]), cv::norm(c[1] - c[2])));
    if (width <= 3 || height <= 3 || height >= 1.5 * width) return {};
    const auto w = static_cast<float>(width), h = static_cast<float>(height);
    const Corners level{cv::Point2f(0, 0), cv::Point2f(w, 0), cv::Point2f(w, h), cv::Point2f(0, h)};
    cv::Mat result;
    cv::warpPerspective(image, result, cv::getPerspectiveTransform(c.data(), level.data()), {width, height}, cv::INTER_CUBIC, cv::BORDER_REPLICATE);
    return result;
}

/** What each output of the reading model stands for. The first one means "nothing here". */
std::vector<std::string> alphabetOf(Model& reader) {
    std::vector<std::string> alphabet{""};
    std::istringstream all(reader.note("character"));
    for (std::string character; std::getline(all, character);) alphabet.push_back(character);
    alphabet.emplace_back(" ");
    return alphabet;
}

FoundText readLine(Model& reader, const std::vector<std::string>& alphabet, const cv::Mat& line) {
    constexpr int height = 48, minWidth = 320;
    const int width = static_cast<int>(std::ceil(height * static_cast<double>(line.cols) / line.rows));
    cv::Mat scaled;
    cv::resize(line, scaled, {width, height});
    // Short lines are filled up with grey, which is 0 for the model.
    const int full = std::max(width, minWidth);
    std::vector<float> pixels(static_cast<size_t>(3 * height * full), 0.f);
    const auto input = toInput(scaled);
    for (int row = 0; row < 3 * height; row++) std::copy_n(input.begin() + row * width, width, pixels.begin() + row * full);
    std::vector<Ort::Value> values;
    values.push_back(Model::tensor(pixels, {1, 3, height, full}));
    const auto output = reader.run({"x"}, values, {"fetch_name_0"});
    const auto shape = output[0].GetTensorTypeAndShapeInfo().GetShape();
    const auto classes = static_cast<size_t>(shape[2]);
    if (classes != alphabet.size()) throw std::runtime_error("The text model does not fit its alphabet.");

    // The model gives one character for each narrow strip. A wide letter fills several.
    FoundText result;
    double sum = 0;
    size_t last = 0, count = 0;
    const auto* chances = output[0].GetTensorData<float>();
    for (int64_t strip = 0; strip < shape[1]; strip++, chances += classes) {
        // They add up to 1, so one above a half is the largest. This saves looking at all of the 18,710 characters.
        const auto* top = std::find_if(chances, chances + classes, [](float c) { return c > 0.51f; });
        if (top == chances + classes) top = std::max_element(chances, chances + classes);
        const auto best = static_cast<size_t>(top - chances);
        if (best != 0 && best != last) {
            result.text += alphabet[best];
            result.places.resize(result.text.size(), (static_cast<double>(strip) + 0.5) / static_cast<double>(shape[1]) * full / width);
            sum += chances[best];
            count++;
        }
        last = best;
    }
    result.confidence = count ? sum / static_cast<double>(count) : 0;
    return result;
}

}  // namespace

std::vector<std::pair<size_t, std::string>> wordsOf(const std::string& text, const char* separators) {
    std::vector<std::pair<size_t, std::string>> result;
    for (size_t at = 0; (at = text.find_first_not_of(separators, at)) != std::string::npos;) {
        const size_t end = std::min(text.find_first_of(separators, at), text.size());
        result.emplace_back(at, text.substr(at, end - at));
        at = end;
    }
    return result;
}

size_t lettersIn(const std::string& text) {
    return static_cast<size_t>(std::count_if(text.begin(), text.end(), [](char c) { return isLetter(static_cast<unsigned char>(c)); }));
}

std::string lettersOf(const std::string& text) {
    std::string result;
    for (char c : text)
        if (isLetter(static_cast<unsigned char>(c))) result += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return result;
}

std::string withPlainDashes(std::string text) {
    for (const char* dash : {"–", "—", "−"})
        for (size_t at; (at = text.find(dash)) != std::string::npos;) text.replace(at, 3, " - ");
    return text;
}

void TextReader::read(const std::vector<cv::Mat>& images, const std::function<bool(size_t, const Corners&)>& isWanted, const std::function<void(size_t, FoundText)>& onFound) {
    if (!finder) finder.emplace(load("text_finder"));
    std::vector<std::vector<Corners>> lines;
    for (const auto& image : images) lines.push_back(findLines(*finder, image));
    for (size_t i = 0; i < images.size(); i++) {
        for (const auto& corners : lines[i]) {
            if (!isWanted(i, corners)) continue;
            const cv::Mat line = cutOut(images[i], corners);
            if (line.empty()) continue;
            if (!reader) {
                reader.emplace(load("text_reader"));
                alphabet = alphabetOf(*reader);
            }
            FoundText found = readLine(*reader, alphabet, line);
            found.corners = corners;
            if (!found.text.empty()) onFound(i, std::move(found));
        }
    }
}

std::vector<FoundText> TextReader::read(const cv::Mat& image) {
    std::vector<FoundText> result;
    read({image}, [](size_t, const Corners&) { return true; }, [&](size_t, FoundText found) { result.push_back(std::move(found)); });
    return result;
}

}  // namespace quavy
