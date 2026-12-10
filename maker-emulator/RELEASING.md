# Public Maker backups and releases

This namespace is the separate mGBA-based Maker, not the native translator. Commit
only source, tests that generate their own fixtures, notices and licenses. Never
stage ROMs, saves, keystores, build output or credentials. Public Release assets
are exactly `GBA2APK-Maker.apk` and `GBA2APK-Maker.apk.sha256`.

A release tag `maker-vX.Y.Z` should address the exact public source commit,
after source review. Both publication routes verify that the APK shows the
version encoded in that tag. Pushing the tag does not start the optional
protected signing workflow. Do not retag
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
# Resolve the exact commit before moving to the clean APK staging directory:
SOURCE_SHA="$(git rev-parse "$GITHUB_REF_NAME^{commit}")"
# From the staging directory containing only the verified APK:
sha256sum GBA2APK-Maker.apk > GBA2APK-Maker.apk.sha256
gh release create "$GITHUB_REF_NAME" -R Leonisaurov/GBA2APK --verify-tag --target "$SOURCE_SHA" \
  --draft --latest=false --title "GBA2APK Maker ${GITHUB_REF_NAME#maker-v}" \
  --notes 'Standalone mGBA-based Maker. Bring your own ROM.' \
  GBA2APK-Maker.apk GBA2APK-Maker.apk.sha256
```

Dispatch the normal publication workflow on `main` with the draft tag, its
exact source commit and the local APK's SHA-256. Always pass the exact commit as
`--target` when creating the draft, even if the tag already exists. Otherwise
GitHub can record a branch name and the publication workflow will refuse the draft.

```sh
APK_SHA256="$(sha256sum GBA2APK-Maker.apk | cut -d ' ' -f 1)"
gh workflow run maker-publish-signed.yml --repo Leonisaurov/GBA2APK --ref main \
  -f tag="$GITHUB_REF_NAME" -f target_sha="$SOURCE_SHA" -f apk_sha256="$APK_SHA256"
```

This route verifies the exact source and both draft assets before publishing
and checks that the new Maker is the public latest release for its updater. The signing key
stays off GitHub. An incomplete failed draft requires owner inspection; do not
publish or replace it blindly.

## Optional protected signing environment

Only if approved by the key owner: configure the environment `maker-release` with
required reviewers and a deployment tag filter `maker-v*`. Store the existing
keystore as single-line base64 secret `MAKER_RELEASE_KEYSTORE_B64`, its password
as secret `MAKER_RELEASE_KEY_PASS`, and public SHA-256 certificate fingerprint as
variable `MAKER_RELEASE_CERT_SHA256`. Optionally set `MAKER_RELEASE_KEY_ALIAS`
(default `maker`). Do not paste the key into chat or add it to git or an artifact.
The optional `.github/workflows/maker-release.yml` only runs by manual
dispatch on the tag. The workflow must exist on the default branch and the
selected tag must point to the reviewed source containing the manual-only
workflow. After pushing that tag, an authorized publisher can dispatch:

```sh
gh workflow run maker-release.yml --repo Leonisaurov/GBA2APK --ref "$GITHUB_REF_NAME"
```

Select the tag rather than a branch in GitHub Actions. Do not run this route
for a release already created via the normal signed-draft path; the workflow
deliberately will not overwrite it.

This configuration is deliberately absent by default and the job will refuse
to publish rather than generate a new key or change certificate. No authenticated
release tooling, developer keys or deployment environment are inferred from repo
visibility. The script pins Android SDK/NDK/CMake, APKC source/archive hash,
Go archive hash and the native archive hashes via the source build scripts.
This is a repeatable procedure, not a claim of byte-for-byte deterministic APKs
from untested CI runs.

References: [GitHub releases](https://docs.github.com/en/rest/releases/releases),
[release assets and digests](https://docs.github.com/en/rest/releases/assets),
[manual workflow dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
