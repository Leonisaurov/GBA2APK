LOCAL_PATH := $(call my-dir)

include $(CLEAR_VARS)
LOCAL_MODULE    := gba2apk
LOCAL_SRC_FILES := ../cpp/gba2apk.c
LOCAL_CFLAGS    := -O3 -flto
include $(BUILD_SHARED_LIBRARY)
