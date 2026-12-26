# Builds the engine for iPhones as one library with everything it needs.
cmake_minimum_required(VERSION 3.24)
project(quavy_module LANGUAGES C CXX)

add_subdirectory(../../../../engine engine)

add_library(quavy_reading STATIC ../cpp/reading.cpp)
target_compile_features(quavy_reading PRIVATE cxx_std_20)
target_link_libraries(quavy_reading PRIVATE quavy_engine opencv_imgcodecs opencv_imgproc opencv_core)

# Follow the links between the libraries, so that none is forgotten when OpenCV changes.
set(all quavy_reading)
set(open quavy_reading)
while(open)
  list(POP_FRONT open target)
  foreach(property LINK_LIBRARIES INTERFACE_LINK_LIBRARIES)
    get_target_property(links ${target} ${property})
    foreach(link IN LISTS links)
      string(REGEX REPLACE "^\\$<LINK_ONLY:(.+)>$" "\\1" link "${link}")
      if(TARGET ${link} AND NOT link IN_LIST all)
        list(APPEND all ${link})
        list(APPEND open ${link})
      endif()
    endforeach()
  endforeach()
endwhile()
set(files "")
foreach(target IN LISTS all)
  get_target_property(type ${target} TYPE)
  if(type STREQUAL STATIC_LIBRARY)
    list(APPEND files $<TARGET_FILE:${target}>)
  endif()
endforeach()
message(STATUS "Packed into one library: ${all}")
add_custom_command(OUTPUT libquavy.a
  COMMAND xcrun libtool -static -no_warning_for_no_symbols -arch_only arm64 -o libquavy.a ${files}
  DEPENDS ${all} VERBATIM)
add_custom_target(quavy ALL DEPENDS libquavy.a)
