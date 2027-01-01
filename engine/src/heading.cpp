#include "heading.h"

#include <algorithm>
#include <cmath>

#include "chord_sheet.h"
#include "strip.h"
#include "text.h"

namespace quavy {
namespace {

std::string quoted(const std::string& text) {
    std::string result = "\"";
    for (char c : text) {
        if (c == '"' || c == '\\') result += '\\';
        result += c;
    }
    return result + '"';
}

}  // namespace

Heading readHeading(TextReader& reader, const Page& page) {
    if (page.systems.empty()) return page.sheet ? page.sheet->heading : Heading{};
    const Staff& staff = page.systems.front().staves.front();
    const double unit = staff.unit;
    // Finding text needs memory for every pixel. Half the width is about 10 cm on paper, enough for any heading.
    const Strip strip = cutAbove(page.image, staff, page.image.cols / 2);
    if (strip.image.empty()) return {};

    Heading heading;
    heading.width = (staff.maxX - staff.minX) / unit;
    for (auto& found : reader.read(strip.image)) {
        const auto& c = found.corners;
        TextLine text;
        text.text = std::move(found.text);
        text.confidence = found.confidence;
        text.left = ((c[0].x + c[3].x) / 2 - staff.minX) / unit;
        text.right = ((c[1].x + c[2].x) / 2 - staff.minX) / unit;
        text.above = (strip.level - (c[0].y + c[1].y + c[2].y + c[3].y) / 4) / unit;
        text.height = (cv::norm(c[0] - c[3]) + cv::norm(c[1] - c[2])) / 2 / unit;
        text.slope = (c[1].y - c[0].y) / std::max(1.f, c[1].x - c[0].x);
        heading.lines.push_back(std::move(text));
    }
    return heading;
}

std::string toJson(const Heading& heading) {
    // Whole thousandths, such as 1500e-3: a decimal point could become a comma in some languages.
    const auto number = [](double v) { return std::to_string(std::lround(v * 1000)) + "e-3"; };
    std::string json = "{\"width\":" + number(heading.width) + ",\"lines\":[";
    for (const auto& l : heading.lines) {
        if (&l != &heading.lines.front()) json += ",";
        json += "{\"text\":" + quoted(l.text) + ",\"confidence\":" + number(l.confidence) + ",\"left\":" + number(l.left) + ",\"right\":" + number(l.right) +
                ",\"above\":" + number(l.above) + ",\"height\":" + number(l.height) + ",\"slope\":" + number(l.slope) + "}";
    }
    return json + "]" + (heading.isSheet ? ",\"isSheet\":true" : "") + "}";
}

}  // namespace quavy
