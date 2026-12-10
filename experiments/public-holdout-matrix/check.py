#!/usr/bin/env python3
"""Static manifest and compatibility check; this does not run games."""
from hashlib import sha256
from pathlib import Path
import argparse
import json
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SHA = re.compile(r"[a-f0-9]{64}\Z")
GIT = re.compile(r"[a-f0-9]{40}\Z")
RUNTIME = "detached-jvm-empty-cartridge"
STATES = {"verified-exact-scope", "pending-exact-route", "frozen-not-head"}

def require(test, reason):
    if not test:
        raise ValueError(reason)

def hash_descriptor(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

def read_json(path):
    payload = Path(path).read_bytes()
    require(len(payload) <= 32768, "metadata too large")
    return json.loads(payload)

def manifest():
    m = read_json(HERE / "matrix.json")
    require(m["schema"] == 1 and len(m["cases"]) == 3, "unknown manifest")
    cases = {c["id"]: c for c in m["cases"]}
    require(len(cases) == 3, "duplicate case")
    for c in cases.values():
        d = c["descriptor"]
        require(set(d) == {"revision", "romSha256", "profileSha256", "runtime"}, "incomplete descriptor")
        require(c["state"] in STATES and SHA.fullmatch(d["romSha256"]) and
                SHA.fullmatch(d["profileSha256"]) and d["runtime"] == RUNTIME, "bad descriptor")
        require((c["state"] == "frozen-not-head" and d["revision"] is None) or
                isinstance(d["revision"], str) and GIT.fullmatch(d["revision"]), "unresolved revision for exact case")
        require(c["recipes"], "missing recipe/reference")
        for item in c["recipes"]:
            recipe = Path(item)
            require(not recipe.is_absolute() and ".." not in recipe.parts and (ROOT / recipe).is_file(),
                    "invalid recipe/reference")
        check = c["requiredChecks"]
        require(check and len(set(check)) == len(check), "missing/duplicate required check")
    return cases

def verify(c, artifact, result):
    """Check independently obtained metadata, not strings copied from a log."""
    require(isinstance(artifact, dict) and set(artifact)=={"descriptor", "bundleSha256"} and
            isinstance(result, dict) and set(result)=={"case", "bundleSha256", "descriptorSha256", "checks"},
            "unexpected metadata schema or extra evidence fields")
    require(c["state"] != "frozen-not-head", "historical artifact cannot satisfy current revision")
    require(artifact.get("descriptor") == c["descriptor"], "revision, ROM, profile or runtime mismatch")
    h = artifact.get("bundleSha256")
    require(isinstance(h, str) and SHA.fullmatch(h), "missing independently hashed artifact bundle")
    require(result.get("case") == c["id"] and result.get("bundleSha256") == h
            and result.get("descriptorSha256") == hash_descriptor(c["descriptor"]), "result/artifact mismatch")
    check = result.get("checks")
    require(isinstance(check, dict) and set(check) == set(c["requiredChecks"]) and
            all(v is True for v in check.values()), "only partial or missing milestone evidence")
    return "compatible evidence for this scoped recipe only; manifest status unchanged"

def self_test(cases):
    a = cases["apotris-420-tested-routes"]
    material = "e" * 64
    artifact = {"descriptor": a["descriptor"], "bundleSha256": material}
    result = {"case": a["id"], "descriptorSha256": hash_descriptor(a["descriptor"]),
              "bundleSha256": material, "checks": {n: True for n in a["requiredChecks"]}}
    verify(a,artifact,result)
    def denied(c, ar, r):
        try:
            verify(c,ar,r)
        except ValueError:
            return
        raise AssertionError("mismatch should be refused")
    denied(a,{**artifact,"descriptor":{**a["descriptor"],"revision":"0"*40}},result)
    denied(a,{**artifact,"descriptor":{**a["descriptor"],"profileSha256":"0"*64}},result)
    denied(a,{**artifact,"descriptor":{**a["descriptor"],"romSha256":"0"*64}},result)
    denied(a,artifact,{**result,"bundleSha256":"f"*64})
    denied(a,artifact,{**result,"checks":{"played_f1450":True}})
    z = cases["zenf-continue-cursor-f140"]
    zen_artifact={"descriptor":z["descriptor"],"bundleSha256":material}
    verify(z,zen_artifact,{"case":z["id"],"descriptorSha256":hash_descriptor(z["descriptor"]),
                 "bundleSha256":material,"checks":{name:True for name in z["requiredChecks"]}})
    denied(z,zen_artifact,
           {"case":z["id"],"descriptorSha256":hash_descriptor(z["descriptor"]),
            "bundleSha256":material,"checks":{"setup_only":True}})
    snake = cases["snek-11-restart-and-record"]
    snake_artifact = {"descriptor":snake["descriptor"],"bundleSha256":material}
    snake_result = {"case":snake["id"],"descriptorSha256":hash_descriptor(snake["descriptor"]),
                    "bundleSha256":material,"checks":{name:True for name in snake["requiredChecks"]}}
    verify(snake,snake_artifact,snake_result)
    denied({**snake,"state":"frozen-not-head"},snake_artifact,snake_result)

if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--verify",nargs=3,metavar=("CASE","ARTIFACT_JSON","RESULT_JSON"))
    op = args.parse_args()
    cases = manifest()
    if op.verify:
        name,artifact,result=op.verify
        try:
            print(verify(cases[name], read_json(artifact), read_json(result)))
        except (KeyError, ValueError, OSError) as e:
            args.exit(2, f"refused: {e}\n")
    else:
        self_test(cases)
        for cid,c in cases.items():
            print(cid,c["state"],hash_descriptor(c["descriptor"]))
        print("PASS static matrix: exact scope, partial route and frozen evidence remain separate")
