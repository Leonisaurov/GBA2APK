# Actual Rhino/Node parity for typed text BG tilemaps

```sh
bash experiments/bg-tilemap-rhino/check.sh /trusted/babel.js /trusted/rhino.jar
```

The test verifies the Factory pins and generates original synthetic data in
a temporary directory. The same isolated driver runs the real staged
Factory loader in Rhino and the same asset module in Node. It discovers
two Thumb-owned rectangles, rejects a fake descriptor overlapping code
and a rectangle crossing the map's edge, and rejects the whole catalog
when two distinct proved ranges overlap. Outputs must match byte for byte.

After deleting the synthetic input, the JVM exercises the emitted Java:
all ten tile entries preserve index, flips, and tile-attribute bank bits;
odd/out-of-range/unproved addresses use the original accessor. Runtime
selection here is by proved address and alignment, not mutable caller
identity. The test covers module discovery/emission and typed reads, not an
entire translated game's boot, APK construction, Android, or visual output.
