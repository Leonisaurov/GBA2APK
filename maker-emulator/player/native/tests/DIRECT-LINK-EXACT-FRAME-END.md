# Exact-pinned host diagnostic: frame and Link end in the same step

This is the regression test for a known bug in the sliced desktop Link adapter.
The runner checks the official Maker archive digest and compares relevant
source files against it. Supply a trusted host static library built from
that archive (GBA + VFS, no optional external dependencies); it does not
authenticate the caller's library. It builds Maker's actual native Link
adapter and runs an ARM cartridge authored in the script. No BIOS download,
retail ROM, Android, physical cable, or radio is needed. Set optional
`JNI_HEADERS` to an OpenJDK include directory to also exercise the production
Direct/JNI bridge in a real JVM (needs a PIC build of the same host library).

```sh
MGBA_ARCHIVE=/path/mgba.tar.gz MGBA_SOURCE=/path/unpacked \
MGBA_HOST=/path/static-host-build ./check-direct-link-exact-frame-end.sh
```

The cartridge switches from MULTI to GPIO using a guest RCNT `STRH`.
Before the fix, four increments of the native frame counter were hidden by
an END-only result. The corrected adapter returns `DIRECT_LINK_FRAME_END`,
then reports LOCAL without stepping or repeating the terminal result. The run
also requires normal Link frames and END-only steps. The pin is
`5013c5a96bc724178a7dcc2beac549a86068a828`; the production host adapter
baseline was `1412ac3` (four losses). Expected output with the fix:

```text
RESULT actual=4 missing_frame_result=0 legal_end_only=120390 normal_link_frames=14
```

The JNI check compares the delivered array to the actual copied frame and
verifies that the completed frame is returned exactly once. The Java owner test
checks one old-epoch mode exit, same-wire reentry, refusal and disconnect cases.

The optional JVM run also opens a real localhost TLS session with a temporary
certificate and a single explicit test approval. The real Java owner publishes
frame 4 from the same native step, then the peer observes MODE ready in epoch 1,
one MODE exit in epoch 1, and the idle MODE in epoch 2 on the original TLS
connection. A subsequent typed marker proves wire ordering and detects
duplicate terminal notifications. This does not exercise Android networking
or physical Link hardware.
