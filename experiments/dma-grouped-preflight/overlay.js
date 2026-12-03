'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [game,dma,out]=process.argv.slice(2);
function one(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,b);}
let s=fs.readFileSync(game,'utf8');
s=one(s,'    void ww(int a,int v){',`    boolean testGroupedDmaPreflight;
    // Read-only: evaluate the second halfword before CNT_L can be changed.
    private void preflightGroupedDmaControl(int a,int off,int high){
        if(!testGroupedDmaPreflight||timedRamDma==null||((a>>>24)&15)!=4||
            off<0xb8||off>0xdc||(off-0xb8)%12!=0)return;
        int channel=(off-0xb8)/12;
        if(high==raw16(io,off+2)||!timedRamDma.queued(channel))return;
        if((high&0x8000)!=0||!timedRamDma.canCancelBeforeStart(channel))
            unsupported("edición DMA durante transferencia temporizada experimental");
    }
    void ww(int a,int v){`);
s=one(s,'        else {wh(a,v);wh(a+2,v>>>16);}',
    '        else {preflightGroupedDmaControl(a,off,v>>>16);wh(a,v);wh(a+2,v>>>16);}');
fs.writeFileSync(out+'/Game.java',s);
let d=fs.readFileSync(dma,'utf8');
d=one(d,'    boolean cancelBeforeStart(int id){\n        Cursor c=channels[check(id)];\n        if(c==null||c.started)return false;',
`    boolean canCancelBeforeStart(int id){
        Cursor c=channels[check(id)];
        return c!=null&&!c.started;
    }

    boolean cancelBeforeStart(int id){
        if(!canCancelBeforeStart(id))return false;`);
fs.writeFileSync(out+'/TimedDma.java',d);
