# Maker LaunchBox WebView smoke

Use a disposable Android 28 x86_64 AVD (400×720 dp), never a user phone. The
harness creates a 512-byte synthetic ARM fixture, imports it through Android's
file picker, and selects the genuine Maker button sequence. It does not upload
ROMs, reusable keys, logs, screenshots or APK artifacts.

* `fixture`: build a lab APK with an ephemeral signer. Only the starting web
  document and image byte source are replaced in a temporary copy, no changes to
  the product. The fixture anchor points to the real Spanish cover URL but the
  Android guest is offline and the image bytes are generated test pixels. The
  production WebView, gesture handler, host checks, native confirmation, save
  code, and APK signature/credits still run. This checks opening in Maker, closing
  without Chrome, tapping, canceling, and confirming. The generated app holds
  only an icon, a stub and the synthetic fixture.
* `live-gallery`: ephemeral lab APK starts at the real, eligible public
  Esmeralda gallery. No HTML or image bytes are substituted. Taps the Spanish
  image and exercises the production network and native preview. A change to
  LaunchBox, Android WebView or cached network can fail this optional test.
  It does not test searching from the starting platform page.
* `product-open`: verifies the exact signed release hash and version, then
  checks opening and closing the WebView. This does not prove selecting art;
  it uses the unmodified APK and does not take over the third-party website.
  A read-only CI token may lack draft access; an unavailable draft asset is a
  clear failure, not a passing test or a reason to publish it.

The manual GitHub Actions job **Maker LaunchBox WebView lab (manual, no
artifacts)** supports all three routes. To run on an already booted disposable
AVD locally:

```sh
export PATH="$ANDROID_SDK_ROOT/platform-tools:$ANDROID_SDK_ROOT/build-tools/35.0.0:$PATH"
bash maker-emulator/scripts/build-launchbox-lab-apk.sh fixture /tmp/Maker-cover-lab.apk
python3 maker-emulator/scripts/smoke-maker-launchbox.py --mode fixture \
  --serial emulator-5562 --disposable-avd --apk /tmp/Maker-cover-lab.apk \
  --sha256 "$(sha256sum /tmp/Maker-cover-lab.apk | cut -d ' ' -f 1)" --verify-export
```

No test flag or fixture is compiled into the normal Maker release.
