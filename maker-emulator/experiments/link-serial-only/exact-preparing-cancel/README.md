# Exact production Wi-Fi preparation Cancel, Android API 35

The previous isolated Android A/B (run 48927026625, job 150479901146)
demonstrated the defect and equivalent guard by instrumenting the Activity
and changing the panel's staging source. This narrower acceptance harness tests
the candidate `19f49de20206f27603402192bc236417cd3bc132` itself
(`maker-link-preparing-cancel-clean`). It does not overlay or alter any
production class or install the Player. In particular the builder checks
the checked-out, compiled `DirectLanPanel` git blob before and after javac.

The probe runs actual `DirectLanPanel.begin` (reflection only to reach the
private entry and inspect its state) on a disposable empty Activity. It
uses the panel's own worker, parking a fixture latch in front of the
production network Runnable and removing each unused request before release.
The APK does not request Internet or contain a cartridge or native core.
It tests two distinct Android listener paths: calling a retained old
negative button and dispatching Cancel on the retained old Dialog. Each
must leave the newer actual dialog and attempt intact; then the real
current Cancel for that path must dismiss, mark cancelled and clear the
attempt without handing off a channel. The host drains the Android handler
between steps. The second path deliberately calls Dialog.cancel() rather
than claiming to synthesize a physical Back key.

The runner only accepts an explicit blank emulated API 35 target and
installs its isolated package using a disposable generated **test** signer.
No networking, TLS pairing, timeouts, invitation/status dialog, use of a
game, or physical Android is tested. No artifact, signing file or runtime
output is added to the repository or sent through CI artifact upload.

```sh
ANDROID_SDK35_DIR=/path/to/platforms/android-35 bash build-sdk35.sh
bash check-receipt-host.sh
# Dedicated GitHub branch: maker-link-preparing-cancel-exact-aosp
```

The raw Android proof requires exactly
`INSTRUMENTATION_RESULT: link_exact_preparing_cancel=LINK_EXACT_PREPARING_CANCEL_OK`
and `INSTRUMENTATION_CODE: -1`. Local compilation or a guarded A/B on prior
sources does not count as that proof.
