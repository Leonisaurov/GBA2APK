"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {prepare}=require("../menu-option-rows");
const {decode}=require("../menu-text-lowering");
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
        const label=base+128+8*i,action=c+48+16*i;
        rom.set(i===3?[0xfd,1,0xff]:[0xa1,i+0x20,0xff],label);
        word(base+8*i,B+label);word(base+8*i+4,B+action+1);
        words(action,0xb500);texts.push(B+label);actions.push(B+action+1);
    }
    return {rom,expand,p,alt,c,publish,recv,init,append,desc,base,texts,actions};
}
let rejectedCount=0;
for(const offset of [0,0x134]){
    const {rom,expand,p,alt,c,publish,recv,init,append,desc,base,texts,actions}=fixture(offset);
    const run=r=>prepare(r,new Set([expand]),decode);
    const {sites,roots,targets}=run(rom);
    assert.deepEqual([...sites.keys()],[p,alt,c,publish+20].map(x=>B+x));
    assert.deepEqual([...roots],texts);
    assert.deepEqual([...targets],[[B+c,actions],[B+publish+20,actions]]);
    const checks=[[p,1,0,0,texts],[alt,1,1,0,texts],[c,1,0,4,actions],[publish+20,0,0,4,actions]];
    if(process.argv[2]){
        const dir=path.join(process.argv[2],String(offset)),java=[
            "final class MenuOptionsProbe {",
            "    static class G { int count,last; int rw(int a){ count++; last=a; return 0x55; } }",
            "    static void eq(int a,int b){if(a!=b)throw new AssertionError(a+\" != \"+b);}",
        ];
        const main=[];
        for(const [i,[site,to,addr,column,values]] of checks.entries()){
            java.push(`    static void fn${i}(int[] R,G g){${sites.get(B+site)}}`);
            for(let row=0;row<9;row++)main.push(`    R[${addr}]=${B+base+8*row+column};fn${i}(R,g);eq(R[${to}],${values[row]});`);
            main.push("    eq(g.count,0);");
            for(const delta of [-8,1,2,4,72,80]){
                const address=B+base+column+delta;
                main.push(`    R[${addr}]=${address};fn${i}(R,g);eq(R[${to}],0x55);eq(g.last,${address});`);
            }
            main.push("    eq(g.count,6);g.count=0;");
        }
        java.push("  public static void main(String[] a){ int[] R=new int[16];G g=new G();",...main,
            "    System.out.println(\"MenuOptionsProbe: 36 bounded reads, 24 original-read fallbacks\");", "  }", "}");
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir,"MenuOptionsProbe.java"),java.join("\n")+"\n");
    }
    for(const [site,to,addr,column,values] of checks){
        const R=new Int32Array(16);
        const g={rw(loc){assert.equal(loc,R[addr]);return 0x55;}};
        const lower=new Function("R","g",sites.get(B+site));
        for(let i=0;i<9;i++){R[addr]=B+base+8*i+column;lower(R,g);assert.equal(R[to],values[i]);}
        for(const wrong of [-8,1,2,4,72,80]){
            R[addr]=B+base+column+wrong;lower(R,g);assert.equal(R[to],0x55);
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
}
console.log(`menu option rows: 2 relocations, 72 bounded reads, 48 original-read fallbacks, ${rejectedCount} mutation rejections`);
