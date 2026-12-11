# Offline Maker BPS export proof

Two private staged files: the unmodified base GBA and the user's edited GBA.
This host experiment writes a BPS1 patch atomically after reapplying the
candidate with Maker's current BPS reader and checking the reconstructed
ROM's size and SHA-256. It never modifies either input; aliases are refused.
Inputs must be 192 bytes through 32 MiB. No names, paths, signatures, device
identifiers, timestamps, or other metadata are inserted into the patch.

The writer uses bounded 64 KiB buffers, same-offset SourceRead and TargetRead,
and full source/target/patch CRC32. It is deterministic, not a global
compression or semantic editing algorithm. If ROM layouts are heavily
different, the patch may contain most or all of the edited ROM as literal
bytes. Treat a patch as potentially carrying the user's data; don't publish
one unless the rights and contents are clear. Generation is local only.

`bash experiments/bps-export/check.sh` runs the existing BPS reader tests and
an independent Python decoder on authored synthetic data. It also proves a
4 MiB sparse fixture round-trip under an 8 MiB Java heap. Local disk needs
temporary space for the patch and one reconstructed ROM (near 64 MiB in
the worst legal input case, in addition to both staged input files).

This code is not bundled in Maker. The method performs blocking file I/O and
belongs on a background worker when integrated; the UI, cancellation, and
Android file-picker behavior are not part of this proof.
