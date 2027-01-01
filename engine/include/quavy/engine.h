// Quavy engine: turns a photo of sheet music into MusicXML.
// The method and most models come from homr (https://github.com/liebharc/homr, AGPL-3.0).
// Reading text follows RapidOCR; see src/text.cpp.
#pragma once

#include <functional>
#include <memory>
#include <opencv2/core.hpp>
#include <string>
#include <vector>

namespace quavy {

/** Heights of the staff lines at one place along a staff. */
struct StaffPoint {
    double x = 0;
    /** Five lines from top to bottom, or ten for a grand staff. */
    std::vector<double> y;
    /** Average distance between two neighbouring values of y. */
    double unit = 0;

    StaffPoint(double x, std::vector<double> y);
};

struct Staff {
    std::vector<StaffPoint> grid;
    std::vector<cv::Point2d> barLines;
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

struct ChordSheet;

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
    /** On a page without staves, the words of a song with chords above them. Null if there are none. */
    std::shared_ptr<const ChordSheet> sheet;
    /** Looking for that failed, such as with too little memory. Another try may work. */
    bool hasFailed = false;

    /** From places in the image to places on the photo. */
    double photoX(double x) const { return x * scaleX + cropOrigin.x; }
    double photoY(double y) const { return y * scaleY + cropOrigin.y; }
};

/** A line of text. Positions count in distances between two staff lines, from the left end of the top line of the first staff. */
struct TextLine {
    /** In UTF-8. */
    std::string text;
    /** How sure the model is, from 0 to 1. */
    double confidence = 0;
    double left = 0, right = 0;
    /** How far the middle of the text is above the staff. */
    double above = 0;
    double height = 0;
    /** Positive if the line falls towards the right. */
    double slope = 0;
};

/** The text above the music, such as title and composer. */
struct Heading {
    /** Length of the staff, or width of the text on a page without staves. */
    double width = 0;
    std::vector<TextLine> lines;
    /** Whether it is from a page without staves. There, titles often stand at the left. */
    bool isSheet = false;
};

/** For the app, which chooses the title and the composer. In UTF-8. */
std::string toJson(const Heading& heading);

/**
 * Evens out the lighting and turns faint marks white. This removes print that
 * shows through from the back of the page, which can look like extra staves.
 * Use it on photos before findStaves(). Expects a BGR image and
 * returns a grey one.
 */
cv::Mat removeFaintMarks(const cv::Mat& photo);

/** True if the staff lines run up and down, so that the photo needs a quarter turn. False if there is any doubt, such as on a cover. */
bool isSideways(const cv::Mat& photo);

/** What was read on one page. Pages are read on their own, in any order, and joined afterwards. */
struct PageReading;

/** Called after each step with the share of the work that is done, from 0 to 1. */
using Progress = std::function<void(double)>;

class Engine {
public:
    /** Loads the models from a folder. Throws std::exception if one is missing. */
    explicit Engine(const std::string& modelFolder);
    ~Engine();

    /**
     * Expects an upright photo with 8 bits per channel, either grey or in OpenCV's
     * usual colour order (BGR). Only colour photos are cropped to the paper. Pass
     * the photo with std::move to free its memory before the models need theirs.
     * "strings" is for guitar and ukulele: it leaves out tablature and chord
     * diagrams, and expects one staff at a time.
     */
    Page findStaves(cv::Mat photo, bool strings = false);

    /** Reads the text above the first staff, or above the first line of a song without staves. */
    Heading readHeading(const Page& page);

    /** The staves with the note-reading model's symbols, one per line. For finding mistakes. */
    struct Trace {
        std::vector<cv::Mat> staffImages;
        std::vector<std::string> symbols;
    };

    /** Reads the notes of a page, with the names of chords and the lyrics. */
    std::shared_ptr<const PageReading> readPage(const Page& page, const Progress& progress = {}, Trace* trace = nullptr, bool withText = true);

    /** False if an error kept the names of chords or the lyrics from being read, such as too little memory. Another try may work. */
    static bool isComplete(const PageReading& page);

    /** Joins the pages of one piece, in this order. Returns MusicXML, or an empty text when there is no music. Only if there are no staves at all, it has chords and words. */
    static std::string join(const std::vector<std::shared_ptr<const PageReading>>& pages);

    /** Whether join() has only chords and words to write. They are for strumming, so a piano can't play them. */
    static bool hasOnlyChords(const std::vector<std::shared_ptr<const PageReading>>& pages);

private:
    void findChords(Page& page);

    struct Models;
    std::unique_ptr<Models> models;
};

}  // namespace quavy
