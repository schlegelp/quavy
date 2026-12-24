// Command-line tool, used to compare the engine with homr.
#include <chrono>
#include <cstdio>
#include <iostream>
#include <opencv2/imgcodecs.hpp>

#include "clefcatch/engine.h"

using namespace clefcatch;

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
    std::printf("], \"notes\": [");
    for (size_t i = 0; i < staff.notes.size(); i++)
        std::printf("%s[%.4f, %.4f, %d]", i ? ", " : "", staff.notes[i].x, staff.notes[i].y, staff.notes[i].position);
    std::printf("]}");
}

}  // namespace

int main(int argc, char** argv) {
    if (argc < 3) {
        std::cerr << "Usage: clefcatch-engine MODEL_FOLDER PHOTO [IMAGE_OUT.png CLASSES_OUT.png]\n"
                     "Finds the staves and prints them as JSON.\n";
        return 2;
    }
    try {
        const cv::Mat photo = cv::imread(argv[2], cv::IMREAD_COLOR);
        if (photo.empty()) throw std::runtime_error(std::string("Cannot read ") + argv[2]);
        Engine engine(argv[1]);
        const auto start = std::chrono::steady_clock::now();
        const Page page = engine.findStaves(photo);
        const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
        if (argc > 4 && !(cv::imwrite(argv[3], page.image) && cv::imwrite(argv[4], page.classes))) throw std::runtime_error("Cannot write the images");
        std::printf("{\"seconds\": %.3f, \"size\": [%d, %d], \"crop\": [%d, %d], \"systems\": [", seconds, page.image.cols, page.image.rows,
                    page.cropOrigin.x, page.cropOrigin.y);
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
    } catch (const std::exception& error) {
        std::cerr << error.what() << "\n";
        return 1;
    }
}
