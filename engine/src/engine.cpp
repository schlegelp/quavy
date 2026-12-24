// The steps from photo to staves, in the order of homr's main.py.
#include "clefcatch/engine.h"

#include <filesystem>
#include <opencv2/imgproc.hpp>
#include <stdexcept>

#include "maths.h"
#include "model.h"
#include "notes.h"
#include "numbers.h"
#include "parts.h"
#include "prepare.h"
#include "read.h"
#include "repair.h"
#include "score.h"
#include "segment.h"
#include "staves.h"
#include "systems.h"

namespace clefcatch {

StaffPoint::StaffPoint(double atX, std::vector<double> heights, double slope) : x(atX), y(std::move(heights)), angle(slope) {
    unit = (y.back() - y.front()) / static_cast<double>(y.size() - 1);
}

Staff::Staff(std::vector<StaffPoint> points) : grid(std::move(points)) {
    if (grid.empty()) throw std::invalid_argument("A staff needs at least one point.");
    minX = grid.front().x;
    maxX = grid.back().x;
    minY = 1e18;
    maxY = -1e18;
    std::vector<double> units;
    for (const auto& p : grid) {
        minY = std::min(minY, *std::min_element(p.y.begin(), p.y.end()));
        maxY = std::max(maxY, *std::max_element(p.y.begin(), p.y.end()));
        units.push_back(p.unit);
    }
    unit = median(units);
}

const StaffPoint* Staff::at(double x) const {
    constexpr double tolerance = 50;
    const auto closest = std::min_element(grid.begin(), grid.end(), [&](const auto& a, const auto& b) { return std::abs(a.x - x) < std::abs(b.x - x); });
    return std::abs(closest->x - x) > tolerance ? nullptr : &*closest;
}

struct Engine::Models {
    Ort::Env env = startOnnxRuntime();
    std::string folder;

    explicit Models(const std::string& path) : folder(path) {
        for (const char* name : {"segmentation", "staff_pieces", "staff_relations", "reading_encoder", "reading_decoder", "numbers"})
            if (!std::filesystem::exists(fileOf(name))) throw std::runtime_error("Missing model file: " + fileOf(name));
    }

    /** Models are loaded when needed and dropped afterwards, because phones have little memory. */
    Model load(const char* name) { return {env, fileOf(name)}; }

private:
    std::string fileOf(const char* name) const { return folder + "/" + name + ".onnx"; }
};

Engine::Engine(const std::string& modelFolder) : models(std::make_unique<Models>(modelFolder)) {}
Engine::~Engine() = default;

Page Engine::findStaves(const cv::Mat& photo) {
    if (photo.empty() || photo.type() != CV_8UC3) throw std::invalid_argument("Expected a colour photo with 8 bits per channel.");
    Page page;
    const cv::Mat cropped = cropToPaper(photo, page.cropOrigin);
    page.image = evenOutContrast(scaleToModelWidth(cropped));
    page.scaleX = static_cast<double>(cropped.cols) / page.image.cols;
    page.scaleY = static_cast<double>(cropped.rows) / page.image.rows;
    {
        Model segmentation = models->load("segmentation");
        page.classes = segment(segmentation, page.image);
    }
    const Masks masks = splitClasses(page.classes, page.image);

    const auto heads = findEllipses(masks.noteHeads, {.minWidth = 4, .minHeight = 4});
    auto fragments = findBoxes(masks.staff, {.minWidth = 5, .minHeight = 1, .maxWidth = 10000, .maxHeight = 100}, false);
    const auto clefs = findBoxes(masks.clefsKeys, {.minWidth = 20, .minHeight = 40, .maxWidth = 1000, .maxHeight = 1000}, true);
    const auto stems = findBoxes(masks.stemsRests, {}, true);
    cv::Mat upright;
    cv::dilate(masks.stemsRests, upright, cv::Mat::ones(5, 3, CV_8U));
    auto lines = findBoxes(upright, {.minWidth = 1, .minHeight = 5}, false);

    fragments = splitWideFragments(fragments);
    const auto notes = pairWithStems(heads, stems);
    std::vector<double> headHeights;
    std::vector<Shape> pairedHeads, pairedStems;
    for (const auto& n : notes) {
        headHeights.push_back(n.head.height);
        pairedHeads.push_back(n.head);
        if (n.stem) pairedStems.push_back(*n.stem);
    }
    const double unit = notes.empty() ? unitFromClefs(fragments, clefs) : median(headHeights);
    if (unit <= 0) return page;

    std::erase_if(lines, [&](const Shape& l) { return l.touchesAny(pairedHeads) || l.touchesAny(pairedStems); });
    const auto barLines = pickBarLines(lines, unit);
    auto staves = clefcatch::findStaves(fragments, clefs, barLines, masks.staff, masks.symbols);
    addBarLines(staves, barLines);
    addNotes(staves, notes, masks.noteHeads);
    Model pieces = models->load("staff_pieces"), relations = models->load("staff_relations");
    page.systems = groupStaves(relations, joinPieces(pieces, staves, masks, page.image), masks, page.image);
    return page;
}

std::string Engine::read(const std::vector<Page>& pages, const Progress& progress, Trace* trace) {
    std::vector<std::vector<System>> systems;
    size_t total = 0, done = 0;
    for (const auto& page : pages) {
        systems.push_back(repairSystems(page.systems));
        for (const auto& s : systems.back()) total += s.staves.size();
    }
    if (total == 0) return "";
    Model encoder = models->load("reading_encoder"), decoder = models->load("reading_decoder"), numbers = models->load("numbers");

    std::vector<std::vector<Part>> read;
    for (size_t i = 0; i < pages.size(); i++) {
        const Page& page = pages[i];
        read.push_back(readParts(systems[i], [&](const Staff& staff, const std::vector<System>& all) {
            const StaffImage image = flattenStaff(staff, all, page.image);
            auto symbols = readStaff(encoder, decoder, image.image);
            if (!staff.grand) std::erase_if(symbols, [](const Symbol& s) { return s.isLower(); });
            symbols = readNumbers(numbers, image, std::move(symbols));
            for (auto& s : symbols) {
                if (!s.place || s.is("chord")) continue;
                const cv::Point2d p = image.toPage(*s.place);
                s.onPhoto = {p.x * page.scaleX + page.cropOrigin.x, p.y * page.scaleY + page.cropOrigin.y};
                s.page = static_cast<int>(i);
            }
            if (trace) {
                trace->staffImages.push_back(image.image);
                for (const auto& s : symbols) trace->symbols.push_back(s.text());
                trace->symbols.emplace_back("newline");
            }
            if (progress) progress(static_cast<double>(++done) / static_cast<double>(total));
            return symbols;
        }));
    }
    return toMusicXml(joinPages(read));
}

}  // namespace clefcatch
