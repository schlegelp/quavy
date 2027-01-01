// What the app asks of the engine, the same on Android and iPhones.
#pragma once

#include <functional>
#include <string>
#include <vector>

namespace quavy {

struct PhotoFile {
    std::string path;
    /** Quarter turns clockwise that make the photo upright. */
    int turns = 0;
};

/**
 * True if the photo needs a quarter turn. "longest" is its longer side, in pixels. Large photos are opened at a part of
 * their size, because another piece may be read at the same time, which needs most of the memory.
 */
bool isSideways(const std::string& path, int longest);

/**
 * Reads the pages of one piece and returns MusicXML. Throws std::exception with a
 * message for the user. "progress" may throw to end the reading. "reportHeading" gets
 * the text above the first staff, as JSON in UTF-8. Pages that readAhead() has read
 * are not read again, until the app is closed.
 */
std::string readPiece(const std::string& models, const std::vector<PhotoFile>& photos, bool strings,
                      const std::function<void(double)>& progress, const std::function<void(const std::string&)>& reportHeading);

/**
 * Reads one page of a piece whose other pages are still to come, and remembers the result
 * for readPiece(). Also returns this page alone as MusicXML, or an empty text if there is
 * nothing to play. The heading is only read and reported on the first page. The last progress is 1, or 0
 * if something on the page failed, so that readPiece() will read it again. Throws like readPiece().
 */
std::string readAhead(const std::string& models, const PhotoFile& photo, bool strings, bool isFirst,
                      const std::function<void(double)>& progress, const std::function<void(const std::string&)>& reportHeading);

}  // namespace quavy
