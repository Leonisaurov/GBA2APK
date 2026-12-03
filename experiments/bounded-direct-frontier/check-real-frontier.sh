#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=${GBA2APK_CHECKOUT:-$(cd "$here/../.." && pwd)}
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
work=$(mktemp -d);trap 'rm -rf "$work"' EXIT
"${p}as" "$here/real-frontier.s" -o "$work/toy.o"
"${p}ld" -Ttext=0x08000000 "$work/toy.o" -o "$work/toy.elf"
"${p}objcopy" -O binary "$work/toy.elf" "$work/toy.gba"
"${p}nm" -P --defined-only "$work/toy.elf" > "$work/symbols"
args=("$work/toy.gba" 16 --profile "$root/tools/profile-empty.json" --no-cartridge)
for mode in audit ordinary;do
    direct=(); wrap=()
    if [[ "$mode" == audit ]];then
        direct=(--audit "$work/direct.json"); wrap=(--audit "$work/wrap.json")
    fi
    node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$work/direct-$mode" "${direct[@]}"
    node "$here/run-real-frontier.js" "$root" off "$work/off-trace" "${args[@]}" --java-dir "$work/wrap-$mode" "${wrap[@]}"
    diff -r "$work/direct-$mode" "$work/wrap-$mode"
done
cmp "$work/direct.json" "$work/wrap.json"
diff -r "$work/direct-audit" "$work/direct-ordinary"
test ! -e "$work/off-trace"
for attempt in first repeat;do
    node "$here/run-real-frontier.js" "$root" on "$work/$attempt.json" "${args[@]}" \
        --java-dir "$work/fair-$attempt" --audit "$work/fair-$attempt.json"
done
diff -r "$work/fair-first" "$work/fair-repeat"
cmp "$work/first.json" "$work/repeat.json"
cmp "$work/fair-first.json" "$work/fair-repeat.json"
if node "$here/run-real-frontier.js" "$root" on "$work/no-audit-trace" "${args[@]}" \
        --java-dir "$work/refused" >"$work/refused.log" 2>&1;then
    echo "experiment accepted an invocation without audit receipts" >&2;exit 1
fi
grep -Fq 'experimental scheduler needs actual edge receipts' "$work/refused.log"
test ! -e "$work/no-audit-trace"
test ! -e "$work/refused/Program.java"
node - "$work" <<'JS'
const a=require("node:assert/strict"),fs=require("node:fs"),d=process.argv[2],x=require(d+"/first.json");
const records=fs.readFileSync(d+"/symbols","utf8").trim().split(/\n/).map(x=>x.trim().split(/\s+/));
const named=Object.fromEntries(records.map(([k,_,addr])=>[k,parseInt(addr,16)]));
const raw=fs.readFileSync(d+"/toy.gba");
const codeFrom=folder=>[...fs.readFileSync(d+"/"+folder+"/JavaBlock0.java","utf8")
    .matchAll(/^case 0x([0-9a-f]+):/mg)].map(m=>parseInt(m[1],16));
const old=codeFrom("direct-audit"),fair=codeFrom("fair-first");
const gained=fair.filter(n=>!old.includes(n)),lost=old.filter(n=>!fair.includes(n));
a.equal(old.length,16);a.equal(fair.length,16);
a.equal(x.initial,0);a.equal(x.used,16);a.equal(x.reserve,2);
a.deepEqual(new Set(gained),new Set([named.resume,named.not_a_return]));
a.deepEqual(new Set(lost),new Set([named.deep_12,named.deep_13]));
const [direct,resume]=x.receipts;
a.equal(direct.key,named.not_a_return);a.equal(direct.lane,0);a.ok(direct.emitted);
a.equal(resume.key,named.resume);a.equal(resume.lane,1);a.ok(resume.emitted);
a.equal(raw.readUInt32LE(direct.site-0x08000000)>>>24,0xea);
a.equal(raw.readUInt32LE(resume.site-0x08000000)>>>24,0xeb);
a.equal(resume.key,resume.site+4);
const hex=n=>"0x"+n.toString(16);
console.log(JSON.stringify({gained:gained.map(hex),displaced:lost.map(hex),receipts:x.receipts}));
console.log("PASS same 16 real Java blocks, exact disabled parity with/without audit, and deterministic repeat");
JS
