cmake_minimum_required(VERSION 3.22)
project(gba2apk C)

add_library(gba2apk SHARED gba2apk.c)

# Optimizacion
target_compile_options(gba2apk PRIVATE -O3 -flto)
