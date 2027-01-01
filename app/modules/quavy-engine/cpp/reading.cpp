#include "reading.h"

#include <algorithm>
#include <deque>
#include <fstream>
#include <iterator>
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

/** What a page was read from. The photo counts by its content, because it is copied when it goes into the library. */
struct PageKey {
    size_t size = 0, hash = 0;
    int turns = 0;
    bool strings = false;

    bool operator==(const PageKey&) const = default;
};

struct ReadPage {
    PageKey key;
    std::shared_ptr<const PageReading> reading;
    /** As JSON. Missing if it was not the first page then. */
    std::optional<std::string> heading;
};

/** The newest comes last. Without the photos, these are small. */
std::deque<ReadPage> known;
std::mutex guard;
constexpr size_t most = 100;

PageKey keyOf(const PhotoFile& photo, bool strings) {
    std::ifstream file(photo.path, std::ios::binary);
    const std::string content{std::istreambuf_iterator<char>(file), {}};
    return {.size = content.size(), .hash = std::hash<std::string>{}(content), .turns = photo.turns % 4, .strings = strings};
}

std::optional<ReadPage> recall(const PageKey& key) {
    const std::lock_guard lock(guard);
    const auto found = std::find_if(known.begin(), known.end(), [&](const ReadPage& p) { return p.key == key; });
    return found == known.end() ? std::nullopt : std::optional(*found);
}

void remember(const ReadPage& page) {
    const std::lock_guard lock(guard);
    std::erase_if(known, [&](const ReadPage& p) { return p.key == page.key; });
    known.push_back(page);
    if (known.size() > most) known.pop_front();
}

/** Reads a page, or only what is not known about it yet. "reportHeading" is only called for the first page. */
std::shared_ptr<const PageReading> readOrRecall(Engine& engine, const PhotoFile& file, bool strings, bool isFirst, const std::function<void(double)>& progress,
                                                const std::function<void(const std::string&)>& reportHeading) {
    const PageKey key = keyOf(file, strings);
    ReadPage page = recall(key).value_or(ReadPage{.key = key, .reading = {}, .heading = {}});
    if (page.reading && (page.heading || !isFirst)) {
        if (isFirst) reportHeading(*page.heading);
        return page.reading;
    }
    // Finding the staves takes about a quarter of the time, reading them the rest.
    constexpr double finding = 0.25;
    progress(0);
    cv::Mat photo = load(file.path);
    if (key.turns) cv::rotate(photo, photo, key.turns == 1 ? cv::ROTATE_90_CLOCKWISE : key.turns == 2 ? cv::ROTATE_180 : cv::ROTATE_90_COUNTERCLOCKWISE);
    photo = removeFaintMarks(photo);
    const Page staves = engine.findStaves(std::move(photo), strings);
    bool isComplete = true;
    if (isFirst) {
        Heading heading;
        try {
            heading = engine.readHeading(staves);
        } catch (const std::exception&) {
            // The music can be read without it.
            isComplete = false;
        }
        page.heading = toJson(heading);
        reportHeading(*page.heading);
    }
    progress(finding);
    // It is known if another page came first until now.
    if (!page.reading) page.reading = engine.readPage(staves, [&](double share) { progress(finding + (1 - finding) * share); });
    // Otherwise the next reading tries again.
    if (isComplete && Engine::isComplete(*page.reading)) remember(page);
    return page.reading;
}

}  // namespace

std::string readAhead(const std::string& models, const PhotoFile& photo, bool strings, bool isFirst,
                      const std::function<void(double)>& progress, const std::function<void(const std::string&)>& reportHeading) {
    Engine engine(models);
    const auto page = readOrRecall(engine, photo, strings, isFirst, progress, reportHeading);
    progress(recall(keyOf(photo, strings)) ? 1 : 0);
    // Only a guitar or ukulele can play those, see readPiece().
    return !strings && Engine::hasOnlyChords({page}) ? "" : Engine::join({page});
}

std::string readPiece(const std::string& models, const std::vector<PhotoFile>& photos, bool strings,
                      const std::function<void(double)>& progress, const std::function<void(const std::string&)>& reportHeading) {
    Engine engine(models);
    std::vector<std::shared_ptr<const PageReading>> pages;
    const auto count = static_cast<double>(photos.size());
    progress(0);
    for (const auto& photo : photos) {
        const auto done = static_cast<double>(pages.size());
        pages.push_back(readOrRecall(engine, photo, strings, pages.empty(), [&](double share) { progress((done + share) / count); }, reportHeading));
        progress((done + 1) / count);
    }
    if (!strings && Engine::hasOnlyChords(pages)) throw std::runtime_error("There are only words and chords, but no notes. To strum the chords, choose guitar or ukulele as the instrument.");
    std::string score = Engine::join(pages);
    if (score.empty()) {
        throw std::runtime_error(strings ? "No notes or chords were found. Tablature alone cannot be read yet. If there are notes, is the page upright, sharp and well lit?"
                                         : "No staves were found. Is the page upright, sharp and well lit?");
    }
    return score;
}

}  // namespace quavy
