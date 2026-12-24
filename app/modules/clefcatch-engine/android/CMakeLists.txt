cmake_minimum_required(VERSION 3.24)
project(clefcatch_module LANGUAGES C CXX)

add_subdirectory(../../../../engine engine)

add_library(clefcatch SHARED src/main/cpp/jni.cpp)
target_compile_features(clefcatch PRIVATE cxx_std_20)
target_link_libraries(clefcatch PRIVATE clefcatch_engine opencv_imgcodecs opencv_imgproc opencv_core)
# Android 15 and later can use memory pages of 16 KB.
target_link_options(clefcatch PRIVATE -Wl,-z,max-page-size=16384 -Wl,--exclude-libs,ALL)
