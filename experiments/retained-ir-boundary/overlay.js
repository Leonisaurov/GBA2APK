'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const [input,output]=process.argv.slice(2);
const s=fs.readFileSync(input,'utf8');
const mark='    const aliases=blocks.filter(b=>b.aliasOf!==undefined);';
assert.equal(s.split(mark).length,2);
fs.writeFileSync(output,s.replace(mark,`
    // Experimental observer only: do not change selection or emission.
    summary.retainedFixtureBoundary=blocks.map(b=>({
      key:b.key,alias:b.aliasOf!==undefined,
      instructions:b.lines.flatMap(l=>{
        const m=/^ *\\/\\* 0x([0-9a-f]+): (.*?) \\*\\/$/.exec(l);
        return m?[{pc:parseInt(m[1],16),display:m[2]}]:[];
      }),
      successors:b.succs?.map(t=>({key:keyAt(t.addr,t.thumb),source:t.auditDirect?.site,route:t.auditRoute})),
      exit:b.auditExit,
      literalReads:b.auditLiteralReads
    }));
`+mark));
