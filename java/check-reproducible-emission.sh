#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir -p "$d/one/input" "$d/two/directorio con espacios" "$d/negative/input"
a="$d/one/input/original.gba"
b="$d/two/directorio con espacios/copy.gba"
n="$d/negative/input/changed.gba"
node "$root/java/tests/fixture.js" "$a"
cp -- "$a" "$b"
node - "$a" "$n" <<'NODE'
const fs=require("node:fs"),assert=require("node:assert/strict");
const bytes=fs.readFileSync(process.argv[2]);
assert.equal(bytes.readUInt32LE(0x400),0xe3a08078);
// Executed ARM MOV r8,#120 -> ADD r8,r8,#119; exercises sources AND audit mnemonic counts.
bytes.writeUInt32LE(0xe2888077,0x400);
fs.writeFileSync(process.argv[3],bytes);
NODE
emit(){
    local dir=$1 rom=$2 tz=$3 lang=$4
    (
        cd "$dir"
        TZ="$tz" LC_ALL="$lang" LANG="$lang" node "$root/tools/recompiler.js" "$rom" 100 \
            --profile "$root/tools/profile-empty.json" --no-cartridge \
            --java-dir "$dir/java" --audit "$dir/audit.json"
    ) >"$dir/emitter.log" 2>&1 || { cat "$dir/emitter.log" >&2; return 1; }
}
emit "$d/one" "$a" UTC C
emit "$d/two" "$b" Pacific/Honolulu tr_TR.UTF-8
emit "$d/negative" "$n" UTC C
node - "$d" <<'NODE'
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const base=process.argv[2];
function files(dir,prefix=""){
    return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
        const name=prefix+entry.name;
        if(entry.isDirectory())return files(path.join(dir,entry.name),name+"/");
        assert.ok(entry.isFile(),`unexpected output type: ${name}`);
        return [name];
    }).sort();
}
const modules=name=>path.join(base,name,"java");
const audit=name=>JSON.parse(fs.readFileSync(path.join(base,name,"audit.json"),"utf8"));
const list=files(modules("one"));
assert.ok(list.some(v=>v.endsWith(".java")),"no Java modules emitted");
assert.deepEqual(list,files(modules("two")),"emitted file names vary");
const get=(name,file)=>fs.readFileSync(path.join(modules(name),file));
for(const file of list)assert.ok(get("one",file).equals(get("two",file)),`${file} differs byte-for-byte`);
// Compare audit data, not JSON whitespace or source-specific console diagnostics.
const orig=audit("one"),changed=audit("negative");
assert.deepEqual(orig,audit("two"),"audit JSON fields vary");
assert.equal(orig.budgetReached,false,"fixture not fully emitted");
assert.equal(orig.findings.missingStaticEdges,0,"fixture has missing edges");
const changedCode=list.filter(file=>file.endsWith(".java")&&fs.existsSync(path.join(modules("negative"),file))&&
    !get("one",file).equals(get("negative",file)));
assert.ok(changedCode.length>0,"mutated input did not change Java modules");
const mn=x=>x.coverage.instructions.modes.arm.byMnemonic;
assert.equal(mn(changed).mov,mn(orig).mov-1);
assert.equal(mn(changed).add,mn(orig).add+1);
console.log(`PASS ${list.length} emitted files byte-identical; complete audit JSON equivalent; ARM mutation changed ${changedCode.join(", ")} and mnemonic counts`);
NODE
