cmake_minimum_required(VERSION 3.24)
project(quavy_module LANGUAGES C CXX)

add_subdirectory(../../../../engine engine)

add_library(quavy SHARED src/main/cpp/jni.cpp ../cpp/reading.cpp)
target_include_directories(quavy PRIVATE ../cpp)
target_compile_features(quavy PRIVATE cxx_std_20)
target_link_libraries(quavy PRIVATE quavy_engine opencv_imgcodecs opencv_imgproc opencv_core)
# Android 15 and later can use memory pages of 16 KB.
target_link_options(quavy PRIVATE -Wl,-z,max-page-size=16384 -Wl,--exclude-libs,ALL)
