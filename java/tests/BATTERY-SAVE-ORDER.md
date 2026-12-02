# JVM prototype: normal save across Game owner recreation

`bash java/check-battery-save-order.sh` uses manual executors, with no clocks
or sleeps. In the current app, the departing owner submits its save on its
worker and the next activity can open the same path immediately on creation.
Atomic replacement alone cannot order a pending old capture before a new
read; it only keeps the file consistent.

The experiment uses one shared coordinator per app process and one queue per
app-owned normalized absolute path. The departing lifecycle must reserve a
queue entry before posting the capture to its Game thread, then complete or
fail that reservation on every outcome, including cancellation. The recreating
owner requests its read asynchronously; no same-path read can start until the
prior reservation captures, commits or fails. The next Game can only be
allocated/started from that result, via an owner-liveness check on its own
executor, rather than by blocking the UI. A different save path can make
progress while the old Game has not yet captured. Path aliases via symlinks
are excluded; use app-owned canonical path construction for integration.
The coordinator does not schedule UI or handle stale UI callbacks.

The probe proves the new read observes the committed generation; failing
the old backend before commit, failing capture and rejecting executor
submission all unblock the lane without overwriting the durable generation.
Two captures supplied in reverse order commit in reservation order. Input
copies isolate the writer from mutation after capture. Its in-memory test
backend explicitly models an atomic, failure-preserving replacement. This
is not a durability test, activity recreation test on Android, format
change, or a MainActivity integration. Completing reads uses detached byte
arrays; callbacks must not block the storage worker.

A separate experimental publication gate checks the identity of the startup
request on the serial lifecycle executor. Retiring an owner invalidates its
startup result, not the shared save write. The probe forces a successful read
already queued when the old owner retires, delayed retirement after a new
request, and a superseded read failure. No stale callback starts a game or
reports an error. The current owner still receives success, genuine absence
or failure distinctly. It assumes a serial, non-inline lifecycle executor
that remains available to drain callbacks; it does not handle a process
death or wire up the Android activity.

The independent `VerifiedBatteryCommit` JVM prototype tests the dirty
marker when a backend can return without a replacement. MainActivity
currently advances its cached bytes after Android `AtomicFile.finishWrite`
returns; the [AOSP implementation](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-cts-12.0_r3/core/java/android/util/AtomicFile.java)
logs errors rather than making every failure a caller-visible exception.
The proposal compares the selected committed bytes on the same serialization
lane before marking clean. Silent no-replacement, equal-length corruption,
and an unavailable readback all keep the state uncertain and retryable,
even if the next write reverts to the previously confirmed bytes. A
successful readback permits deduplication again. This is logical visibility,
not proof of fsync, physical durability, or rollback to prior contents
after a replacement; the backend and application are not changed.
