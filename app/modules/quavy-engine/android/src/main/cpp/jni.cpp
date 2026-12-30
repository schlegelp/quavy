// Lets the app's Kotlin code call the engine.
#include <jni.h>

#include <stdexcept>
#include <string>
#include <vector>

#include "reading.h"

namespace {

std::string toString(JNIEnv* env, jstring text) {
    const char* chars = env->GetStringUTFChars(text, nullptr);
    std::string result(chars);
    env->ReleaseStringUTFChars(text, chars);
    return result;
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

/** A Java exception means that the user has cancelled. */
void stopIfAsked(JNIEnv* env) {
    if (env->ExceptionCheck()) throw std::runtime_error("Stopped.");
}

auto progressOf(JNIEnv* env, jobject listener) {
    const jmethodID report = env->GetMethodID(env->GetObjectClass(listener), "onProgress", "(D)V");
    return [=](double share) {
        env->CallVoidMethod(listener, report, share);
        stopIfAsked(env);
    };
}

auto headingOf(JNIEnv* env, jobject listener) {
    const jmethodID report = env->GetMethodID(env->GetObjectClass(listener), "onHeading", "([B)V");
    return [=](const std::string& json) {
        // As bytes, because NewStringUTF can't take all of UTF-8.
        const auto size = static_cast<jsize>(json.size());
        const jbyteArray bytes = env->NewByteArray(size);
        env->SetByteArrayRegion(bytes, 0, size, reinterpret_cast<const jbyte*>(json.data()));
        env->CallVoidMethod(listener, report, bytes);
        stopIfAsked(env);
    };
}

}  // namespace

extern "C" JNIEXPORT jboolean JNICALL Java_app_quavy_engine_Native_isSideways(JNIEnv* env, jobject, jstring path, jint longest) {
    return guarded(env, [&]() -> jboolean { return quavy::isSideways(toString(env, path), longest); });
}

extern "C" JNIEXPORT jstring JNICALL Java_app_quavy_engine_Native_read(JNIEnv* env, jobject, jstring models, jobjectArray paths, jintArray turns, jboolean strings,
                                                                           jobject listener) {
    return guarded(env, [&]() -> jstring {
        const jsize count = env->GetArrayLength(paths);
        std::vector<jint> quarterTurns(static_cast<size_t>(count));
        env->GetIntArrayRegion(turns, 0, count, quarterTurns.data());
        std::vector<quavy::PhotoFile> photos;
        for (jsize i = 0; i < count; i++) {
            photos.push_back({toString(env, static_cast<jstring>(env->GetObjectArrayElement(paths, i))), quarterTurns[static_cast<size_t>(i)]});
        }
        const std::string score = quavy::readPiece(toString(env, models), photos, strings, progressOf(env, listener), headingOf(env, listener));
        return env->NewStringUTF(score.c_str());
    });
}

extern "C" JNIEXPORT jstring JNICALL Java_app_quavy_engine_Native_readAhead(JNIEnv* env, jobject, jstring models, jstring path, jint turns, jboolean strings, jboolean isFirst,
                                                                                jobject listener) {
    return guarded(env, [&]() -> jstring {
        const std::string score = quavy::readAhead(toString(env, models), {toString(env, path), turns}, strings, isFirst, progressOf(env, listener), headingOf(env, listener));
        return env->NewStringUTF(score.c_str());
    });
}
