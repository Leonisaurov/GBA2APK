# Strict APKC CI lane for Factory

The original CI explicitly runs --backend sdk and only installs the child
built by the host JVM. There was no failing APKC CI command to fix and
no evidence that the APKC-built Factory entry point was tried on ART.
The proposal runs APKC strictly on push and by default on manual dispatch,
with an explicit SDK choice on manual dispatch; it does not catch APKC
failures and substitute the SDK. It installs/launches the matching Factory
on the same named disposable emulator before the existing child rendering
and input check. No phone, publisher key or real ROM is needed. Do not
publish the locally signed test files or the ephemeral keystore.

Official source and dependencies:

* https://raw.githubusercontent.com/Leonisaurov/apkc/e7bfd01bdd76f829fe6a714dabb0749298efb629/go.mod
  specifies Go 1.24 minimum. APKC is compiled from the full author fork
  commit, against its own go.sum. The helper checks clean build metadata.
* https://raw.githubusercontent.com/Leonisaurov/apkc/e7bfd01bdd76f829fe6a714dabb0749298efb629/doctor.go
  resolves JAVA_HOME and selects Android Platform by the major of the
  highest Build Tools directory. Factory already builds an isolated SDK
  view to force Platform API 35 and Build Tools 35.0.0.
* https://github.com/actions/setup-go/releases/tag/v6.5.0
  pinned to commit 924ae3a1cded613372ab5595356fb5720e22ba16; selects fixed
  Go 1.26.11. No APKC-deps or NDK needed. Host still uses JDK 21.
* https://go.dev/dl/
  provides the Go download checksums; official Android SDK package hashes
  are published through the SDK repository index.

Existing Factory code restores ECJ, Rhino and D8 Java resources at the APK
root and signs again after APKC. APKC may partition the Factory into more
DEX files; do not use byte-identical outer Factory APKs as the contract.
The child builder stays ECJ/R8/apksig on device; the child does not run
APKC or carry the translator/ROM.

Host reproduction with local SDK, JDK and pinned Go on PATH:

    bash factory/ci/build-pinned-apkc.sh "$RUNNER_TEMP/apkc"
    GBA2APK_APKC_BIN="$RUNNER_TEMP/apkc" \
      bash experiments/apkc-factory-pilot/build-and-parity.sh "$RUNNER_TEMP/apkc-host"

The host comparison uses existing signing, real Rhino bridge, Java/DEX
build, manifest and archive checks with a synthetic fixture only. Two
Factory archives may differ in DEX topology but must contain equivalent
compiler assets and Java resources. The two children must contain exactly
the same unsigned payload entries (including DEX and manifest), without
ROM, translator, or native library.

bash experiments/apkc-factory-pilot/check-art-control.sh uses mock ADB to
validate harness control flow only, including rejecting another AVD, an
unsuccessful activity launch, the wrong foreground and a PID restart. The
proposed Factory launch on ART is not certified by these host checks; it
must still pass on the existing hosted Android emulator. The checked-in
workflow outside this private patch was not run or changed.
