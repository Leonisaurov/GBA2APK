# Public Maker backups and releases

This namespace is the separate mGBA-based Maker, not the native translator. Commit
only source, tests that generate their own fixtures, notices and licenses. Never
stage ROMs, saves, keystores, build output or credentials. Public Release assets
are exactly `GBA2APK-Maker.apk` and `GBA2APK-Maker.apk.sha256`.

The root repository workflow `.github/workflows/maker-release.yml` runs on a
`maker-vX.Y.Z` tag and verifies that its APK shows the same version. The tag
should address the exact public source commit, after source review. Do not retag
a published version: increment the Android version code and version name for the
next release. Restrict who can create/update/delete `maker-v*` in a tag ruleset.

## Without putting the key in GitHub: publish an existing signed APK

An authorized publisher can use an APK already signed with the established Maker
certificate. The checks require Android Build Tools 35.0.0 and Python 3; release
operations require an authenticated GitHub CLI or equivalent authorized access.

```sh
export ANDROID_SDK_ROOT=/path/to/android-sdk
export MAKER_CERT=001af7901ae175352ee125888c7d1d2019d3940ef8dc1aa30d89b35d8d209287
export GITHUB_REF_NAME=maker-v0.1.4
bash maker-emulator/scripts/verify-release.sh /path/to/GBA2APK-Maker.apk
# After creating/pushing the annotated tag at the exact source commit:
# From a clean staging directory containing only the verified APK:
sha256sum GBA2APK-Maker.apk > GBA2APK-Maker.apk.sha256
gh release create "$GITHUB_REF_NAME" -R Leonisaurov/GBA2APK_b --verify-tag \
  --draft --latest=false --title "GBA2APK Maker ${GITHUB_REF_NAME#maker-v}" \
  --notes 'Standalone mGBA-based Maker. Bring your own ROM.' \
  GBA2APK-Maker.apk GBA2APK-Maker.apk.sha256
```

Verify both draft assets against the local files (REST SHA-256 digests or
download/compare), then publish the draft without making it the repository
default latest release. The workflow deliberately will not overwrite an
existing release. An incomplete failed draft requires owner inspection; do not
publish or replace it blindly.

## Optional protected signing environment

Only if approved by the key owner: configure the environment `maker-release` with
required reviewers and a deployment tag filter `maker-v*`. Store the existing
keystore as single-line base64 secret `MAKER_RELEASE_KEYSTORE_B64`, its password
as secret `MAKER_RELEASE_KEY_PASS`, and public SHA-256 certificate fingerprint as
variable `MAKER_RELEASE_CERT_SHA256`. Optionally set `MAKER_RELEASE_KEY_ALIAS`
(default `maker`). Do not paste the key into chat or add it to git or an artifact.
The signing build and verified tag push are distinct permissions; the GitHub
connector's read-only release endpoint cannot publish a binary. A push performed
by another workflow's `GITHUB_TOKEN` may not trigger this workflow; use an
authorized human/App push, or dispatch it on the tag after the workflow exists
on the default branch.

This configuration is deliberately absent by default and the job will refuse
to publish rather than generate a new key or change certificate. No authenticated
release tooling, developer keys or deployment environment are inferred from repo
visibility. The script pins Android SDK/NDK/CMake, APKC source/archive hash,
Go archive hash and the native archive hashes via the source build scripts.
This is a repeatable procedure, not a claim of byte-for-byte deterministic APKs
from untested CI runs.

References: [GitHub releases](https://docs.github.com/en/rest/releases/releases),
[release assets and digests](https://docs.github.com/en/rest/releases/assets),
[workflow token behavior](https://docs.github.com/en/actions/how-tos/security-for-github-actions/security-guides/automatic-token-authentication).
