#include "reading.h"

#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>
#include <stdexcept>

#include "quavy/engine.h"

namespace quavy {

namespace {

cv::Mat load(const std::string& path, int mode = cv::IMREAD_COLOR) {
    cv::Mat photo = cv::imread(path, mode);
    if (photo.empty()) throw std::runtime_error("This photo cannot be opened.");
    return photo;
}

}  // namespace

bool isSideways(const std::string& path, int longest) {
    // The engine looks at 1200 pixels, so twice as many are plenty.
    const int mode = longest >= 19200 ? cv::IMREAD_REDUCED_COLOR_8 : longest >= 9600 ? cv::IMREAD_REDUCED_COLOR_4 : longest >= 4800 ? cv::IMREAD_REDUCED_COLOR_2 : cv::IMREAD_COLOR;
    return isSideways(load(path, mode));
}

std::string readPiece(const std::string& models, const std::vector<PhotoFile>& photos, bool strings,
                      const std::function<void(double)>& progress, const std::function<void(const std::string&)>& reportHeading) {
    Engine engine(models);
    std::vector<Page> pages;
    // Finding the staves takes about a quarter of the time, reading them the rest.
    constexpr double finding = 0.25;
    progress(0);
    for (const auto& [path, turns] : photos) {
        cv::Mat photo = load(path);
        const int turn = turns % 4;
        if (turn) cv::rotate(photo, photo, turn == 1 ? cv::ROTATE_90_CLOCKWISE : turn == 2 ? cv::ROTATE_180 : cv::ROTATE_90_COUNTERCLOCKWISE);
        photo = removeFaintMarks(photo);
        pages.push_back(engine.findStaves(std::move(photo), strings));
        if (pages.size() == 1) {
            Heading heading;
            try {
                heading = engine.readHeading(pages[0]);
            } catch (const std::exception&) {
                // The music can be read without it.
            }
            reportHeading(toJson(heading));
        }
        progress(finding * static_cast<double>(pages.size()) / static_cast<double>(photos.size()));
    }
    std::string score = engine.read(pages, [&](double share) { progress(finding + (1 - finding) * share); });
    if (score.empty()) {
        throw std::runtime_error(strings ? "No notes were found. Tablature alone cannot be read yet. If there are notes, is the page upright, sharp and well lit?"
                                         : "No staves were found. Is the page upright, sharp and well lit?");
    }
    return score;
}

}  // namespace quavy
