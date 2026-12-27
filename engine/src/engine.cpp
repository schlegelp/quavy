// The steps from photo to staves, in the order of homr's main.py.
#include "quavy/engine.h"

#include <algorithm>
#include <filesystem>
#include <opencv2/imgproc.hpp>
#include <stdexcept>

#include "blank_bars.h"
#include "chord_names.h"
#include "heading.h"
#include "lyrics.h"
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
#include "tablature.h"

namespace quavy {

StaffPoint::StaffPoint(double atX, std::vector<double> heights) : x(atX), y(std::move(heights)) {
    unit = (y.back() - y.front()) / static_cast<double>(y.size() - 1);
}

Staff::Staff(std::vector<StaffPoint> points) : grid(std::move(points)) {
    if (grid.empty()) throw std::invalid_argument("A staff needs at least one point.");
    minX = grid.front().x;
    maxX = grid.back().x;
    minY = 1e18;
    maxY = -1e18;
    for (const auto& p : grid) {
        minY = std::min(minY, *std::min_element(p.y.begin(), p.y.end()));
        maxY = std::max(maxY, *std::max_element(p.y.begin(), p.y.end()));
    }
    unit = median(unitsOf(grid));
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
        for (const char* name : {"segmentation", "staff_pieces", "staff_relations", "reading_encoder", "reading_decoder", "numbers", "text_finder", "text_reader"})
            if (!std::filesystem::exists(fileOf(name))) throw std::runtime_error("Missing model file: " + fileOf(name));
    }

    /** Models are loaded when needed and dropped afterwards, because phones have little memory. */
    Model load(const char* name) { return {env, fileOf(name)}; }

private:
    std::string fileOf(const char* name) const { return folder + "/" + name + ".onnx"; }
};

Engine::Engine(const std::string& modelFolder) : models(std::make_unique<Models>(modelFolder)) {}
Engine::~Engine() = default;

Page Engine::findStaves(cv::Mat photo, bool strings) {
    if (photo.empty() || (photo.type() != CV_8UC3 && photo.type() != CV_8U)) throw std::invalid_argument("Expected a grey or colour photo with 8 bits per channel.");
    Page page;
    photo = cropToPaper(photo, page.cropOrigin);
    page.image = evenOutContrast(scaleToModelWidth(photo));
    page.scaleX = static_cast<double>(photo.cols) / page.image.cols;
    page.scaleY = static_cast<double>(photo.rows) / page.image.rows;
    photo.release();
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
    const auto headStems = stemsOf(heads, stems);
    std::vector<double> headHeights;
    for (const auto& h : heads) headHeights.push_back(h.height);
    const double unit = heads.empty() ? unitFromClefs(fragments, clefs) : median(headHeights);
    if (unit <= 0) return page;

    std::erase_if(lines, [&](const Shape& l) { return l.touchesAny(heads) || l.touchesAny(headStems); });
    const auto barLines = pickBarLines(lines, unit);
    auto staves = quavy::findStaves(fragments, clefs, barLines, masks.staff, masks.symbols);
    addBarLines(staves, barLines);
    Model pieces = models->load("staff_pieces"), relations = models->load("staff_relations");
    page.systems = groupStaves(relations, joinPieces(pieces, staves, masks, page.image), masks, page.image);
    if (strings) removeTablature(page);
    return page;
}

Heading Engine::readHeading(const Page& page) {
    TextReader reader([&](const char* name) { return models->load(name); });
    return quavy::readHeading(reader, page);
}

std::string Engine::read(const std::vector<Page>& pages, const Progress& progress, Trace* trace, bool withText) {
    std::vector<std::vector<System>> systems;
    size_t total = 0, done = 0;
    /** For each page, counted through the whole piece. */
    std::vector<int> firstStaff;
    for (const auto& page : pages) {
        firstStaff.push_back(static_cast<int>(total));
        systems.push_back(repairSystems(page.systems));
        for (const auto& s : systems.back()) total += s.staves.size();
    }
    if (total == 0) return "";

    // For each page and system, and before the other models need the memory.
    std::vector<std::vector<std::vector<PrintedChord>>> names(pages.size());
    std::vector<Syllable> syllables;
    if (withText) {
        TextReader reader([&](const char* name) { return models->load(name); });
        for (size_t i = 0; i < pages.size(); i++) {
            const Page& page = pages[i];
            // It shows nothing new, but the user may have cancelled.
            if (progress) progress(0);
            try {
                names[i] = readChordNames(reader, page.image, systems[i]);
            } catch (const std::exception&) {
                // The music can be read without them.
            }
            if (progress) progress(0);
            try {
                for (Syllable s : readLyrics(reader, page.image, systems[i])) {
                    s.x = page.photoX(s.x);
                    s.left = page.photoX(s.left);
                    s.unit *= page.scaleX;
                    s.staffNumber += firstStaff[i];
                    syllables.push_back(std::move(s));
                }
            } catch (const std::exception&) {
            }
        }
    }
    std::vector<PrintedChord> chords;
    int rows = 0;

    Model encoder = models->load("reading_encoder"), decoder = models->load("reading_decoder"), numbers = models->load("numbers");

    std::vector<std::vector<Part>> read;
    for (size_t i = 0; i < pages.size(); i++) {
        const Page& page = pages[i];
        // For each staff in the order on the page, because the systems may be divided below.
        std::vector<std::vector<PrintedChord>> above;
        for (size_t s = 0; s < names[i].size(); s++) {
            above.push_back(std::move(names[i][s]));
            above.resize(above.size() + systems[i][s].staves.size() - 1);
        }
        size_t staves = 0;
        int last = rows - 1;
        read.push_back(readParts(systems[i], [&](const Staff& staff, const std::vector<System>& all, size_t row) {
            last = rows + static_cast<int>(row);
            const size_t n = staves++;
            if (n < above.size()) {
                for (auto& chord : above[n]) {
                    chord.x = page.photoX(chord.x);
                    chord.left = page.photoX(chord.left);
                    chord.right = page.photoX(chord.right);
                    chord.unit *= page.scaleX;
                    chord.system = last;
                    chords.push_back(std::move(chord));
                }
            }
            const StaffImage image = flattenStaff(staff, all, page.image);
            auto symbols = readStaff(encoder, decoder, image.image);
            if (!staff.grand) std::erase_if(symbols, [](const Symbol& s) { return s.isLower(); });
            symbols = readNumbers(numbers, image, std::move(symbols));
            // The trace shows what the models read, so it is written before blank bars are filled.
            if (trace) {
                trace->staffImages.push_back(image.image);
                for (const auto& s : symbols) trace->symbols.push_back(s.text());
                trace->symbols.emplace_back("newline");
            }
            symbols = fillBlankBars(symbols, image.staff);
            for (auto& s : symbols) {
                if (!s.place || s.is("chord")) continue;
                const cv::Point2d p = image.toPage(*s.place);
                s.onPhoto = {page.photoX(p.x), page.photoY(p.y)};
                s.page = static_cast<int>(i);
                s.system = last;
                s.staffNumber = firstStaff[i] + static_cast<int>(n);
            }
            if (progress) progress(static_cast<double>(++done) / static_cast<double>(total));
            return symbols;
        }));
        rows = last + 1;
    }
    checkChordNames(chords);
    checkLyrics(syllables);
    return toMusicXml(joinPages(read), chords, syllables);
}

}  // namespace quavy
