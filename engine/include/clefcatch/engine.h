// Clefcatch engine: turns a photo of sheet music into MusicXML.
// The method and the models come from homr (https://github.com/liebharc/homr, AGPL-3.0).
#pragma once

#include <functional>
#include <memory>
#include <opencv2/core.hpp>
#include <string>
#include <vector>

namespace clefcatch {

/** Heights of the staff lines at one place along a staff. */
struct StaffPoint {
    double x = 0;
    /** Five lines from top to bottom, or ten for a grand staff. */
    std::vector<double> y;
    /** Average distance between two neighbouring values of y. */
    double unit = 0;

    StaffPoint(double x, std::vector<double> y);
};

struct NoteHead {
    double x = 0, y = 0, width = 0, height = 0;
    /** Steps (lines and spaces), counted upwards from just below the staff. */
    int position = 0;
};

struct Staff {
    std::vector<StaffPoint> grid;
    std::vector<cv::Point2d> barLines;
    std::vector<NoteHead> notes;
    /** Two staves joined by a brace, as in piano music. */
    bool grand = false;
    /** Typical distance between two staff lines, in pixels. */
    double unit = 0;
    double minX = 0, maxX = 0, minY = 0, maxY = 0;

    explicit Staff(std::vector<StaffPoint> points);
    /** The closest known place, or null when x is not on this staff. */
    const StaffPoint* at(double x) const;
};

/** Staves that are played at the same time. */
struct System {
    std::vector<Staff> staves;
    /** The model is sure that these staves belong together. */
    bool certain = false;
};

/** What the model sees at each pixel. */
enum PixelClass : unsigned char { Nothing, StemOrRest, NoteHeadPixel, ClefOrKey, StaffLine, OtherSymbol };

struct Page {
    /** Grey image that all positions refer to: cropped, 1920 pixels wide, contrast evened out. */
    cv::Mat image;
    /** A PixelClass for every pixel of the image. */
    cv::Mat classes;
    /** Top left corner of the image within the photo, in photo pixels. */
    cv::Point cropOrigin;
    /** Photo pixels per image pixel. */
    double scaleX = 1, scaleY = 1;
    /** From top to bottom. Empty when no staff was found. */
    std::vector<System> systems;
};

/**
 * Evens out the lighting and turns faint marks white. This removes print that
 * shows through from the back of the page, which can look like extra staves.
 * Use it on photos before findStaves(). Expects and returns a BGR image.
 */
cv::Mat removeFaintMarks(const cv::Mat& photo);

/** True if the staff lines run up and down, so that the photo needs a quarter turn. */
bool isSideways(const cv::Mat& photo);

/** Called after each step with the share of the work that is done, from 0 to 1. */
using Progress = std::function<void(double)>;

class Engine {
public:
    /** Loads the models from a folder. Throws std::exception if one is missing. */
    explicit Engine(const std::string& modelFolder);
    ~Engine();

    /**
     * Expects an upright photo in OpenCV's usual colour order (BGR, 8 bits). Pass
     * it with std::move to free its memory before the models need theirs.
     */
    Page findStaves(cv::Mat photo);

    /** The staves with the note-reading model's symbols, one per line. For finding mistakes. */
    struct Trace {
        std::vector<cv::Mat> staffImages;
        std::vector<std::string> symbols;
    };

    /** Reads the pages of one piece. Returns MusicXML, or an empty text when there are no staves. */
    std::string read(const std::vector<Page>& pages, const Progress& progress = {}, Trace* trace = nullptr);

private:
    struct Models;
    std::unique_ptr<Models> models;
};

}  // namespace clefcatch
