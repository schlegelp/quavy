// Follows homr's music_xml/writer.py and music_xml_generator.py. The order of
// the elements is fixed by the MusicXML 4.0 standard.
#include <algorithm>
#include <map>

#include "bars.h"
#include "maths.h"
#include "score.h"

namespace quavy {
namespace xml {
namespace {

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

const char* nameOf(int kind) {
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

const char* accidentalName(int alter) {
    switch (alter) {
        case 1: return "sharp";
        case 2: return "double-sharp";
        case -1: return "flat";
        case -2: return "flat-flat";
        default: return "natural";
    }
}

void writeNotations(Writer& out, const Note& n) {
    if (!n.tieStarts && !n.tieStops && !n.slurStarts && !n.slurStops && !n.tupletStarts && !n.tupletStops && n.ornaments.empty() && n.articulations.empty() && n.direct.empty() && !n.tremolo) return;
    const auto writeEnds = [&](const char* name, bool starts, bool stops) {
        if (starts) out.empty(name, {{"type", "start"}});
        if (stops) out.empty(name, {{"type", "stop"}});
    };
    out.element("notations", {}, [&] {
        writeEnds("tied", n.tieStarts, n.tieStops);
        if (n.slurStops) out.empty("slur", {{"type", "stop"}, {"number", std::to_string(n.staff)}});
        if (n.slurStarts) out.empty("slur", {{"type", "start"}, {"number", std::to_string(n.staff)}});
        writeEnds("tuplet", n.tupletStarts, n.tupletStops);
        if (!n.ornaments.empty() || n.tremolo) {
            out.element("ornaments", {}, [&] {
                for (const auto& o : n.ornaments) out.empty(o);
                if (n.tremolo) out.value("tremolo", 3, {{"type", "single"}});
            });
        }
        if (!n.articulations.empty()) {
            out.element("articulations", {}, [&] {
                for (const auto& a : n.articulations) out.empty(a);
            });
        }
        for (const auto& d : n.direct) out.empty(d);
    });
}

void writeNote(Writer& out, const Note& n) {
    out.element("note", {}, [&] {
        if (n.isGrace) out.empty("grace");
        if (n.isChord) out.empty("chord");
        if (n.pitch) {
            out.element("pitch", {}, [&] {
                out.value("step", std::string(1, n.pitch->step));
                if (n.pitch->alter) out.value("alter", *n.pitch->alter);
                out.value("octave", n.pitch->octave);
            });
        } else out.empty("rest", n.isBarRest ? Writer::Attributes{{"measure", "yes"}} : Writer::Attributes{});
        if (n.duration) out.value("duration", *n.duration);
        if (n.tieStarts) out.empty("tie", {{"type", "start"}});
        if (n.tieStops) out.empty("tie", {{"type", "stop"}});
        out.value("voice", n.voice);
        if (n.kind) out.value("type", nameOf(n.kind));
        for (int i = 0; i < n.dots; i++) out.empty("dot");
        if (n.accidental) out.value("accidental", accidentalName(*n.accidental));
        if (n.actual != n.normal) {
            out.element("time-modification", {}, [&] {
                out.value("actual-notes", n.actual);
                out.value("normal-notes", n.normal);
            });
        }
        if (!n.stem.empty()) out.value("stem", n.stem);
        out.value("staff", n.staff);
        for (const auto& [level, beam] : n.beams) out.value("beam", beam, {{"number", std::to_string(level)}});
        writeNotations(out, n);
        for (const auto& l : n.lyrics) {
            out.element("lyric", {{"number", std::to_string(l.verse)}}, [&] {
                out.value("syllabic", l.continues ? (l.goesOn ? "middle" : "end") : l.goesOn ? "begin" : "single");
                out.value("text", l.text);
            });
        }
        // Lets the app find the note on the photo.
        if (n.onPhoto) out.text += "<!-- imgpos: " + std::to_string(n.onPhoto->x) + ", " + std::to_string(n.onPhoto->y) +
                                     (n.page ? " page: " + std::to_string(n.page + 1) : "") + " -->";
        // Right after the place, see unclearPages() in the score view.
        if (n.isUncertain) out.text += "<!-- uncertain -->";
    });
}

void writeBarline(Writer& out, const Barline& b) {
    out.element("barline", {{"location", b.left ? "left" : "right"}}, [&] {
        if (!b.style.empty()) out.value("bar-style", b.style);
        if (b.ending) out.empty("ending", {{"type", b.ending->first}, {"number", std::to_string(b.ending->second)}});
        if (!b.repeat.empty()) out.empty("repeat", {{"direction", b.repeat}});
    });
}

int timeOf(const Item& item) {
    return std::visit([](const auto& i) {
        if constexpr (std::is_same_v<std::decay_t<decltype(i)>, Note>) return i.start;
        else return i.time;
    }, item);
}

bool isAttribute(const Item& i) {
    return std::holds_alternative<Clef>(i) || std::holds_alternative<Key>(i) || std::holds_alternative<Time>(i) || std::holds_alternative<LongRest>(i) ||
           std::holds_alternative<StaffShown>(i);
}

template <typename T>
std::vector<T> only(const std::vector<const Item*>& items) {
    std::vector<T> result;
    for (const Item* i : items)
        if (const T* found = std::get_if<T>(i)) result.push_back(*found);
    return result;
}

class BarWriter {
public:
    BarWriter(Writer& to, const Part& of, bool isFirst) : out(to), part(of), needsHeader(isFirst) {}

    void write(const Bar& bar) {
        for (const auto& i : bar.items)
            if (std::holds_alternative<NewSystem>(i)) out.empty("print", {{"new-system", "yes"}});
        for (const auto& i : bar.items)
            if (const auto* b = std::get_if<Barline>(&i); b && b->left) writeBarline(out, *b);
        for (const auto& voice : voicesOf(bar)) {
            moveTo(0);
            for (size_t i = 0; i < voice.size();) {
                size_t end = i + 1;
                // Signs at the same time share one element.
                if (isAttribute(*voice[i]))
                    while (end < voice.size() && isAttribute(*voice[end]) && timeOf(*voice[end]) == timeOf(*voice[i])) end++;
                writeItems({voice.begin() + static_cast<std::ptrdiff_t>(i), voice.begin() + static_cast<std::ptrdiff_t>(end)});
                i = end;
            }
        }
        for (const auto& i : bar.items) {
            const auto* b = std::get_if<Barline>(&i);
            if (!b || b->left) continue;
            moveTo(std::max(cursor, bar.end()));
            writeBarline(out, *b);
        }
    }

private:
    Writer& out;
    const Part& part;
    bool needsHeader;
    int cursor = 0;

    void moveTo(int time) {
        if (time != cursor) out.element(time < cursor ? "backup" : "forward", {}, [&] { out.value("duration", std::abs(time - cursor)); });
        cursor = time;
    }

    /** Programs expect one voice after the other, each in the order of time. */
    static std::vector<std::vector<const Item*>> voicesOf(const Bar& bar) {
        std::map<int, std::vector<const Item*>> byVoice;
        for (const auto& i : bar.items)
            if (const auto* n = std::get_if<Note>(&i)) byVoice[n->voice].push_back(&i);
        std::vector<std::vector<const Item*>> voices;
        std::map<int, size_t> firstOnStaff;
        for (auto& [number, items] : byVoice) {
            for (const Item* i : items) firstOnStaff.try_emplace(std::get<Note>(*i).staff, voices.size());
            voices.push_back(std::move(items));
        }
        if (voices.empty()) voices.emplace_back();
        const auto voiceOn = [&](int staff) -> auto& {
            const auto found = firstOnStaff.find(staff);
            return voices[found == firstOnStaff.end() ? 0 : found->second];
        };
        for (const auto& i : bar.items) {
            if (const auto* d = std::get_if<Dynamics>(&i)) voiceOn(d->staff).push_back(&i);
            else if (const auto* o = std::get_if<OctaveShift>(&i)) voiceOn(o->staff).push_back(&i);
            else if (isAttribute(i) || std::holds_alternative<Harmony>(i)) voices[0].push_back(&i);
        }
        const auto order = [](const Item* i) { return std::pair(timeOf(*i), std::holds_alternative<Note>(*i)); };
        for (auto& v : voices) sortBy(v, order);
        return voices;
    }

    void writeItems(const std::vector<const Item*>& items) {
        const Item& first = *items[0];
        if (const auto* n = std::get_if<Note>(&first)) {
            if (!n->isChord) {
                moveTo(n->start);
                cursor = n->end();
            }
            writeNote(out, *n);
            return;
        }
        moveTo(timeOf(first));
        if (const auto* d = std::get_if<Dynamics>(&first)) {
            out.element("direction", {{"placement", "below"}}, [&] {
                out.element("direction-type", {}, [&] {
                    out.element("dynamics", {}, [&] {
                        for (const auto& [tag, word] : d->marks) word.empty() ? out.empty(tag) : out.value(tag, word);
                    });
                });
                out.value("staff", d->staff);
            });
        } else if (const auto* o = std::get_if<OctaveShift>(&first)) {
            out.element("direction", {{"placement", o->placement}}, [&] {
                out.element("direction-type", {}, [&] { out.empty("octave-shift", {{"type", o->type}, {"size", "8"}, {"number", std::to_string(o->staff)}}); });
                out.value("staff", o->staff);
            });
        } else if (const auto* h = std::get_if<Harmony>(&first)) writeHarmony(h->name);
        else writeAttributes(items);
    }

    void writeHarmony(const ChordName& name) {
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

    void writeAttributes(const std::vector<const Item*>& items) {
        out.element("attributes", {}, [&] {
            if (needsHeader) out.value("divisions", part.divisions);
            for (const auto& k : only<Key>(items)) out.element("key", {}, [&] { out.value("fifths", k.fifths); });
            for (const auto& t : only<Time>(items)) {
                out.element("time", {}, [&] {
                    out.value("beats", t.beats);
                    out.value("beat-type", t.beatType);
                });
            }
            if (needsHeader && part.twoStaves) {
                out.value("staves", 2);
                out.value("part-symbol", "brace");
            }
            auto clefs = only<Clef>(items);
            sortBy(clefs, [](const Clef& c) { return c.staff; });
            for (const auto& c : clefs) {
                out.element("clef", {{"number", std::to_string(c.staff)}}, [&] {
                    out.value("sign", std::string(1, c.sign));
                    out.value("line", std::string(1, c.line));
                    if (c.octaves) out.value("clef-octave-change", c.octaves);
                });
            }
            for (const auto& s : only<StaffShown>(items)) out.empty("staff-details", {{"number", std::to_string(s.staff)}, {"print-object", s.shown ? "yes" : "no"}});
            for (const auto& r : only<LongRest>(items)) out.element("measure-style", {}, [&] { out.value("multiple-rest", r.bars); });
        });
        needsHeader = false;
    }
};

}  // namespace

std::string write(const std::vector<Part>& parts) {
    Writer out;
    out.text = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
    out.element("score-partwise", {{"version", "4.0"}}, [&] {
        out.element("identification", {}, [&] { out.element("encoding", {}, [&] { out.value("software", "Quavy, based on homr"); }); });
        out.element("part-list", {}, [&] {
            for (size_t i = 0; i < parts.size(); i++) {
                const std::string id = "P" + std::to_string(i + 1), instrument = id + "-I1", name = parts[i].twoStaves ? "Piano" : "Voice";
                out.element("score-part", {{"id", id}}, [&] {
                    out.value("part-name", name);
                    out.element("score-instrument", {{"id", instrument}}, [&] {
                        out.value("instrument-name", name);
                        out.value("instrument-sound", parts[i].twoStaves ? "keyboard.piano" : "voice");
                    });
                    out.element("midi-instrument", {{"id", instrument}}, [&] {
                        out.value("midi-channel", static_cast<int>(i + 1));
                        out.value("midi-program", parts[i].twoStaves ? 1 : 54);
                        out.value("volume", 100);
                        out.value("pan", 0);
                    });
                });
            }
        });
        for (size_t i = 0; i < parts.size(); i++) {
            out.element("part", {{"id", "P" + std::to_string(i + 1)}}, [&] {
                for (size_t b = 0; b < parts[i].bars.size(); b++) {
                    const Bar& bar = parts[i].bars[b];
                    out.text += '\n';
                    out.element("measure", {{"number", std::to_string(bar.number)}}, [&] { BarWriter(out, parts[i], b == 0).write(bar); });
                }
            });
        }
    });
    out.text += '\n';
    return std::move(out.text);
}

}  // namespace xml

std::string toMusicXml(const std::vector<Part>& symbols, const std::vector<PrintedChord>& chords, const std::vector<Syllable>& syllables) {
    std::vector<xml::Part> parts;
    for (const auto& part : symbols) {
        parts.push_back(xml::layOut(part));
        xml::complete(parts.back());
    }
    if (parts.empty()) return "";
    xml::shortenPickupRests(parts);
    xml::placeChords(parts, chords);
    xml::placeLyrics(parts, syllables);
    return xml::write(parts);
}

}  // namespace quavy
