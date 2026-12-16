# Disposable Maker SAF fixture provider

This is a separate, debuggable test package. It is not a Maker source set,
release asset, or dependency. Keep it out of the normal release and package-only candidate
builds. The exact opt-in runtime job builds it separately using APKC and the
same one-day CI-only signer, verifies package identity, and rejects requested
permissions. The manifest exposes only the normal system DocumentsProvider
contract (`MANAGE_DOCUMENTS` and picker-issued URI grants). It has no requested
permissions, activity, network access, or external storage path.

Single-device proof expected from an opted-in, disposable Android CI run
(the host checks alone do not establish it):

1. On a new offline AOSP 35 guest, install a disposable-signed provider APK
   built from these two source files. Require absent Maker, child, and QA package
   IDs before installing. Use only the 512-byte synthetic output of
   `smoke-maker.py --fixture` as input.
2. Stage that file via `run-as app.gbamaker.qa.fixture` into its private
   `files/MakerBatteryFixture.gba` with no-clobber. Read it back via the same
   package and verify exact SHA-256 before opening Maker. Do not use Downloads,
   install-time grants, adb root, chmod, or a fake activity result.
3. In genuine DocumentsUI, navigate to the exact **Maker QA fixture** root
   and select **MakerBatteryFixture.gba**. Assert the real package, focus and
   visible labels for each phase. Export through Maker's normal
   `ACTION_CREATE_DOCUMENT`, selecting the same root. The suggested filename
   is based on the Maker game label, not necessarily on the input filename:
   set the *actual picker filename field* to **MakerBatteryFixture-GBA.apk**
   and confirm through the visible Save button. The provider rejects other
   names, parents and MIME types rather than silently adapting.
4. Read only the exact exported file from that QA package with `run-as`.
   Keep the existing host APK signature verification and child installation,
   native-frame/touch-A check, and two cold battery-save launches. Require
   unchanged input SHA-256 and separate markers for provider selection/export
   and child behavior before any Android success claim.
5. Remove the QA, Maker and deterministic child packages in teardown. Do not
   upload the fixture APK, export, disposable key or logcat contents.

A private provider avoids the previously confirmed failure to create or access
the guest Downloads directory. It does not fix or hide Android focus/graphics
failures and is not itself proof of a successful Maker import/export. The
Studio analogue has staged bytes under a synthetic provider, not completed the
actual DocumentsUI/SAF path.
