"use strict";
const fs=require("node:fs"),dir=process.argv[2];
const baseline=process.argv.includes("--baseline"),p=dir+"/Program.java",j=dir+"/JavaBlock0.java";
function replaceOnce(s,regex,body){
  if((s.match(new RegExp(regex.source,"g"))??[]).length!==1)throw Error("unexpected emission: "+regex);
  return s.replace(regex,body);
}
let src=fs.readFileSync(j,"utf8");
const cases=[];
for(const key of ["0x8000145","0x800014b"]){
 const r=new RegExp("case "+key+": f[0-9]+\\(g\\); return [0-9]+;\\n");
 cases.push(src.match(r)?.[0]??""); if(!baseline)src=replaceOnce(src,r,"");
}
src=replaceOnce(src,/\nstatic void f0/, "\nstatic int runPrivate(Game g, int key) { switch(key) {\n"+cases.join("")+"default: return 0; }}\nstatic void f0");
fs.writeFileSync(j,src);
if(!baseline)src=replaceOnce(fs.readFileSync(p,"utf8"),/return JavaBlock0\.run\(g, k\);/,"return ScopedPrototype.run(g, k);");
if(!baseline)fs.writeFileSync(p,src);
