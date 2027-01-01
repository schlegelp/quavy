#pragma once

#include <opencv2/core/types.hpp>
#include <string>
#include <utility>
#include <vector>

#include "chord_names.h"

namespace quavy::xml {

/** Adds elements to a text. Closing tags follow from the nesting of the calls. */
class Writer {
public:
    std::string text;

    using Attributes = std::vector<std::pair<const char*, std::string>>;

    template <typename Content>
    void element(const std::string& name, const Attributes& attributes, Content content) {
        open(name, attributes);
        text += '>';
        content();
        text += "</" + name + ">";
    }
    void value(const std::string& name, const std::string& value, const Attributes& attributes = {}) {
        element(name, attributes, [&] { text += escaped(value); });
    }
    void value(const std::string& name, int number, const Attributes& attributes = {}) { value(name, std::to_string(number), attributes); }
    void empty(const std::string& name, const Attributes& attributes = {}) {
        open(name, attributes);
        text += "/>";
    }

private:
    /** Some signs have a meaning of their own in XML. */
    static std::string escaped(const std::string& plain) {
        std::string result;
        for (char c : plain) {
            if (c == '&') result += "&amp;";
            else if (c == '<') result += "&lt;";
            else if (c == '>') result += "&gt;";
            else if (c == '"') result += "&quot;";
            else result += c;
        }
        return result;
    }
    void open(const std::string& name, const Attributes& attributes) {
        text += "<" + name;
        for (const auto& [key, v] : attributes) text += std::string(" ") + key + "=\"" + escaped(v) + "\"";
    }
};

/** The name of a note by its part of a whole one: 4 for a quarter. */
inline const char* nameOf(int kind) {
    switch (kind) {
        case 1: return "whole";
        case 2: return "half";
        case 4: return "quarter";
        case 8: return "eighth";
        case 16: return "16th";
        case 32: return "32nd";
        case 64: return "64th";
        default: return "128th";
    }
}

/** Lets the app find a note on the photo. Pages count from 0. */
inline void writePlace(Writer& out, const cv::Point& place, int page) {
    out.text += "<!-- imgpos: " + std::to_string(place.x) + ", " + std::to_string(place.y) + (page ? " page: " + std::to_string(page + 1) : "") + " -->";
}

/** The name of a chord. */
inline void writeHarmony(Writer& out, const ChordName& name) {
    const auto writeTone = [&](const std::string& kind, const ChordName::Tone& tone) {
        out.element(kind, {}, [&] {
            out.value(kind + "-step", std::string(1, tone.first));
            if (tone.second) out.value(kind + "-alter", tone.second);
        });
    };
    out.element("harmony", {}, [&] {
        writeTone("root", name.root);
        out.value("kind", name.kind, {{"text", name.text}});
        if (name.bass) writeTone("bass", *name.bass);
    });
}

}  // namespace quavy::xml
