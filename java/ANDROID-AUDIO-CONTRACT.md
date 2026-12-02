# Offline Android AudioTrack output contract

Run `java/check-android-audio-contract.sh [--strict]` (JDK and Python 3).
The script compiles the actual `MainActivity.playAudio()` and `releaseSound()`
bodies inside a test-only driver with scripted FakeGame and AudioTrack. The
source anchors deliberately fail if those methods move or change signature;
update the runner to exercise the production replacement rather than copy it.
This does not execute Activity lifecycle delivery, Android's audio service,
playback latency, hardware routing, or any sample-rate implementation.

[AudioTrack.write(short[], int, int, int)](https://developer.android.com/reference/android/media/AudioTrack#write(short[],int,int,int))
reports accepted shorts, not bytes. `WRITE_NON_BLOCKING` may accept only a
prefix or zero; if an error follows a successful partial transfer, the
`ERROR_DEAD_OBJECT` signal can arrive on the following write, and the SDK calls
for recreating that track. [getMinBufferSize](https://developer.android.com/reference/android/media/AudioTrack#getMinBufferSize(int,int,int))
can return negative error codes. An app-side rate range is not a guarantee
the device supports every value in that range.

The app retains at most one block of pending output (1024 mono shorts)
and attempts at most two non-blocking writes per tick. It retries only the
unaccepted suffix after short/zero writes. On `ERROR_DEAD_OBJECT`, it
releases the sink and retries the suffix on a new track at the same rate.
Changing rate or pausing discards that pending block; retries never send it
at a different rate. Long stalls can still exhaust the existing bounded
audio buffer in the game. This is not a guarantee of zero audio loss.

The regression requires exact accepted sample order across a short write,
repeated zero writes and a device error immediately after a short write.
It also tests empty or invalid rates, reuse, setup failure, recovery,
rate/lifecycle changes and invalid write errors. The test is strict by
default; `--strict` remains accepted. A negative minimum buffer estimate
still falls back to a size of 4096; the test models a rejected builder but
does not assume all Android audio implementations behave identically.
