#!/usr/bin/env bash
set -euo pipefail
# CI publishes a draft that has already been signed using the offline Maker key.
# No private release key, signing password, or user cartridge is needed.
repo="${GITHUB_REPOSITORY:?}"
tag="${MAKER_DRAFT_TAG:?}"
target="${MAKER_TARGET_SHA:?}"
expected="${MAKER_APK_SHA:?}"
[[ "$repo" == Leonisaurov/GBA2APK && "${GITHUB_REF:?}" == refs/heads/main ]]
[[ "$tag" =~ ^maker-v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
[[ "$target" =~ ^[a-f0-9]{40}$ && "$expected" =~ ^[a-f0-9]{64}$ ]]
cd "$(dirname "$0")/../.."
git merge-base --is-ancestor "$target" HEAD
if git show-ref --verify --quiet "refs/tags/$tag"; then
    test "$(git rev-parse "refs/tags/$tag^{commit}")" = "$target"
fi
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
draft() {
    gh api --paginate "repos/$repo/releases?per_page=100" |
        jq -ser --arg tag "$tag" --arg sha "$target" '
          [.[][] | select(.draft and (.prerelease|not) and .tag_name==$tag and .target_commitish==$sha)] |
          if length==1 then .[0].id else error("Expected one matching unpublished Maker draft") end'
}
assets() {
    gh api "repos/$repo/releases/$1/assets" |
        jq -cer --arg apk "sha256:$expected" '
          if length==2 and
             any(.[]; .name=="GBA2APK-Maker.apk" and .state=="uploaded" and .digest==$apk and .size>0 and .size<=50331648) and
             any(.[]; .name=="GBA2APK-Maker.apk.sha256" and .state=="uploaded" and
                 (.digest|type=="string") and (.digest|test("^sha256:[a-f0-9]{64}$")) and .size>0 and .size<=128)
          then sort_by(.name)|map({id,name,digest,size})
          else error("Unexpected APK, checksum or extra asset") end'
}
release_id="$(draft)"
before="$(assets "$release_id")"
gh release download "$tag" --repo "$repo" --dir "$scratch" \
    --pattern GBA2APK-Maker.apk --pattern GBA2APK-Maker.apk.sha256
printf '%s  GBA2APK-Maker.apk\n' "$expected" >"$scratch/expected.sha256"
cmp "$scratch/GBA2APK-Maker.apk.sha256" "$scratch/expected.sha256"
(cd "$scratch"; sha256sum --check expected.sha256)
sum="$(sha256sum "$scratch/GBA2APK-Maker.apk.sha256" | cut -d' ' -f1)"
jq -e --arg sum "sha256:$sum" 'any(.[]; .name=="GBA2APK-Maker.apk.sha256" and .digest==$sum)' <<<"$before" >/dev/null
GITHUB_REF_NAME="$tag" \
    MAKER_CERT=001af7901ae175352ee125888c7d1d2019d3940ef8dc1aa30d89b35d8d209287 \
    bash maker-emulator/scripts/verify-release.sh "$scratch/GBA2APK-Maker.apk"
if [[ "${MAKER_VALIDATE_ONLY:-0}" == 1 ]]; then
    echo 'PASS validation only; draft left unchanged'
    exit 0
fi
# Don't allow this dispatch to replace the current stable Maker with an older build.
gh api --paginate "repos/$repo/releases?per_page=100" |
    jq -sr '.[][] | select((.draft|not) and (.prerelease|not)) | .tag_name' >"$scratch/current-tags"
python3 - "$tag" "$scratch/current-tags" <<'PYVERSION'
import re, sys
from pathlib import Path
pattern = re.compile(r"maker-v([0-9]+)[.]([0-9]+)[.]([0-9]+)")
def version(tag):
    m = pattern.fullmatch(tag)
    return tuple(map(int, m.groups())) if m else None
candidate = version(sys.argv[1])
for line in Path(sys.argv[2]).read_text().splitlines():
    current = version(line)
    if current is not None and current >= candidate:
        raise SystemExit("Refusing a Maker draft that is not newer than published stable versions")
PYVERSION
# If the draft was edited or its assets replaced during verification, fail closed.
[[ "$(draft)" == "$release_id" && "$(assets "$release_id")" == "$before" ]]
gh release edit "$tag" --repo "$repo" --draft=false --latest=true
gh api "repos/$repo/releases/$release_id" |
    jq -e --arg tag "$tag" --arg sha "$target" --arg apk "sha256:$expected" '
        (.draft|not) and (.prerelease|not) and .tag_name==$tag and .target_commitish==$sha and
        any(.assets[]; .name=="GBA2APK-Maker.apk" and .digest==$apk)' >/dev/null
test "$(gh api "repos/$repo/releases/latest" --jq .tag_name)" = "$tag"
test "$(gh api "repos/$repo/commits/$tag" --jq .sha)" = "$target"
echo "PASS GitHub Actions verified and published $tag as latest"
