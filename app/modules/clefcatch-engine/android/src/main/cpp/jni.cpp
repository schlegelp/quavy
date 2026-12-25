// Lets the app's Kotlin code call the engine.
#include <jni.h>

#include <opencv2/imgcodecs.hpp>
#include <stdexcept>
#include <string>

#include "clefcatch/engine.h"

namespace {

std::string toString(JNIEnv* env, jstring text) {
    const char* chars = env->GetStringUTFChars(text, nullptr);
    std::string result(chars);
    env->ReleaseStringUTFChars(text, chars);
    return result;
}

cv::Mat load(const std::string& path, int mode = cv::IMREAD_COLOR) {
    cv::Mat photo = cv::imread(path, mode);
    if (photo.empty()) throw std::runtime_error("This photo cannot be opened.");
    return photo;
}

/** Errors become Java exceptions, because C++ ones must not leave this library. */
template <typename Work>
auto guarded(JNIEnv* env, Work work) -> decltype(work()) {
    try {
        return work();
    } catch (const std::exception& error) {
        if (!env->ExceptionCheck()) env->ThrowNew(env->FindClass("java/lang/RuntimeException"), error.what());
        return {};
    }
}

}  // namespace

extern "C" JNIEXPORT jboolean JNICALL Java_app_clefcatch_engine_Native_isSideways(JNIEnv* env, jobject, jstring path, jint shrink) {
    const int mode = shrink == 8 ? cv::IMREAD_REDUCED_COLOR_8 : shrink == 4 ? cv::IMREAD_REDUCED_COLOR_4 : shrink == 2 ? cv::IMREAD_REDUCED_COLOR_2 : cv::IMREAD_COLOR;
    return guarded(env, [&]() -> jboolean { return clefcatch::isSideways(load(toString(env, path), mode)); });
}

extern "C" JNIEXPORT jstring JNICALL Java_app_clefcatch_engine_Native_read(JNIEnv* env, jobject, jstring models, jobjectArray paths, jintArray turns, jboolean strings,
                                                                           jobject listener) {
    return guarded(env, [&]() -> jstring {
        const jmethodID report = env->GetMethodID(env->GetObjectClass(listener), "onProgress", "(D)V");
        const jmethodID reportHeading = env->GetMethodID(env->GetObjectClass(listener), "onHeading", "([B)V");
        const auto progress = [&](double share) {
            env->CallVoidMethod(listener, report, share);
            if (env->ExceptionCheck()) throw std::runtime_error("Stopped.");
        };
        const jsize count = env->GetArrayLength(paths);
        std::vector<jint> quarterTurns(static_cast<size_t>(count));
        env->GetIntArrayRegion(turns, 0, count, quarterTurns.data());

        clefcatch::Engine engine(toString(env, models));
        std::vector<clefcatch::Page> pages;
        // Finding the staves takes about a quarter of the time, reading them the rest.
        constexpr double finding = 0.25;
        progress(0);
        for (jsize i = 0; i < count; i++) {
            cv::Mat photo = load(toString(env, static_cast<jstring>(env->GetObjectArrayElement(paths, i))));
            const int turn = quarterTurns[static_cast<size_t>(i)] % 4;
            if (turn) cv::rotate(photo, photo, turn == 1 ? cv::ROTATE_90_CLOCKWISE : turn == 2 ? cv::ROTATE_180 : cv::ROTATE_90_COUNTERCLOCKWISE);
            photo = clefcatch::removeFaintMarks(photo);
            pages.push_back(engine.findStaves(std::move(photo), strings));
            if (i == 0) {
                clefcatch::Heading heading;
                try {
                    heading = engine.readHeading(pages[0]);
                } catch (const std::exception&) {
                    // The music can be read without it.
                }
                // As bytes, because NewStringUTF can't take all of UTF-8.
                const std::string json = clefcatch::toJson(heading);
                const auto size = static_cast<jsize>(json.size());
                const jbyteArray bytes = env->NewByteArray(size);
                env->SetByteArrayRegion(bytes, 0, size, reinterpret_cast<const jbyte*>(json.data()));
                env->CallVoidMethod(listener, reportHeading, bytes);
                if (env->ExceptionCheck()) throw std::runtime_error("Stopped.");
            }
            progress(finding * (i + 1) / count);
        }
        const std::string score = engine.read(pages, [&](double share) { progress(finding + (1 - finding) * share); });
        if (score.empty()) {
            throw std::runtime_error(strings ? "No notes were found. Tablature alone cannot be read yet. If there are notes, is the page upright, sharp and well lit?"
                                             : "No staves were found. Is the page upright, sharp and well lit?");
        }
        return env->NewStringUTF(score.c_str());
    });
}
