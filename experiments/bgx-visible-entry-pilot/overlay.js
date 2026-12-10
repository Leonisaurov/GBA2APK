'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [temporaryGame]=process.argv.slice(2);
let s=fs.readFileSync(temporaryGame,'utf8');
function replace(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,b);}
replace('if(w!=2||testWrites>=3)','if(w!=2)');
replace('testTimes[testWrites++]=tick;',
  'if(testWrites<3)testTimes[testWrites]=tick; testWrites++;');
replace('c==0xe040&&count==3','c==0xa040&&count==240');
replace('timedRamDma.now()+219,new TimedDma.Transfer(s,d,2,3,2,0,false)',
  'timedRamDma.now(),new TimedDma.Transfer(s,d,2,count,2,0,false)');
replace('        activeRaster=raster;',
  '        if(testAffine&&raster!=null)raster[AFFINE_SAMPLE]=raster[AFFINE_CURSOR];\n        activeRaster=raster;');
fs.writeFileSync(temporaryGame,s);
