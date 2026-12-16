"use strict";

// Prepare a private Game.java copy for the headless witness only. No compiler
// or shipping runtime flag uses this model. Stop if a runtime anchor changes.
module.exports = function deferStraddleCredit(source) {
    const replaceOnce = (from, to) => {
        const at = source.indexOf(from);
        if (at < 0 || source.indexOf(from, at + from.length) >= 0)
            throw Error("straddle credit model anchor missing or ambiguous: " + from);
        source = source.slice(0, at) + to + source.slice(at + from.length);
    };
    replaceOnce("    void fetchTick(int address,int width){", `    private int probeCreditFirst=-1,probeCreditSecond=-1,probeCreditWidth,probeCreditWait,probeCredit;
    private void deferProbeCredit(int target,int width,int wait,int credit){
        probeCreditFirst=target;probeCreditSecond=target+width;
        probeCreditWidth=width;probeCreditWait=wait;probeCredit=credit;
    }
    private int consumeProbeCredit(int address,int width){
        if(probeCreditSecond<0)return 0;
        if(width==probeCreditWidth&&raw16(io,0x204)==probeCreditWait){
            if(address==probeCreditFirst){
                probeCreditFirst=-1;
                return 0;
            }
            if(probeCreditFirst<0&&address==probeCreditSecond){
                probeCreditSecond=-1;
                return probeCredit;
            }
        }
        // Wrong slot, width or wait: never carry the credit to another path.
        probeCreditFirst=probeCreditSecond=-1;
        return 0;
    }
    void fetchTick(int address,int width){
        fetchCycles-=consumeProbeCredit(address,width);`);
    replaceOnce("        if(probeBranchFetchBoundary&&((target&0x1ffff)==0||straddles))fetchCycles-=first-next;",
        `        if(probeBranchFetchBoundary&&(target&0x1ffff)==0)fetchCycles-=first-next;
        if(probeBranchFetchBoundary&&straddles)deferProbeCredit(target,width,wait,first-next);`);
    return source;
};
