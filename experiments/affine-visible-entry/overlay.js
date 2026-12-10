'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [input,out]=process.argv.slice(2);
let text=fs.readFileSync(input,'utf8');
function replace(from,to){assert.equal(text.split(from).length,2,from);text=text.replace(from,to);}
replace('    private TimedDma timedRamDma;',`    private TimedDma timedRamDma;
    // Local diagnostic only. None of these fields or test methods ship.
    boolean testAffine, testBeatBeforeTie;
    int testEntryX, testEntryIf, testEntryControl, testServiced, testWrites, testCompletions;
    long testCompleteAt;
    final long[] testTimes=new long[3];
    void enableTestAffine(boolean beforeTie){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
        enableExperimentalTimedRamDma();
        testAffine=true;testBeatBeforeTie=beforeTie;
    }`);
replace('                if(w==4)ww(a,value);else wh(a,value);',`                if(testAffine&&id==0&&a==0x04000028){
                    if(w!=2||testWrites>=3)throw new AssertionError("unexpected beat");
                    testTimes[testWrites++]=tick;
                    if((raw16(io,0x202)&0x100)!=0)throw new AssertionError("early IRQ");
                }
                if(w==4)ww(a,value);else wh(a,value);`);
replace('                int c=timedRamControl[id];','                int c=timedRamControl[id];\n                if(testAffine&&id==0){testCompletions++;testCompleteAt=tick;}');
replace('        irqResume=R[15]|N;', '        if(testAffine)testServiced++;\n        irqResume=R[15]|N;');
replace('        if(!(residentRamDmaRange(s,ss,unit,count)&&residentRamDmaRange(d,ds,unit,count))){',`        if(testAffine&&i==0&&when==2&&c==0xe040&&count==3&&d==0x04000028&&ss==2&&ds==0&&unit==2&&
                dmaPhysicalRange(s,ss,unit,count,0x03000000,0x03008000)&&workRamSourceIsMaterialized(s,ss,unit,count)){
            for(int ch=1;ch<4;ch++)if((raw16(io,0xba+12*ch)&0x8000)!=0||timedRamDma.queued(ch))
                throw new AssertionError("untested arbitration");
            timedRamControl[0]=c;
            // Test stimulus delay only: place three real beats around visible entry.
            return timedRamDma.request(0,timedRamDma.now()+219,new TimedDma.Transfer(s,d,2,3,2,0,false));
        }
        if(!(residentRamDmaRange(s,ss,unit,count)&&residentRamDmaRange(d,ds,unit,count))){`);
replace('                timedRamDma.before(start+slice,timedRamBus);',`                boolean entryTieBefore=testAffine&&testBeatBeforeTie&&(cycle+slice)%LINE==0;
                if(entryTieBefore)timedRamDma.through(start+slice,timedRamBus);
                else timedRamDma.before(start+slice,timedRamBus);`);
replace('                        raster[p]=raster[at];','                        if(!testAffine||bg!=0)raster[p]=raster[at];');
replace('                int next=(lineNo+1)%228;',`                int next=(lineNo+1)%228;
                if(testAffine&&next<H&&next!=0&&raster!=null&&serial==initialFrame){
                    int entry=raster[AFFINE_CURSOR];
                    raster[next*RASTER_FIELDS+AFFINE_SAMPLE]=entry;
                    if(next==1){
                        testEntryX=entry;testEntryIf=raw16(io,0x202);testEntryControl=raw16(io,0xba);
                    }
                }`);
fs.writeFileSync(out,text);
