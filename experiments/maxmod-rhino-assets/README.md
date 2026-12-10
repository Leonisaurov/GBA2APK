# Staged Factory Maxmod asset parity

```sh
bash experiments/maxmod-rhino-assets/check.sh /trusted/babel.js /trusted/rhino.jar
```

Uses only checksum-verified Factory pins and temporary synthetic data.
Runs the same test driver in Node and the actual staged module loader in
Rhino ES6 interpreter mode. The driver supplies fixture owner/site metadata
rather than proving owner discovery for a whole ROM. It verifies two
relocated MAS resources, cached masks, note cut/skip behavior, malformed
resource rejection and exact diagnostic text/offset. It then compares the
emitted Java and diagnostic report byte-for-byte, deletes the synthetic
input, and executes the typed accessor against guarded positive/negative
contexts. No APK, Android device/emulator or production argument is involved.
