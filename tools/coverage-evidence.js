"use strict";

// Read the stock host suite's final report, interrupted journal, or availability
// inventory without interpreting a green fixture as a proof of a whole family.
const fs=require("node:fs"),path=require("node:path");
const matrix=require("./coverage-matrix.json");
const ROOT=path.resolve(__dirname,"..");
const ordered=Object.keys(matrix.gates);
const isaAxes=new Set(["instruction-encoding","instruction-execution"]);
const isaGateIds=[...new Set(matrix.axes.filter(a=>isaAxes.has(a.id)).flatMap(a=>a.gates))];
const own=(obj,key)=>Object.hasOwn(obj,key);
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const states=["missing-source","not-run","pending","running","pass","fail"];

function reportKind(report){
    if(!object(report)||report.version!==matrix.version||!object(report.gates))
        throw Error("Report does not match the matrix version or gate format");
    const isa=!own(report,"mode")&&object(report.scope)&&Array.isArray(report.scope.excludedAxes);
    const expected=isa?isaGateIds:ordered;
    const known=new Set(expected);
    if(Object.keys(report.gates).length!==expected.length||Object.keys(report.gates).some(x=>!known.has(x)))
        throw Error("Report inventory does not match the current matrix");
    if(isa)return "isa";
    if(!own(report,"mode"))return "availability";
    if(!["--quick","--full"].includes(report.mode))throw Error("Unknown host suite mode");
    if(report.complete===false)return "journal";
    if(report.certifiesAllRoms!==false||report.includesGameRuns!==false||report.includesApkTests!==false)
        throw Error("Not a final host coverage report");
    return "final";
}

function summarize(report,root=ROOT,verify=false){
    const kind=report?reportKind(report):"current-inventory";
    let fingerprintVerified=false;
    if(verify){
        if(!["journal","final"].includes(kind)||typeof report.sourceFingerprint!=="string"||!/^[0-9a-f]{64}$/.test(report.sourceFingerprint))
            throw Error("Report does not contain a source fingerprint");
        const current=require("./coverage-fingerprint").fingerprint(root,matrix);
        if(current!==report.sourceFingerprint)throw Error("Current source/tool fingerprint differs from the report");
        fingerprintVerified=true;
    }
    const results={};
    for(const id of ordered){
        const gate=matrix.gates[id],file=gate.node??gate.bash;
        const stat=fs.statSync(path.join(root,file),{throwIfNoEntry:false});
        const sourceAvailable=!!stat?.isFile();
        let reportedStatus=null;
        if(report&&own(report.gates,id)){
            const row=report.gates[id];
            if(!object(row))throw Error("Invalid gate: "+id);
            reportedStatus=row.status;
            if(kind==="availability"){
                if(row.file!==file||!["missing-source","available-not-run"].includes(reportedStatus))
                    throw Error("Invalid availability gate: "+id);
            }else{
                if(kind==="isa"&&row.file!==file)throw Error("Invalid ISA gate file: "+id);
                const allowed=kind==="isa"?["not-run","pass","fail"]:report.mode==="--quick"&&!gate.quick?["not-run"]:
                    kind==="journal"?["pending","running","pass","fail"]:["pass","fail"];
                if(!allowed.includes(reportedStatus))throw Error("Invalid gate status: "+id);
                if(["pass","fail"].includes(reportedStatus)&&
                    (!Number.isSafeInteger(row.ms)||row.ms<0||!Array.isArray(row.evidence)||
                        !row.evidence.every(x=>typeof x==="string")))
                    throw Error("Invalid timing or evidence: "+id);
            }
        }
        // A pass with missing current source stays visible as historical input,
        // but is not counted as a current available passing fixture.
        const status=!sourceAvailable?"missing-source":
            !reportedStatus||kind==="availability"?"not-run":reportedStatus;
        results[id]={file,status,reportedStatus};
    }
    const counts=ids=>Object.fromEntries(states.map(s=>[s,ids.filter(id=>results[id].status===s).length]));
    const axes=matrix.axes.map(axis=>({
        id:axis.id,domain:axis.domain,gateCount:axis.gates.length,...counts(axis.gates),
        open:axis.open,certified:false
    }));
    return {
        meaning:"Fixture execution observed in this report only; no architecture, title, or APK certification",
        reportKind:kind,sourceFingerprint:report?.sourceFingerprint??null,
        fingerprintVerifiedAgainstCurrentTree:fingerprintVerified,
        uniqueGateCount:ordered.length,...counts(ordered),axes,gates:results
    };
}
if(require.main===module){
    try{
        const args=process.argv.slice(2),verify=args.includes("--verify-current");
        const argv=args.filter(x=>x!=="--verify-current");
        if(argv.length>1||args.length!==argv.length+Number(verify)||verify&&argv.length!==1)
            throw Error("Usage: node tools/coverage-evidence.js [suite-report.json|suite-report.json.progress.json] [--verify-current]");
        const input=argv.length?JSON.parse(fs.readFileSync(argv[0],"utf8")):null;
        if(argv.length&&!object(input))throw Error("Expected a host report object");
        process.stdout.write(JSON.stringify(summarize(input,ROOT,verify),null,2)+"\n");
    }catch(e){
        console.error(e.message);
        process.exitCode=2;
    }
}
module.exports={summarize};
