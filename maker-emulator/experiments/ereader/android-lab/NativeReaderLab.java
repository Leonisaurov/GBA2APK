package com.gitsnup.mgbaandroid;

/** Package-private lab only. No handle can be reused after session close. */
final class NativeReaderLab {
    static {
        System.loadLibrary("ereader_saf_lab");
    }
    private NativeReaderLab() {}
    static native long open(boolean hasReader);
    static native boolean queueAndScan(long session, byte[] raw);
    static native int completed(long session);
    static native boolean close(long session);
}
