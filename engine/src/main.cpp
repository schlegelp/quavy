// Command-line tool, used to compare the engine with homr.
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <opencv2/imgcodecs.hpp>

#include "quavy/engine.h"

using namespace quavy;

namespace {

void print(const Staff& staff) {
    std::printf("{\"grand\": %s, \"unit\": %.6f, \"grid\": [", staff.grand ? "true" : "false", staff.unit);
    for (size_t i = 0; i < staff.grid.size(); i++) {
        std::printf("%s[%.4f", i ? ", " : "", staff.grid[i].x);
        for (double y : staff.grid[i].y) std::printf(", %.4f", y);
        std::printf("]");
    }
    std::printf("], \"barLines\": [");
    for (size_t i = 0; i < staff.barLines.size(); i++) std::printf("%s[%.4f, %.4f]", i ? ", " : "", staff.barLines[i].x, staff.barLines[i].y);
    std::printf("]}");
}

void printStaves(const Page& page, double seconds) {
    std::printf("{\"seconds\": %.3f, \"size\": [%d, %d], \"crop\": [%d, %d], \"systems\": [", seconds, page.image.cols, page.image.rows, page.cropOrigin.x,
                page.cropOrigin.y);
    for (size_t s = 0; s < page.systems.size(); s++) {
        const auto& system = page.systems[s];
        std::printf("%s{\"certain\": %s, \"staves\": [", s ? ", " : "", system.certain ? "true" : "false");
        for (size_t i = 0; i < system.staves.size(); i++) {
            if (i) std::printf(", ");
            print(system.staves[i]);
        }
        std::printf("]}");
    }
    std::printf("]}\n");
}

void save(const std::string& path, const cv::Mat& image) {
    if (!cv::imwrite(path, image)) throw std::runtime_error("Cannot write " + path);
}

void save(const std::string& path, const std::string& text) {
    std::ofstream file(path, std::ios::binary);
    file << text;
    if (!file.flush()) throw std::runtime_error("Cannot write " + path);
}

}  // namespace

int main(int argc, char** argv) {
    std::vector<std::string> args(argv + 1, argv + argc);
    const bool clean = std::erase(args, "--clean") > 0, heading = std::erase(args, "--heading") > 0, strings = std::erase(args, "--strings") > 0,
               plain = std::erase(args, "--no-text") > 0;
    std::vector<std::string> more;
    for (auto it = args.begin(); it != args.end();) {
        if (*it != "--next" || it + 1 == args.end()) {
            ++it;
            continue;
        }
        more.push_back(*(it + 1));
        it = args.erase(it, it + 2);
    }
    if (args.size() < 2 || args.size() > 4) {
        std::cerr << "Usage: quavy-engine [--clean] [--heading] [--strings] [--no-text] [--next PHOTO]... MODEL_FOLDER PHOTO [SCORE.musicxml [TRACE_FOLDER]]\n"
                     "Reads an upright photo of sheet music. Without a score file, only finds the\n"
                     "staves and prints them. The trace folder must exist and gets the results of\n"
                     "the steps in between. --clean first removes print showing through from the back.\n"
                     "--heading prints the text above the first staff instead of the staves.\n"
                     "--strings is for guitar and ukulele, and leaves out tablature.\n"
                     "--no-text leaves out the names of chords and the lyrics, as homr does.\n"
                     "--next adds a further page of the same piece.\n";
        return 2;
    }
    try {
        Engine engine(args[0]);
        const auto start = std::chrono::steady_clock::now();
        const auto seconds = [&] { return std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count(); };
        const auto find = [&](const std::string& path) {
            cv::Mat photo = cv::imread(path, cv::IMREAD_COLOR);
            if (photo.empty()) throw std::runtime_error("Cannot read " + path);
            if (isSideways(photo)) std::cerr << path << " seems to be sideways.\n";
            if (clean) photo = removeFaintMarks(photo);
            return engine.findStaves(std::move(photo), strings);
        };
        std::vector<Page> pages{find(args[1])};
        for (const auto& path : more) pages.push_back(find(path));
        const Page& page = pages[0];
        if (heading) std::cout << toJson(engine.readHeading(page)) << "\n";
        else if (args.size() != 3) printStaves(page, seconds());
        if (args.size() == 2) return 0;

        Engine::Trace trace;
        std::vector<std::shared_ptr<const PageReading>> readings;
        for (const auto& p : pages) readings.push_back(engine.readPage(p, {}, &trace, !plain));
        const std::string score = Engine::join(readings);
        if (score.empty()) throw std::runtime_error("No staves found.");
        save(args[2], score);
        std::cerr << "Read in " << seconds() << " s\n";
        if (args.size() < 4) return 0;
        save(args[3] + "/image.png", page.image);
        save(args[3] + "/classes.png", page.classes);
        for (size_t i = 0; i < trace.staffImages.size(); i++) save(args[3] + "/staff" + std::to_string(i) + ".png", trace.staffImages[i]);
        std::string lines;
        for (const auto& s : trace.symbols) lines += s + "\n";
        save(args[3] + "/symbols.txt", lines);
    } catch (const std::exception& error) {
        std::cerr << error.what() << "\n";
        return 1;
    }
}
