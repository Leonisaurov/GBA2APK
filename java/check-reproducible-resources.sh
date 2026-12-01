#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir -p "$d/fixtures" "$d/one" "$d/two con espacios" "$d/changed" "$d/incomplete"
node "$root/tools/tests/bios-visual-branches.js" "$d/fixtures"
cp "$d/fixtures/bios-direct-branch-0.gba" "$d/one/alpha.gba"
cp "$d/one/alpha.gba" "$d/two con espacios/beta.gba"
cp "$d/fixtures/bios-direct-incomplete.gba" "$d/incomplete/input.gba"
node - "$d/one/alpha.gba" "$d/changed/input.gba" <<'NODE'
const fs=require("node:fs"),assert=require("node:assert/strict");
const bytes=fs.readFileSync(process.argv[2]);
assert.equal(bytes[0x588],0x89);
bytes[0x588]=0x42; // Change only the fourth byte of the first LZ77 asset, not its size or any code.
fs.writeFileSync(process.argv[3],bytes);
NODE
emit(){
    local dir=$1 name=$2 tz=$3 locale=$4
    (
      cd "$dir"
      TZ="$tz" LANG="$locale" LC_ALL="$locale" node "$root/tools/recompiler.js" "$dir/$name" 64 \
        --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual \
        --java-dir "$dir/java" --audit "$dir/audit.json"
    ) >"$dir/emitter.log" 2>&1 || { cat "$dir/emitter.log" >&2; return 1; }
}
emit "$d/one" alpha.gba UTC C
emit "$d/two con espacios" beta.gba Pacific/Honolulu tr_TR.UTF-8
emit "$d/changed" input.gba UTC C
emit "$d/incomplete" input.gba UTC C
node - "$d" <<'NODE'
const fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path"),assert=require("node:assert/strict");
const base=process.argv[2];
const code=(run,file)=>fs.readFileSync(path.join(base,run,"java",file),"utf8");
const audit=run=>JSON.parse(fs.readFileSync(path.join(base,run,"audit.json"),"utf8"));
const sha=data=>crypto.createHash("sha256").update(data).digest("hex");
function manifest(run){
    const dir=path.join(base,run,"java");
    return Object.fromEntries(fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
        .map(entry=>{
            assert.ok(entry.isFile()&&entry.name.endsWith(".java"),"unexpected artifact "+entry.name);
            return [entry.name,sha(fs.readFileSync(path.join(dir,entry.name)))];
        }));
}
const orig=manifest("one"),changed=manifest("changed"),incomplete=manifest("incomplete");
assert.deepEqual(Object.keys(orig),["JavaBlock0.java","NativeBiosVisual.java","Program.java"]);
assert.deepEqual(orig,manifest("two con espacios"),"source module manifest differs");
assert.deepEqual(audit("one"),audit("two con espacios"),"semantic audit differs");
assert.deepEqual(Object.keys(orig),Object.keys(changed),"content change altered inventory");
// This fixture's pointer seed also lifts the same bytes into a speculative ARM block.
assert.notEqual(orig["JavaBlock0.java"],changed["JavaBlock0.java"],"expected change in seeded block");
const native=code("one","NativeBiosVisual.java");
assert.match(native,/"23456789"/);assert.match(native,/"12345678"/);
assert.equal(code("changed","NativeBiosVisual.java"),native.replace('"23456789"','"23456742"'));
const program=code("one","Program.java"),next=code("changed","Program.java");
const hash=program.match(/ROM_SHA256="([a-f0-9]{64})"/)[1],newHash=next.match(/ROM_SHA256="([a-f0-9]{64})"/)[1];
assert.equal(hash,sha(fs.readFileSync(path.join(base,"one","alpha.gba"))));
assert.equal(newHash,sha(fs.readFileSync(path.join(base,"changed","input.gba"))));
assert.notEqual(hash,newHash);assert.equal(next,program.replace(hash,newHash));
assert.deepEqual(audit("one"),audit("changed"),"audit is structural, not a payload checksum");
assert.deepEqual(Object.keys(incomplete),["JavaBlock0.java","Program.java"],"invalid asset must remove all typed alternatives");
console.log("PASS identical sorted Java SHA256 manifests and audit JSON across paths/locale/TZ");
console.log("PASS asset byte changes its typed payload, ROM identity and a seeded block; malformed branch removes its native module");
console.log(JSON.stringify(orig,null,2));
NODE
