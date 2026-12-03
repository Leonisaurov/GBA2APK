'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [input,out]=process.argv.slice(2);
let s=fs.readFileSync(input,'utf8');
function replace(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,b);}
replace('    private TimedDma timedRamDma;',
    '    boolean testAffineAdmission;\n    int testAffineWrites,testAffineFinishes;\n    private TimedDma timedRamDma;');
replace('                if(w==4)ww(a,value);else wh(a,value);',
    '                if(testAffineAdmission&&(a==0x04000028||a==0x04000038))testAffineWrites++;\n'+
    '                if(w==4)ww(a,value);else wh(a,value);');
replace('                int c=timedRamControl[id];',
    '                int c=timedRamControl[id];\n'+
    '                if(testAffineAdmission&&(d==0x04000028||d==0x04000038))testAffineFinishes++;');
replace('        if(!(residentRamDmaRange(s,ss,unit,count)&&residentRamDmaRange(d,ds,unit,count))){',`        if(testAffineAdmission){
            boolean other=false;
            for(int ch=0;ch<4;ch++)if(ch!=i&&timedRamDma.queued(ch))other=true;
            int armedCount=timedVideoArmCount==null?-1:timedVideoArmCount[i];
            boolean materialized=armedCount>0&&unit==2&&dmaPhysicalRange(s,2,unit,armedCount,0x03000000,0x03008000)&&
                workRamSourceIsMaterialized(s,2,unit,armedCount);
            if(Shape.affine(i,when,c,dmaSrc[i],dmaDst[i],armedCount,armedAtTrigger,
                    cycle/LINE<H&&cycle%LINE==1006,materialized,other)){
                timedRamControl[i]=c;
                return timedRamDma.request(i,timedRamDma.now(),new TimedDma.Transfer(s,d,unit,armedCount,ss,ds,false));
            }
        }
        if(!(residentRamDmaRange(s,ss,unit,count)&&residentRamDmaRange(d,ds,unit,count))){`);
replace('if(timedVideoArmCount!=null&&when==1)for(int i=0;i<4;i++)',
    'if(timedVideoArmCount!=null&&when==1||testAffineAdmission&&when==2)for(int i=0;i<4;i++)');
fs.writeFileSync(out,s);
