"use strict";
// Build-time only. Rhino in Android does not parse spread in literals
// or calls, or rest parameters in arrow functions. Transform the trusted
// compiler, not the ROM.
const fs=require("node:fs"),path=require("node:path");
const dir=path.resolve(process.argv[2]),babel=require(path.resolve(process.argv[3]));
for(const name of fs.readdirSync(dir).sort()){
    if(!name.endsWith(".js"))continue;
    const file=path.join(dir,name),source=fs.readFileSync(file,"utf8");
    const result=babel.transform(source,{filename:name,sourceType:"script",sourceMaps:false,
        plugins:["transform-spread","transform-object-rest-spread","transform-parameters"]});
    if(!result||typeof result.code!=="string")throw new Error("No se pudo preparar "+name);
    fs.writeFileSync(file,result.code+"\n");
}
