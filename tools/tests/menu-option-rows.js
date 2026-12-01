"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {prepare}=require("../menu-option-rows");
const {decode,emit}=require("../menu-text-lowering");
const B=0x08000000;
function fixture(shift){
    const rom=Buffer.alloc(0x3600+shift,0xee),f=0x800+shift,p=f+106,
        alt=p-36,c=p+1074,publish=c-164,recv=publish-260,base=0x2600+shift,
        init=f-496,append=f-432,normal=append+28,mode1=append+112,mode2=append+160,mode3=append+196,
        expand=0x1600+shift,printer=0x1700+shift,windowFn=0x1800+shift,addLeaf=0x1900+shift,veneer=0x1a00+shift,
        list=0x020030a0,count=0x02003099,slot=0x0200308c,cursor=0x02003098;
    const words=(at,...values)=>values.forEach((op,i)=>rom.writeUInt16LE(op,at+2*i));
    const word=(at,value)=>rom.writeUInt32LE(value,at);
    function bl(at,d){
        const delta=d-at-4;
        words(at,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047));
    }
    function literal(at,r,pool,value){
        const n=(pool-((at+4)&~3))/4;
        assert.ok(Number.isInteger(n)&&n>=0&&n<256);
        words(at,0x4800|(r<<8)|n);word(pool,value);
    }
    words(f,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb083,0x4680,0x0609,0x0e0e,0x7800,0x0600,0x1600,0x0400,0x0c02);
    literal(f+28,0,f+88,B+base);words(f+30,0x4682);
    literal(f+32,1,f+92,0x02008800);words(f+34,0x4689);
    literal(f+36,1,f+96,list);
    words(f+38,0x0410,0x1405,0x186c,0x7821,0x1c07,0x2903,0xd001,0x2908,0xd115);
    words(p-6,0x7820,0x00c0,0x4450,0x6801,0x4648);bl(p+4,expand);
    words(alt-6,0x7821,0x00c9,0x4451,0x6809,0x012b,0x1b5b,0x041b,0x0c1b,0x2208);
    bl(alt+12,printer);words(printer,0xb5f0,0x4647,0xb480,0xb085,0x0600,0x0e00);
    literal(p+54,0,p+82,count);words(p+56,0x7800,0x4281,0xda0b);
    words(c-20,0xb500);literal(c-18,1,c+24,B+base);literal(c-16,2,c+28,list);literal(c-14,0,c+32,cursor);
    words(c-12,0x7800,0x1880,0x7800,0x00c0,0x3104,0x1840,0x6801);
    literal(c+2,0,c+36,B+c+49);words(c+4,0x4281,0xd10f);
    literal(publish,3,publish+52,slot);literal(publish+2,1,publish+56,B+base);
    literal(publish+4,2,publish+48,list);literal(publish+6,0,publish+36,cursor);
    words(publish+8,0x7800,0x1880,0x7800,0x00c0,0x3104,0x1840,0x6800,0x6018);
    literal(recv,0,recv+28,slot);words(recv+2,0x6800);bl(recv+4,veneer);words(veneer,0x4700);
    words(recv+8,0x0600,0x0e00,0x2801,0xd102);
    words(init,0xb500);literal(init+2,0,init+24,count);words(init+4,0x2100,0x7001);
    words(init+12,0x2801,0xd105);bl(init+16,mode2);
    words(init+32,0x2801,0xd102);bl(init+36,mode3);
    words(init+46,0x2801,0xd102);bl(init+50,mode1);bl(init+56,normal);words(init+60,0xbc01,0x4700);
    words(append,0xb500,0x1c02,0x0612,0x0e12);literal(append+8,0,append+20,list);literal(append+10,1,append+24,count);
    bl(append+12,addLeaf);words(append+16,0xbc01,0x4700);
    words(addLeaf,0x780b,0x18c0,0x7002,0x7808,0x3001,0x7008,0x4770);
    words(normal,0xb500);words(normal+12,0x2801,0xd102);words(normal+32,0x2801,0xd102);
    words(normal+72,0xbc01,0x4700);
    for(const [i,offset] of [18,38,44,50,56,62,68].entries()){words(normal+offset-2,0x2000|i);bl(normal+offset,append);}
    for(const [start,list] of [[mode1,[7,0,1,2,3,5,6]],[mode2,[1,2,8,5,6]],[mode3,[1,2,3,5,6]]]){
        words(start,0xb500);
        for(const [i,id] of list.entries()){words(start+2+6*i,0x2000|id);bl(start+4+6*i,append);}
        words(start+2+6*list.length,0xbc01,0x4700);
    }
    const desc=f-194;
    literal(desc,0,desc+118,B+base+72);bl(desc+2,windowFn);
    words(desc+6,0x7020,0x7820);words(windowFn,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081);
    const texts=[],actions=[];
    for(let i=0;i<9;i++){
        const label=base+128+8*i,action=c+48+32*i;
        rom.set(i===3?[0xfd,1,0xff]:[0xa1,i+0x20,0xff],label);
        word(base+8*i,B+label);word(base+8*i+4,B+action+1);
        words(action,0xb500);texts.push(B+label);actions.push(B+action+1);
    }
    const d1=publish-554,d2=publish-36,descTable=base+80,neighbor=c+1848;
    const handoff=actions[4]-B-1,createHand=c+400,updateHand=c+480;
    literal(handoff,1,handoff+12,slot);literal(handoff+2,0,handoff+16,B+createHand+1);
    words(handoff+4,0x6008,0x2000,0x4770);
    words(createHand,0xb500);bl(createHand+2,veneer);words(createHand+6,0x200a);
    bl(createHand+8,veneer);bl(createHand+12,veneer);
    literal(createHand+16,1,createHand+28,slot);literal(createHand+18,0,createHand+32,B+updateHand+1);
    words(createHand+20,0x6008,0x2000,0xbc02,0x4708);
    words(updateHand,0xb500);bl(updateHand+2,veneer);
    words(updateHand+6,0x0600,0x0e00,0x2801,0xd016,0x2801,0xdd20,0x2802,0xd002,0x2803,0xd010,0xe01b);
    literal(updateHand+44,1,updateHand+52,slot);words(updateHand+48,0x6008,0xe00f);
    const initDialog=0x1000+shift,tick=0x1100+shift,first=0x1180+shift,second=first+56,third=second+32,
        yes=0x1280+shift,no=0x12a0+shift,dialogWriter=0x1440+shift,
        dialogSlot=0x03003000+shift,busy=dialogSlot+5,prompt=base+0x500;
    bl(createHand+12,initDialog);bl(updateHand+2,tick);
    words(initDialog,0xb500);bl(initDialog+2,veneer);
    literal(initDialog+6,1,initDialog+32,dialogSlot);literal(initDialog+8,0,initDialog+36,B+first+1);words(initDialog+10,0x6008);
    literal(initDialog+12,1,initDialog+40,busy);words(initDialog+14,0x2000,0x7008,0xbc01,0x4700);
    words(tick,0xb500);bl(tick+2,veneer);
    words(tick+6,0x0400,0x0c00,0x2801,0xd00e);literal(tick+14,1,tick+40,busy);
    words(tick+16,0x2000,0x7008);literal(tick+20,0,tick+44,dialogSlot);
    words(tick+22,0x6800);bl(tick+24,veneer);words(tick+28,0x0600,0x0e00,0xe005);
    words(first,0xb500);words(first+6,0x0600,0x0e00,0x2100);words(first+20,0x2000);
    for(const n of [2,12,16,22,26])bl(first+n,veneer);
    literal(first+30,0,first+44,B+prompt);literal(first+32,1,first+48,B+second+1);
    bl(first+34,dialogWriter);words(first+38,0x2000,0xbc02,0x4708);
    rom.set([0xa1,0xa2,0xff],prompt);
    words(dialogWriter,0xb510,0x1c02,0x1c0c);literal(dialogWriter+6,0,dialogWriter+44,0x02002100);words(dialogWriter+8,0x1c11);bl(dialogWriter+10,expand);
    words(dialogWriter+14,0x2000,0x2101);words(dialogWriter+22,0x2001);
    literal(dialogWriter+28,1,dialogWriter+48,busy);words(dialogWriter+30,0x2001,0x7008);
    literal(dialogWriter+34,0,dialogWriter+52,dialogSlot);words(dialogWriter+36,0x6004,0xbc10,0xbc01,0x4700);
    words(second,0xb500);bl(second+2,veneer);literal(second+6,1,second+20,dialogSlot);
    literal(second+8,0,second+24,B+third+1);words(second+10,0x6008,0x2000,0xbc02,0x4708);
    words(third,0xb500);bl(third+2,veneer);
    words(third+6,0x0600,0x1601,0x2900,0xd009,0x2900,0xdc04,0x2001,0x4240,0x4281,0xd022,0xe027,
        0x2901,0xd01f,0xe024);
    words(third+34,0x4808,0x8800,0x2800,0xd001,0x2802,0xd103,0x4807,0x7800,0x2800,0xd10c);
    words(third+60,0xe016);words(third+86,0xe009);
    words(third+108,0x2000,0xbc02,0x4708);
    for(const [at,entry] of [[third+54,yes],[third+80,no]]){
        literal(at,1,(at+16)&~3,dialogSlot);literal(at+2,0,((at+16)&~3)+4,B+entry+1);words(at+4,0x6008);words(entry,0xb500);
    }
    const terminal=yes+0x60,status=prompt+0x10;
    literal(yes+2,0,yes+20,B+status);literal(yes+4,1,yes+24,B+terminal+1);
    bl(yes+6,dialogWriter);words(yes+10,0x2000,0xbc02,0x4708);
    words(no+2,0x2000,0xbc02,0x4708);
    words(terminal,0xb500,0x2000,0xbc02,0x4708);
    rom.set([0xb1,0xb2,0xff],status);
    const runner=recv-72,writer=recv-24,up=d2-78,handler=up-74;
    words(runner,0xb530,0x0600,0x0e05,0x00a8,0x1940,0x00c0);
    literal(runner+12,1,runner+32,0x03004100+shift);
    words(runner+14,0x1844,0x2100,0x5e60,0x2800,0xd005,0x2801,0xd015,0xe01f);
    bl(init+28,veneer);bl(writer-12,veneer);words(writer-8,0x2801,0xd101);bl(writer-4,veneer);
    literal(writer,1,writer+16,slot);literal(writer+2,0,writer+20,B+handler+1);
    words(writer+4,0x6008,0x8820,0x3001,0x8020,0xe00f);
    words(recv+22,0xbc30,0xbc01,0x4700);
    words(handler,0xb510);literal(handler+2,0,publish+32,0x03001500);
    words(handler+4,0x8dc1,0x2040,0x4008,0x2800,0xd021);
    literal(handler+82,0,publish+32,0x03001500);
    words(handler+84,0x8dc1,0x2080,0x4008,0x2800,0xd020);
    const [adapter,render,print,paint,bankA,bankB]=[0x1b00,0x1c00,0x1d00,0x1e00,0x1f00,0x2000].map(x=>x+shift);
    for(const [site,tablePool,listPool,loadCursor,cursorPool] of [[d1,d1+38,d1+42,d1-60,d1+30],
        [d2,d2+80,d2+84,d2-46,d2+72],[up,d2+80,d2+84,up-46,d2+72]]){
        literal(site-14,2,tablePool,B+descTable);literal(site-12,1,listPool,list);
        literal(loadCursor,4,cursorPool,cursor);words(site-10,0x7820,0x1840,0x7800,0x0080,0x1880,0x6800);
    }
    bl(d1+2,adapter);words(d2+2,0x2102);bl(d2+4,render);words(up+2,0x2102);bl(up+4,render);
    words(adapter,0xb510,0x1c04);words(adapter+8,0x0600,0x0e00,0x2180,0x0089,0x22f0);
    words(adapter+22,0x1c20,0x2102);bl(adapter+26,render);words(adapter+30,0xbc10,0xbc01,0x4700);
    words(render,0xb530,0x1c04,0x0609,0x0e0d);words(render+12,0x1c20);bl(render+14,print);
    words(render+18,0x2d00,0xd004);
    words(print,0xb500,0xb085,0x1c02,0x4809,0x7800,0x2101,0x9100,0x9101,0x4907,0x9102,
        0x2101,0x4249,0x9103,0x9204,0x2102,0x2202,0x2305);
    bl(print+34,paint);words(print+38,0xb005,0xbc01,0x4700);
    words(paint,0xb570,0x464e,0x4645,0xb460,0xb084,0x1c0d,0x990a,0x4688,0x990b,0x4689,
        0x9e0c,0x990d,0x9c0e,0x9400);
    const style=base+700,ink=shift===0?0:3,rgb=[ink,10,15-ink];
    literal(print+16,1,print+48,B+style);
    rom.set([...rgb,16],style);
    words(paint+28,0x466c,0x7120,0x4668,0x7145,0x7182,0x71c3,0x466a,0x7980,0x7210,0x4668,0x79c0,
        0x7250,0x4668,0x4642,0x7282,0x464a,0x72c2,0x7b23,0x2210,0x4252,0x1c10,0x4018,0x7320,
        0x466b,0x7870,0x0100,0x250f,0x7318,0x7833,0x1c28,0x4018,0x7b63,0x401a,0x4302,0x7362,
        0x466b,0x78b0,0x0100,0x402a,0x4302,0x735a);
    literal(neighbor,1,neighbor+28,B+descTable+36);words(neighbor+2,0x2000,0x2201);bl(neighbor+6,bankA);
    literal(neighbor+10,0,neighbor+32,B+descTable+40);bl(neighbor+12,bankB);
    words(bankA,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb084,0x1c0d);
    words(bankB,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x1c05);
    const descriptions=[];
    for(let i=0;i<9;i++){
        const label=i===8?descriptions[3]-B:base+320+16*i;
        rom.set([0xa1,0xa2,0,0xfe,0xbc,0xff],label);
        word(descTable+4*i,B+label);descriptions.push(B+label);
    }
    return {rom,expand,p,alt,c,publish,recv,init,append,desc,base,texts,actions,
        descTable,descriptions,d1,d2,adapter,render,print,paint,neighbor,style,rgb,up,runner,writer,handler,handoff,createHand,updateHand,initDialog,tick,first,second,third,yes,no,dialogWriter,prompt,terminal,status};
}
let rejectedCount=0,companionRejected=0,paletteRejected=0,handlerRejected=0,upRejected=0,followupRejected=0,dialogRejected=0,flowRejected=0;
for(const offset of [0,0x134]){
    const {rom,expand,p,alt,c,publish,recv,init,append,desc,base,texts,actions,descTable,descriptions,d1,d2,adapter,render,print,paint,neighbor,style,rgb,up,runner,writer,handler,handoff,createHand,updateHand,initDialog,tick,first,second,third,yes,no,dialogWriter,prompt,terminal,status}=fixture(offset);
    const run=r=>prepare(r,new Set([expand]),decode);
    const {sites,roots,targets,colors,colorSites}=run(rom);
    assert.deepEqual([...sites.keys()],[p,alt,c,publish+20,d1,d2,up].map(x=>B+x));
    assert.deepEqual([...roots],[B+prompt,B+status,...texts,...new Set(descriptions)]);
    const followups=[createHand,updateHand,first,second,third,yes,no,terminal].map(t=>B+t+1);
    assert.deepEqual([...targets],[[B+c,[...actions,...followups]],[B+publish+20,[...actions,...followups]],[B+d1,[B+handler+1]]]);
    assert.deepEqual([...colors],[[B+style,rgb]]);
    assert.deepEqual([...colorSites],[[B+paint+0x4c,"R[0]=NativeMenuText.color(g,R[6],1);"],
        [B+paint+0x54,"R[3]=NativeMenuText.color(g,R[6],0);"],[B+paint+0x64,"R[0]=NativeMenuText.color(g,R[6],2);"]]);
    const checks=[[p,1,0,0,texts],[alt,1,1,0,texts],[c,1,0,4,actions],[publish+20,0,0,4,actions],
        [d1,0,0,0,descriptions,descTable,4],[d2,0,0,0,descriptions,descTable,4],[up,0,0,0,descriptions,descTable,4]];
    if(process.argv[2]){
        const dir=path.join(process.argv[2],String(offset)),java=[
            "final class MenuOptionsProbe {",
            "    static class G { int count,last; int rw(int a){ count++; last=a; return 0x55; } }",
            "    static void eq(int a,int b){if(a!=b)throw new AssertionError(a+\" != \"+b);}",
        ];
        const main=[];
        for(const [i,[site,to,addr,column,values,table=base,stride=8]] of checks.entries()){
            java.push(`    static void fn${i}(int[] R,G g){${sites.get(B+site)}}`);
            for(let row=0;row<9;row++)main.push(`    R[${addr}]=${B+table+stride*row+column};fn${i}(R,g);eq(R[${to}],${values[row]});`);
            main.push("    eq(g.count,0);");
            for(const delta of [-8,1,2,stride===8?4:3,9*stride,10*stride]){
                const address=B+table+column+delta;
                main.push(`    R[${addr}]=${address};fn${i}(R,g);eq(R[${to}],0x55);eq(g.last,${address});`);
            }
            main.push("    eq(g.count,6);g.count=0;");
        }
        java.push("  public static void main(String[] a){ int[] R=new int[16];G g=new G();",...main,
            "    System.out.println(\"MenuOptionsProbe: 63 bounded reads, 42 original-read fallbacks\");", "  }", "}");
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir,"MenuOptionsProbe.java"),java.join("\n")+"\n");
        emit(dir,new Map(),new Map(),new Map(),new Map(),new Map(),colors);
        fs.writeFileSync(path.join(dir,"MenuPaletteProbe.java"),[
            "package com.gba2apk.game;",
            "final class Game { int count,last; int rb(int a){count++;last=a;return 255;} }",
            "final class MenuPaletteProbe {",
            "  static void check(boolean b){if(!b)throw new AssertionError();}",
            `  public static void main(String[] a){Game g=new Game();int p=${B+style};`,
            `    int[] expect={${rgb.join(",")}};`,
            "    for(int i=0;i<3;i++)check(NativeMenuText.color(g,p,i)==expect[i]);",
            "    check(g.count==0);",
            "    for(int[] v:new int[][]{{p,-1},{p,3},{p,4},{p-1,1},{p+1,2},{p+3,0}}){",
            "      check(NativeMenuText.color(g,v[0],v[1])==255&&g.last==v[0]+v[1]);}",
            "    check(g.count==6);",
            "    System.out.println(\"MenuPaletteProbe: 3 shared color channels, 6 exact byte fallbacks\");",
            "  }",
            "}"
        ].join("\n")+"\n");
    }
    for(const [site,to,addr,column,values,table=base,stride=8] of checks){
        const R=new Int32Array(16);
        const g={rw(loc){assert.equal(loc,R[addr]);return 0x55;}};
        const lower=new Function("R","g",sites.get(B+site));
        for(let i=0;i<9;i++){R[addr]=B+table+stride*i+column;lower(R,g);assert.equal(R[to],values[i]);}
        for(const wrong of [-8,1,2,stride===8?4:3,9*stride,10*stride]){
            R[addr]=B+table+column+wrong;lower(R,g);assert.equal(R[to],0x55);
        }
    }
    for(const address of [p,p+4,alt,c,c+36,publish+20,recv+4,init+6,init+16,append+20,desc+118,base+4,
        base+8*8+4,base+128+2]){
        const mod=Buffer.from(rom);
        mod[address]^=1;
        const x=run(mod);
        assert.deepEqual([x.sites.size,x.roots.size,x.targets.size],[0,0,0],address.toString(16));
        rejectedCount++;
    }
    for(const address of [d1-14,d1-12,d1-60,d1,d1+2,d2,d2+4,adapter+26,render+14,print+28,paint+24,
        neighbor+28,neighbor+32,descTable+1,descTable+12,descriptions[0]-B+5]){
        const mod=Buffer.from(rom);
        mod[address]^=1;
        const x=run(mod);
        assert.deepEqual([...x.sites.keys()],[p,alt,c,publish+20].map(t=>B+t),address.toString(16));
        assert.deepEqual([...x.roots],[B+prompt,B+status,...texts]);
        companionRejected++;
    }
    for(const mutate of [
        b=>b[style]=16,b=>b[style+1]=16,b=>b[style+2]=16,
        b=>b.writeUInt32LE(B+base,print+48),b=>b.writeUInt32LE(B+paint,print+48),
        b=>b.writeUInt32LE(texts[0],print+48),b=>b.writeUInt32LE(B+rom.length-2,print+48),
        b=>b[paint+48]^=1,b=>b[paint+0x4c]^=1,b=>b[paint+0x54]^=1,b=>b[paint+0x64]^=1,b=>b[paint+0x6c]^=1
    ]){
        const mod=Buffer.from(rom);mutate(mod);
        const x=run(mod);
        assert.deepEqual([...x.sites.keys()],[...sites.keys()]);
        assert.deepEqual([...x.roots],[...roots]);
        assert.equal(x.colors.size+x.colorSites.size,0);
        paletteRejected++;
    }
    for(const address of [runner+6,runner+24,writer-12,writer-8,writer+4,writer+6,writer+10,writer+16,writer+20,
        handler+4,handler+6,handler+86]){
        const mod=Buffer.from(rom);mod[address]^=1;
        const x=run(mod);
        assert.deepEqual([...x.sites.keys()],[p,alt,c,publish+20,d1,d2].map(t=>B+t),address.toString(16));
        assert.equal(x.targets.has(B+d1),false);
        assert.deepEqual([...x.colors],[[B+style,rgb]]);
        handlerRejected++;
    }
    for(const address of [up-46,up-4,up,up+2,up+4]){
        const mod=Buffer.from(rom);mod[address]^=1;
        const x=run(mod);
        assert.deepEqual([...x.sites.keys()],[p,alt,c,publish+20,d1,d2].map(t=>B+t),address.toString(16));
        assert.deepEqual(x.targets.get(B+d1),[B+handler+1]);
        upRejected++;
    }
    for(const address of [handoff+16,createHand,createHand+7,createHand+20,createHand+28,createHand+32,
        updateHand+12,updateHand+24,updateHand+48,updateHand+52]){
        const mod=Buffer.from(rom);mod[address]^=1;
        const x=run(mod);
        assert.deepEqual([...x.sites.keys()],[...sites.keys()],address.toString(16));
        assert.deepEqual(x.targets.get(B+c),actions);
        assert.deepEqual(x.targets.get(B+publish+20),actions);
        followupRejected++;
    }
    for(const address of [initDialog+10,initDialog+16,initDialog+32,initDialog+36,
        tick+22,tick+24,tick+40,tick+44,first+32,first+34,dialogWriter+36,dialogWriter+48,
        dialogWriter+52,second+10,prompt]){
        const mod=Buffer.from(rom);if(address===prompt)mod[address]=0xfc;else mod[address]^=1;
        const x=run(mod);
        assert.deepEqual([...x.sites.keys()],[...sites.keys()],address.toString(16));
        assert.deepEqual(x.targets.get(B+c),[...actions,...followups.slice(0,2)]);
        assert.equal(x.roots.has(B+prompt),false);
        dialogRejected++;
    }
    for(const mutate of [
        r=>r.writeUInt16LE(0xe001,yes+2),r=>r.writeUInt16LE(0x4a02,yes+4),
        r=>r[yes+24]^=1,r=>r[yes+6]^=1,r=>r[status]=0xfc,r=>r[terminal]^=1
    ]){
        const mod=Buffer.from(rom);mutate(mod);
        const x=run(mod);
        assert.deepEqual(x.targets.get(B+c),[...actions,...followups.slice(0,-1)]);
        assert.equal(x.roots.has(B+status),false);
        flowRejected++;
    }
}
console.log(`menu option rows: 2 relocations, 126 bounded reads, 84 original-read fallbacks, ${rejectedCount} all-catalog, ${companionRejected} companion-only, ${paletteRejected} palette-only, ${handlerRejected} handler, ${upRejected} Up-only, ${followupRejected} action-successor, ${dialogRejected} dialog, ${flowRejected} reachable-flow mutation rejections`);
