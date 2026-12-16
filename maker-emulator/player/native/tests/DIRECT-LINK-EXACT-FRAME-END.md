# Exact-pinned host diagnostic: frame and Link end in the same step

This reproduces a known bug; passing means the bug is present, not fixed.
The runner checks the official Maker archive digest and compares relevant
source files against it. Supply a trusted host static library built from
that archive (GBA + VFS, no optional external dependencies); it does not
authenticate the caller's library. It builds Maker's actual native Link
adapter and runs an ARM cartridge authored in the script. No BIOS download,
retail ROM, Android, physical cable, or radio is needed.

```sh
MGBA_ARCHIVE=/path/mgba.tar.gz MGBA_SOURCE=/path/unpacked \
MGBA_HOST=/path/static-host-build ./check-direct-link-exact-frame-end.sh
```

The cartridge switches from MULTI to GPIO using a guest RCNT `STRH`.
On four core steps the native frame counter advances even though the
Link slice only reports `DIRECT_LINK_END`. The run also requires normal
Link frames and END-only steps. The pin is
`5013c5a96bc724178a7dcc2beac549a86068a828`; the production host adapter
baseline was `1412ac3`. Output on that baseline:

```text
RESULT actual=4 missing_frame_result=4 legal_end_only=120390 normal_link_frames=14
```

A correction should change the diagnostic expectation. It must deliver
those four frames exactly once while preserving terminal ownership,
without stepping an extra frame or repeating the same-epoch mode exit.
