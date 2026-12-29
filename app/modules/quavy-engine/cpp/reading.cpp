#include "reading.h"

#include <algorithm>
#include <cstdint>
#include <deque>
#include <fstream>
#include <memory>
#include <mutex>
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>
#include <optional>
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

namespace {

/** A page that has been read, and what it was read from. */
struct ReadPage {
    size_t size = 0;
    uint64_t content = 0;
    int turns = 0;
    bool strings = false;
    /** As JSON. Missing if it was not the first page then. */
    std::optional<std::string> heading;
    std::shared_ptr<const PageReading> reading;

    bool isOf(const ReadPage& other) const { return size == other.size && content == other.content && turns == other.turns && strings == other.strings; }
};

/** The newest comes last. Without the photos, these are small. */
std::deque<ReadPage> known;
std::mutex guard;
constexpr size_t most = 100;

/** Tells photos apart by their content, because a photo is copied when it goes into the library. */
ReadPage describe(const PhotoFile& photo, bool strings) {
    std::ifstream file(photo.path, std::ios::binary);
    ReadPage page{.content = 14695981039346656037u, .turns = photo.turns % 4, .strings = strings, .heading = {}, .reading = {}};
    std::vector<char> part(1 << 16);
    while (file.read(part.data(), static_cast<std::streamsize>(part.size())), file.gcount() > 0) {
        const auto count = static_cast<size_t>(file.gcount());
        page.size += count;
        for (size_t i = 0; i < count; i++) page.content = (page.content ^ static_cast<unsigned char>(part[i])) * 1099511628211u;
    }
    return page;
}

/** Empty if this page has not been read yet, or without its heading although that is needed. */
std::optional<ReadPage> recall(const ReadPage& wanted, bool isFirst) {
    const std::lock_guard lock(guard);
    const auto found = std::find_if(known.begin(), known.end(), [&](const ReadPage& p) { return p.isOf(wanted); });
    if (found == known.end() || (isFirst && !found->heading)) return std::nullopt;
    return *found;
}

void remember(ReadPage page) {
    const std::lock_guard lock(guard);
    std::erase_if(known, [&](const ReadPage& p) { return p.isOf(page); });
    known.push_back(std::move(page));
    if (known.size() > most) known.pop_front();
}

/** Reads a page, or takes what is known about it. "reportHeading" is only called for the first page. */
ReadPage readOrRecall(Engine& engine, const PhotoFile& file, bool strings, bool isFirst, const std::function<void(double)>& progress,
                      const std::function<void(const std::string&)>& reportHeading) {
    ReadPage page = describe(file, strings);
    if (auto found = recall(page, isFirst)) {
        if (isFirst) reportHeading(*found->heading);
        return *found;
    }
    // Finding the staves takes about a quarter of the time, reading them the rest.
    constexpr double finding = 0.25;
    progress(0);
    cv::Mat photo = load(file.path);
    if (page.turns) cv::rotate(photo, photo, page.turns == 1 ? cv::ROTATE_90_CLOCKWISE : page.turns == 2 ? cv::ROTATE_180 : cv::ROTATE_90_COUNTERCLOCKWISE);
    photo = removeFaintMarks(photo);
    const Page staves = engine.findStaves(std::move(photo), strings);
    if (isFirst) {
        Heading heading;
        try {
            heading = engine.readHeading(staves);
        } catch (const std::exception&) {
            // The music can be read without it.
        }
        page.heading = toJson(heading);
        reportHeading(*page.heading);
    }
    progress(finding);
    page.reading = engine.readPage(staves, [&](double share) { progress(finding + (1 - finding) * share); });
    remember(page);
    return page;
}

}  // namespace

std::string readAhead(const std::string& models, const PhotoFile& photo, bool strings, bool isFirst, const std::function<void(double)>& progress) {
    Engine engine(models);
    return Engine::join({readOrRecall(engine, photo, strings, isFirst, progress, [](const std::string&) {}).reading});
}

std::string readPiece(const std::string& models, const std::vector<PhotoFile>& photos, bool strings,
                      const std::function<void(double)>& progress, const std::function<void(const std::string&)>& reportHeading) {
    Engine engine(models);
    std::vector<std::shared_ptr<const PageReading>> pages;
    const auto count = static_cast<double>(photos.size());
    progress(0);
    for (const auto& photo : photos) {
        const auto done = static_cast<double>(pages.size());
        pages.push_back(readOrRecall(engine, photo, strings, pages.empty(), [&](double share) { progress((done + share) / count); }, reportHeading).reading);
        progress((done + 1) / count);
    }
    std::string score = Engine::join(pages);
    if (score.empty()) {
        throw std::runtime_error(strings ? "No notes were found. Tablature alone cannot be read yet. If there are notes, is the page upright, sharp and well lit?"
                                         : "No staves were found. Is the page upright, sharp and well lit?");
    }
    return score;
}

}  // namespace quavy
