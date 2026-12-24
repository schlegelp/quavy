// Runs single steps of the engine on made-up input, for tools/stress.py.
//
// Reads cases from standard input. "staves" cases go through system repair,
// assembly into parts and MusicXML; "numbers" cases through number reading.
#include <iostream>
#include <map>
#include <opencv2/imgcodecs.hpp>
#include <sstream>

#include "numbers.h"
#include "repair.h"
#include "score.h"

using namespace clefcatch;

namespace {

Symbol parseSymbol(const std::string& line) {
    std::istringstream in(line);
    Symbol s;
    double x = 0, y = 0;
    in >> s.rhythm >> s.pitch >> s.lift >> s.articulation >> s.slur >> s.position;
    if (in >> x >> y) s.place = cv::Point2d(x, y);
    return s;
}

/** A level staff. For a grand staff, gap is the distance between both halves. */
Staff parseStaff(std::istream& in) {
    int grand = 0, from = 0, to = 0, bars = 0;
    double top = 0, unit = 0, gap = 0;
    in >> grand >> from >> to >> top >> unit >> gap >> bars;
    std::vector<StaffPoint> grid;
    for (int x = from; x <= to; x += 10) {
        std::vector<double> ys;
        for (int i = 0; i < 5; i++) ys.push_back(top + i * unit);
        for (int i = 0; grand && i < 5; i++) ys.push_back(top + 4 * unit + gap + i * unit);
        grid.emplace_back(x, std::move(ys), 0);
    }
    Staff staff(std::move(grid));
    staff.grand = grand;
    for (int i = 0; i < bars; i++) {
        double x = 0;
        in >> x;
        staff.barLines.emplace_back(x, top);
    }
    return staff;
}

}  // namespace

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    Ort::Env env = startOnnxRuntime();
    Model numbers(env, std::string(argv[1]) + "/numbers.onnx");
    std::string line, kind;
    std::vector<System> systems;
    std::map<double, Part> symbols;  // by the height of the staff
    Part* current = nullptr;
    StaffImage image{{}, Staff({StaffPoint(0, {0, 1, 2, 3, 4}, 0)}), {}};
    while (std::getline(std::cin, line)) {
        std::istringstream in(line);
        std::string word;
        in >> word;
        if (word == "case") {
            in >> kind;
            systems.clear();
            symbols.clear();
        } else if (word == "system") {
            int certain = 0;
            in >> certain;
            systems.push_back({{}, certain != 0});
        } else if (word == "staff") {
            Staff staff = parseStaff(in);
            current = &symbols[staff.minY];
            if (kind == "staves") systems.back().staves.push_back(std::move(staff));
            else image.staff = std::move(staff);
        } else if (word == "image") {
            std::string path;
            in >> path;
            image.image = cv::imread(path, cv::IMREAD_GRAYSCALE);
        } else if (word != "end") current->push_back(parseSymbol(line));
        else if (kind == "numbers") {
            for (const auto& s : readNumbers(numbers, image, *current)) std::cout << s.text() << "\n";
            std::cout << "end" << std::endl;
        } else {
            const auto repaired = repairSystems(systems);
            std::cout << "layout";
            for (const auto& s : repaired) {
                std::cout << " |";
                for (const auto& staff : s.staves) std::cout << " " << staff.grand << ":" << staff.minY;
            }
            const auto parts = readParts(repaired, [&](const Staff& staff, const std::vector<System>&) {
                Part result = std::prev(symbols.upper_bound(staff.minY))->second;
                if (!staff.grand) std::erase_if(result, [](const Symbol& s) { return s.isLower(); });
                return result;
            });
            std::cout << "\n" << toMusicXml(parts) << "end" << std::endl;
        }
    }
}
