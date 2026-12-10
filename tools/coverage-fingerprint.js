"use strict";
const path=require("node:path"),fs=require("node:fs"),{spawnSync}=require("node:child_process");
const {createHash}=require("node:crypto");

// Resume and independent evidence verification must bind the same files
// and tool context. Paths, entry points and permissions are hash inputs.
function fingerprint(root,matrix){
    const hash=createHash("sha256"),written=new Set();
    const chunk=value=>{const data=Buffer.from(value);hash.update(String(data.length)+":");hash.update(data);};
    function visit(file){
        const loc=path.join(root,file),stat=fs.lstatSync(loc);
        if(stat.isDirectory()){
            for(const n of fs.readdirSync(loc).sort())visit(path.join(file,n));
        }else if(stat.isFile()&&!written.has(file)){
            written.add(file);chunk(file);chunk(String(stat.mode&0o111));chunk(fs.readFileSync(loc));
        }else if(!stat.isFile())throw new Error("Fuente de prueba no regular: "+file);
    }
    for(const dir of ["tools","java","factory"])if(fs.existsSync(path.join(root,dir)))visit(dir);
    for(const test of Object.values(matrix.gates))visit(test.node??test.bash);
    for(const value of [process.version,process.platform,process.arch,process.execPath])chunk(value);
    const fixed=["PATH","JAVA_HOME","NODE_OPTIONS","JAVA_TOOL_OPTIONS","JDK_JAVA_OPTIONS","_JAVA_OPTIONS",
        "LANG","LC_ALL","CC","CFLAGS","LDFLAGS","PYTHONPATH",
        "RECOMP_BLOCKS","ARM_NONE_EABI_PREFIX","ARM_BINUTILS_PREFIX"];
    for(const name of fixed.concat(Object.keys(process.env).filter(n=>n.startsWith("GBA2APK_")).sort())){
        chunk(name);chunk(process.env[name]??"");
    }
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    for(const [tool,arg] of [[java,"-version"],["bash","--version"],["python3","--version"],[process.env.CC??"cc","--version"]]){
        const version=spawnSync(tool,[arg],{encoding:"utf8",timeout:5000});
        for(const value of [String(version.status),version.stdout??"",version.stderr??"",version.error?.code??""])chunk(value);
    }
    return hash.digest("hex");
}
module.exports={fingerprint};
