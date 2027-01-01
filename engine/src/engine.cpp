// The steps from photo to staves, in the order of homr's main.py.
#include "quavy/engine.h"

#include <algorithm>
#include <filesystem>
#include <opencv2/imgproc.hpp>
#include <stdexcept>

#include "blank_bars.h"
#include "chord_names.h"
#include "chord_sheet.h"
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

    // The bar lines and the rhythm of a tablature can't be read, so the chords above it would make no song. Diagrams of chords are smaller.
    bool isWide = std::count_if(fragments.begin(), fragments.end(), [&](const Shape& f) { return f.width > 0.4 * page.image.cols; }) > 3;

    fragments = splitWideFragments(fragments);
    const auto headStems = stemsOf(heads, stems);
    std::vector<double> headHeights;
    for (const auto& h : heads) headHeights.push_back(h.height);
    const double unit = heads.empty() ? unitFromClefs(fragments, clefs) : median(headHeights);
    if (unit <= 0) {
        if (!isWide) findChords(page);
        return page;
    }

    std::erase_if(lines, [&](const Shape& l) { return l.touchesAny(heads) || l.touchesAny(headStems); });
    const auto barLines = pickBarLines(lines, unit);
    auto staves = quavy::findStaves(fragments, clefs, barLines, masks.staff, masks.symbols);
    addBarLines(staves, barLines);
    Model pieces = models->load("staff_pieces"), relations = models->load("staff_relations");
    page.systems = groupStaves(relations, joinPieces(pieces, staves, masks, page.image), masks, page.image);
    isWide = isWide || std::any_of(page.systems.begin(), page.systems.end(), [&](const System& system) { return std::any_of(system.staves.begin(), system.staves.end(), [&](const Staff& s) { return s.maxX - s.minX > 0.4 * page.image.cols; }); });
    if (strings) removeTablature(page);
    if (page.systems.empty() && !isWide) findChords(page);
    return page;
}

/** Most pages without staves are covers. */
void Engine::findChords(Page& page) {
    try {
        TextReader reader([&](const char* name) { return models->load(name); });
        if (auto sheet = readChordSheet(reader, page.image)) page.sheet = std::make_shared<ChordSheet>(std::move(*sheet));
    } catch (const std::exception&) {
        page.hasFailed = true;
    }
}

Heading Engine::readHeading(const Page& page) {
    TextReader reader([&](const char* name) { return models->load(name); });
    return quavy::readHeading(reader, page);
}

/** Rows and staves are counted from the first one of the page. join() makes them count through the whole piece, and sets the page. */
struct PageReading {
    std::vector<Part> parts;
    std::vector<PrintedChord> chords;
    std::vector<Syllable> syllables;
    int rows = 0, staves = 0;
    bool isComplete = true;
    /** With places on the photo. Only if there are no staves. */
    std::shared_ptr<const ChordSheet> sheet;
};

bool Engine::isComplete(const PageReading& page) { return page.isComplete; }

std::shared_ptr<const PageReading> Engine::readPage(const Page& page, const Progress& progress, Trace* trace, bool withText) {
    auto result = std::make_shared<PageReading>();
    // Divided already here, because the names of chords and the lyrics belong to a system too.
    const std::vector<System> systems = divideIfUneven(repairSystems(page.systems));
    for (const auto& s : systems) result->staves += static_cast<int>(s.staves.size());
    if (!result->staves) {
        result->isComplete = !page.hasFailed;
        if (!page.sheet) return result;
        auto sheet = std::make_shared<ChordSheet>(*page.sheet);
        for (auto& row : sheet->rows)
            for (auto& item : row.items) item.place = {page.photoX(item.place.x), page.photoY(item.place.y)};
        result->sheet = std::move(sheet);
        return result;
    }

    // For each system, and before the other models need the memory.
    std::vector<std::vector<PrintedChord>> names;
    if (withText) {
        TextReader reader([&](const char* name) { return models->load(name); });
        // It shows nothing new, but the user may have cancelled.
        if (progress) progress(0);
        try {
            names = readChordNames(reader, page.image, systems);
        } catch (const std::exception&) {
            // The music can be read without them.
            result->isComplete = false;
        }
        if (progress) progress(0);
        try {
            for (Syllable s : readLyrics(reader, page.image, systems)) {
                s.x = page.photoX(s.x);
                s.left = page.photoX(s.left);
                s.unit *= page.scaleX;
                result->syllables.push_back(std::move(s));
            }
        } catch (const std::exception&) {
            result->isComplete = false;
        }
    }
    const cv::Mat music = withoutDiagrams(page.image, systems);
    Model encoder = models->load("reading_encoder"), decoder = models->load("reading_decoder"), numbers = models->load("numbers");
    size_t staves = 0;
    result->parts = readParts(systems, [&](const Staff& staff, const std::vector<System>& all, size_t row) {
        result->rows = static_cast<int>(row) + 1;
        const size_t n = staves++;
        // They stand above the top staff.
        if (row < names.size() && &staff == &all[row].staves.front()) {
            for (auto& chord : names[row]) {
                chord.x = page.photoX(chord.x);
                chord.left = page.photoX(chord.left);
                chord.right = page.photoX(chord.right);
                chord.unit *= page.scaleX;
                chord.system = static_cast<int>(row);
                result->chords.push_back(std::move(chord));
            }
        }
        const StaffImage image = flattenStaff(staff, all, music);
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
            s.system = static_cast<int>(row);
            s.staffNumber = static_cast<int>(n);
        }
        if (progress) progress(static_cast<double>(staves) / result->staves);
        return symbols;
    });
    return result;
}

bool Engine::hasOnlyChords(const std::vector<std::shared_ptr<const PageReading>>& pages) {
    return std::none_of(pages.begin(), pages.end(), [](const auto& p) { return p->staves > 0; }) && std::any_of(pages.begin(), pages.end(), [](const auto& p) { return !!p->sheet; });
}

std::string Engine::join(const std::vector<std::shared_ptr<const PageReading>>& pages) {
    std::vector<std::vector<Part>> parts;
    std::vector<PrintedChord> chords;
    std::vector<Syllable> syllables;
    int rows = 0, staves = 0;
    for (size_t i = 0; i < pages.size(); i++) {
        PageReading page = *pages[i];
        for (auto& part : page.parts) {
            for (auto& s : part) {
                // Bar lines and other signs without a place have no numbers either.
                if (s.system < 0) continue;
                s.page = static_cast<int>(i);
                s.system += rows;
                s.staffNumber += staves;
            }
        }
        for (auto& c : page.chords) c.system += rows;
        for (auto& s : page.syllables) s.staffNumber += staves;
        parts.push_back(std::move(page.parts));
        chords.insert(chords.end(), page.chords.begin(), page.chords.end());
        syllables.insert(syllables.end(), page.syllables.begin(), page.syllables.end());
        rows += page.rows;
        staves += page.staves;
    }
    if (!staves) {
        std::vector<std::shared_ptr<const ChordSheet>> sheets;
        for (const auto& page : pages) sheets.push_back(page->sheet);
        return toMusicXml(sheets);
    }
    checkChordNames(chords);
    checkLyrics(syllables);
    return toMusicXml(joinPages(parts), chords, syllables);
}

}  // namespace quavy
