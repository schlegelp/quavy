cmake_minimum_required(VERSION 3.24)
project(clefcatch_engine LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

include(FetchContent)
set(FETCHCONTENT_QUIET OFF)

# OpenCV, reduced to the parts we need and built from source, so that the same
# recipe works for desktop, Android and iOS.
set(BUILD_LIST imgcodecs,imgproc CACHE STRING "")
set(BUILD_SHARED_LIBS OFF CACHE BOOL "")
foreach(off BUILD_TESTS BUILD_PERF_TESTS BUILD_EXAMPLES BUILD_opencv_apps BUILD_JAVA BUILD_opencv_python3
        WITH_FFMPEG WITH_GSTREAMER WITH_OPENCL WITH_TIFF WITH_WEBP WITH_OPENJPEG WITH_JASPER WITH_OPENEXR
        WITH_AVIF WITH_JPEGXL WITH_GIF WITH_IMGCODEC_HDR WITH_IMGCODEC_SUNRASTER WITH_IMGCODEC_PFM
        WITH_PROTOBUF WITH_LAPACK WITH_ITT WITH_QUIRC WITH_ADE OPENCV_GENERATE_SETUPVARS)
  set(${off} OFF CACHE BOOL "")
endforeach()
set(BUILD_JPEG ON CACHE BOOL "")
set(BUILD_PNG ON CACHE BOOL "")
set(BUILD_ZLIB ON CACHE BOOL "")
FetchContent_Declare(opencv
  URL https://github.com/opencv/opencv/archive/refs/tags/5.1.0.tar.gz
  URL_HASH SHA256=638c1dae7e37e45afea21aa217dc667ad7cf57acc66cdf652c074f1e0e5ad6d2
  EXCLUDE_FROM_ALL)
FetchContent_MakeAvailable(opencv)

# ONNX Runtime runs the models. Its makers publish ready-built packages; the
# ones for Android and iOS will be added together with the app module.
if(APPLE AND CMAKE_SYSTEM_PROCESSOR STREQUAL "arm64" AND NOT IOS)
  FetchContent_Declare(onnxruntime
    URL https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-osx-arm64-1.32.0.tgz
    URL_HASH SHA256=8ddca23f532b9d4fbb279ba9b08dab6c0ac94fdc9aec2eb44a1db7049216c043)
  FetchContent_MakeAvailable(onnxruntime)
  set(ORT_INCLUDE ${onnxruntime_SOURCE_DIR}/include)
  set(ORT_LIBRARY ${onnxruntime_SOURCE_DIR}/lib/libonnxruntime.dylib)
else()
  message(FATAL_ERROR "No ONNX Runtime package is set up for this system yet.")
endif()

add_library(clefcatch_engine STATIC
  src/prepare.cpp src/segment.cpp src/shapes.cpp src/staves.cpp src/notes.cpp src/systems.cpp src/repair.cpp src/flatten.cpp
  src/vocabulary.cpp src/symbols.cpp src/triplets.cpp src/read.cpp src/numbers.cpp src/parts.cpp
  src/layout.cpp src/complete.cpp src/musicxml.cpp src/engine.cpp)
target_include_directories(clefcatch_engine PUBLIC include PRIVATE src)
target_include_directories(clefcatch_engine SYSTEM PUBLIC
  ${ORT_INCLUDE} ${OPENCV_CONFIG_FILE_INCLUDE_DIR}
  ${opencv_SOURCE_DIR}/modules/core/include ${opencv_SOURCE_DIR}/modules/imgproc/include
  ${opencv_SOURCE_DIR}/modules/imgcodecs/include ${opencv_SOURCE_DIR}/modules/geometry/include)
target_link_libraries(clefcatch_engine PUBLIC opencv_imgproc opencv_geometry opencv_core ${ORT_LIBRARY})
# No fused multiply-add: results should not depend on the processor.
target_compile_options(clefcatch_engine PRIVATE -Wall -Wextra -ffp-contract=off)

add_executable(clefcatch-engine src/main.cpp)
target_link_libraries(clefcatch-engine PRIVATE clefcatch_engine opencv_imgcodecs)

add_executable(clefcatch-replay EXCLUDE_FROM_ALL tools/replay.cpp)
target_include_directories(clefcatch-replay PRIVATE src)
target_link_libraries(clefcatch-replay PRIVATE clefcatch_engine opencv_imgcodecs)
