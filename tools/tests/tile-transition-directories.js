"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{prepare}=require("../world-layout");
const BASE=0x08000000,root=path.resolve(__dirname,"../.."),jvm=process.argv.includes("--jvm"),bridge=process.argv.includes("--asset-bridge"),
    tmp=(jvm||bridge)?fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),"tile-transition-")):null;
try{
for(const [id,origin,desc] of [[0,0,0x03001500],[1,0x600,0x02003200]]){
    const rom=Buffer.alloc(0x6000),L=0x340+origin,S=L+0x40,V=S+0x70,W=S+0xe0,B=W+64,Q=L+0x200,A=Q+36,G=L+0x2c0,
        last=L+0x430,draw=L+0x4c0,U=L+0x540,M=L+0x590,F=L+0x610,BIOS=L+0x660,task=L+0x6a0,query=L+0x730,restore=L+0x780,redraw=L+0x7c0,
        render=L+0x820,screen=L+0x870,worker=L+0x900,step=L+0x970,create=L+0xa40,runner=L+0xaa0,
        first=L+0xb00,veneer=L+0xb40,leaf=L+0xb60,arena=desc+0x200,count=desc+0x500,
        t=0x2800+id*0xc0,fa=0x1c00+id*0x40,attrs=0x2340+id*0x40,pix=0x3000+id*0x800,
        h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        op=(p,...v)=>v.forEach((n,i)=>h(p+2*i,n)),
        bl=(p,x)=>{const d=x-p-4;op(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,r,c,v)=>{h(p,0x4800|(r<<8)|((c-((p+4)&~3))>>2));w(c,v);};
    op(L,0xb500,0x1c02,0x0409,0x0c09,0xe005,0x8810,0x4288,0xd101,0x1c10,0xe004,
        0x320c,0x6850,0x2800,0xd1f6,0x2000,0xbc02,0x4708);
    op(Q,0xb500,0x1c03,0x1c0a,0,0x1c19,0,0,0x0600,0x2800,0xd003,0x2012,0xe002,
        0,0,0x20f1,0xbc02,0x4708,0);
    lit(Q+6,0,Q+24,BASE+t);bl(Q+10,A);
    op(A,0xb510,0x1c04,0x1c08,0x1c11,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x2800,0xd003,0x7880,0x0600,0x1600,0xe001,0x2001,0x4240,0xbc10,0xbc02,0x4708);
    bl(A+8,G);bl(A+20,L);
    op(S,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x1c04,0x2800,0xd00d,0x78c0,0,0x2800,0xd100,0,0x1c08,0,0,0x1c01,0x1c20,0x1c2a,0x1c33,0,0,
        0xbc70,0xbc01,0x4700);
    bl(S+12,G);bl(S+24,L);lit(S+36,1,S+80,BASE+fa+16);lit(S+42,1,S+84,BASE+fa);
    bl(S+46,last);bl(S+58,draw);
    op(W,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409,0,0,0x0600,0x0e00,0,0,0x0600,0x2800,
        0xd004,0,0x1c21,0x1c2a,0,0,0xbc30,0xbc01,0x4700);
    bl(W+14,last);bl(W+22,last);lit(W+32,0,W+48,BASE+t);bl(W+38,S);
    op(V,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x1c02,0x1c14,0x2a00,0xd102,0x2001,0x4240,0xe010,0x78d0,0x2800,0xd005,0,0x1c10,
        0xe004,0,0,0,0,0x1c20,0x1c2a,0x1c33,0,0,0x0600,0x1600,0xbc70,0xbc02,0x4708);
    bl(V+12,G);bl(V+24,L);lit(V+48,1,V+56,BASE+fa+16);lit(V+60,1,V+84,BASE+fa);bl(V+68,task);
    op(B,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409,0,0,0x0600,0x0e00,0,0,0x0600,0x2800,
        0xd009,0,0x1c21,0x1c2a,0,0,0x0600,0x1600,0xe003,0,0,0x2001,0x4240,0xbc30,0xbc02,0x4708);
    bl(B+14,last);bl(B+22,last);lit(B+32,0,B+48,BASE+t);bl(B+38,V);
    op(task,0xb5f0,0x4647,0xb480,0x1c06,0x1c0d,0x1c17,0x4698,0,0x1c20,0,0,0x0600,0x0e00,0x2801,
        0xd01a,0x1c20,0x2150,0,0,0x0600,0x0e00,0x0081,0x1809,0x00c9,0,0x1889,0x818f,0x4642,0x81ca,
        0x804d,0x0c2a,0x800a,0x80ce,0x0c32,0x808a,0x0600,0x1600,0xe005,0,0,0,0,0x2001,0x4240,
        0xbc08,0x4698,0xbcf0,0xbc02,0x4708);
    lit(task+14,4,task+76,BASE+worker+1);lit(task+48,2,task+80,arena);bl(task+18,query);bl(task+34,create);
    op(query,0xb510,0x1c03,0x2200,0,0x0090,0x1880,0x00c0,0x1901,0x7908,0x2801,0xd106,0x6808,0x4298,
        0xd103,0x2001,0xe007,0,0,0x1c50,0x0600,0x0e02,0x2a0f,0xd9ec,0x2000,0xbc10,0xbc02,0x4708);
    lit(query+6,4,query+32,arena-8);
    op(create,0xb5f0,0x1c02,0x0609,0x0e09,0x2600,0,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,
        0xd112,0x6022,0x71e1,0x1c30,0,0,0x1c38,0x3008,0x1828,0x2100,0x2220,0,0,0x2001,0x7120,0x1c30,
        0xe008,0,0,0,0x1c70,0x0600,0x0e06,0x2e0f,0xd9e0,0x2000,0xbcf0,0xbc02,0x4708);
    lit(create+10,7,create+60,arena-8);bl(create+32,leaf);bl(create+46,leaf);
    op(runner,0xb530,0,0,0x0600,0x0e00,0x2810,0xd00a,0,0x0084,0x1824,0x00e4,0x1964,0x6821,0,0,
        0x79a0,0x28ff,0xd1f5,0xbc30,0xbc01,0x4700);
    bl(runner+2,first);lit(runner+14,5,runner+48,arena-8);bl(runner+26,veneer);
    op(first,0xb500,0x2200,0);lit(first+4,0,first+44,arena-8);
    op(first+26,0x2a0f,0xd809,0x0090,0x1880,0x00c0,0x18c1);
    op(veneer,0x4708);op(leaf,0x4770);
    op(worker,0xb510,0x0600,0x0e04,0x00a2,0x1912,0x00d2,0,0x1812,0x8811,0x0409,0x8850,0x4301,
        0x8890,0x0400,0x88d3,0x4318,0,0,0x2800,0xd102,0x1c20,0,0,0xbc10,0xbc01,0x4700);
    lit(worker+12,0,worker+52,arena);bl(worker+32,step);bl(worker+42,leaf);
    op(step,0xb570,0x1c06,0x1c0d,0x1c14,0x210a,0x5e60,0x2800,0xd10a,0x2208,0x5ea1,0x0089,0x1869,
        0x200c,0x5e22,0x200e,0x5e23,0x1c30,0,0,0x2001,0xbc70,0xbc02,0x4708);
    bl(step+34,draw);
    op(G,0xb5f0,0x464f,0x4646,0xb4c0,0x4680,0x4689,0x2800,0xdb13,0,0x680a,0x4590,0xda0f,0x4648,
        0x2800,0xdb0c,0x6848,0x4581,0xda09,0x4648,0x4350,0x4440,0x6889,0x0040,0x1840,0x8807,0xe01e);
    lit(G+16,1,G+52,desc);
    // The synthetic out-of-grid path returns a neutral tile. Production
    // proof identifies the in-grid projection and original restored exit.
    op(G+56,0x2700,0xe01a);
    op(G+114,0,0x4287,0xd007,0x4007,0x1c38,0xe021);
    lit(G+114,0,G+132,1023);
    op(G+136,0xe01d);
    op(G+190,0x4308,0x4038,0xbc18,0x4698,0x46a1,0xbcf0,0xbc02,0x4708);
    op(last,0xb500,0x1c01,0xe000,0x3104,0x7808,0x2800,0xd1fb,0x1f08,0xbc02,0x4708);
    op(draw,0xb5f0,0x1c04,0x1c0d,0x1c16,0x1c1f,0x8869,0,0x4281,0xd108,0x1c20,0x1c31,0x1c3a,
        0,0,0xe00d,0,0,0,0x8869,0x6860,0x1840,0,0,0x68a3,0x1c20,0x1c31,0x1c3a,0,0,0xbcf0,0xbc01,0x4700);
    lit(draw+12,0,draw+32,65535);bl(draw+24,restore);bl(draw+42,U);bl(draw+54,M);
    op(U,0xb500,0,0x2240,0,0,0xbc01,0x4700);lit(U+2,1,U+16,0x06004900);bl(U+6,BIOS);
    op(BIOS,0xdf0c,0x4770);
    op(restore,0xb530,0x1c0d,0x1c14,0x78c0,0x2800,0xd104,0x1c28,0x1c21,0,0,0xe007,0x1c28,0x1c21,0,0,
        0x1e61,0x1c28,0,0,0xbc30,0xbc01,0x4700);
    bl(restore+16,redraw);bl(restore+26,redraw);bl(restore+34,redraw);
    op(redraw,0xb530,0x1c04,0x1c0d,0,0x1c21,0x1c2a,0,0,0x1c01,0x2900,0xdb07,0,0x6800,
        0x0409,0x0c09,0x1c22,0x1c2b,0,0,0xbc30,0xbc01,0x4700);
    lit(redraw+6,0,redraw+44,desc+0x70);lit(redraw+22,0,redraw+48,desc+0x74);
    bl(redraw+12,screen);bl(redraw+34,render);
    op(render,0xb5f0,0x4647,0xb480,0x1c05,0x1c16,0x1c1f,0x0409,0x0c09,0x4688,0x1c30,0x1c39,0,0,
        0xbc08,0x4698,0xbcf0,0xbc02,0x4708);
    bl(render+22,G);
    // Model an off-screen redraw after recording its original arguments.
    op(screen,0,0x7818,0x3001,0x7018,0x8059,0x809a,0x2001,0x4240,0x4770);
    lit(screen,3,screen+20,count);
    op(M,0xb570,0xb084,0x1c0d,0x1c16,0x1c1c,0x78c0,0x2800,0xd106,0x21fe,0x0089,0x4668,0x1c22);
    bl(M+24,F);
    op(M+28,0xe010,0x21fe,0x0089,0x4668,0x1c22,0,0,0x1e71,0x1c28,0x466a,0,0,
        0x21ff,0x0089,0x1d22,0x4668,0,0,0x1c28,0x1c31,0x466a,0,0,0xb004,0xbc70,0xbc01,0x4700);
    bl(M+38,F);bl(M+48,redraw);bl(M+60,F);bl(M+70,redraw);
    op(F,0xb570,0x1c06,0x0409,0x0c0d,0x2400,0x1c31,0x7810,0x0700,0x0c03,0x3201,
        0x1928,0x4303,0x800b,0x3102,0x3401,0x2c03,0xddf4,0x2c07,0xdc09,0x0060,0x1981,
        0x7810,0x0303,0x3201,0x800b,0x3102,0x3401,0x2c07,0xddf7,0xbc70,0xbc01,0x4700);
    w(fa,0xffff0004);w(fa+4,4);
    w(fa+16,0xffff0004);w(fa+20,4);w(fa+24,0x00200004);
    const keys=[18+id,93+id,511-id];
    keys.forEach((k,i)=>{
        const p=t+i*12;h(p,k);rom[p+2]=(i+id)&1;rom[p+3]=i&1;
        w(p+4,BASE+pix+0x200*i);w(p+8,BASE+attrs+8*i);
        rom.fill(i*2+1,attrs+8*i,attrs+8*i+8);
    });
    const owned=[BASE+L+22,BASE+L+10,BASE+A+28,BASE+V+42,BASE+restore+6,BASE+draw+36,BASE+draw+38,BASE+draw+46,BASE+M+10],sites=b=>prepare(b).sites;
    let result=sites(rom);
    assert.equal(result.size,12);assert(owned.every(p=>result.has(p)));
    assert.match(result.get(owned[0]),/readProvedCartWord/);
    assert(result.get(owned[0]).includes("case 0x"+(BASE+t+40).toString(16)));
    assert(!result.get(owned[0]).includes("case 0x"+(BASE+t+52).toString(16)));
    assert.match(result.get(owned[1]),/readProvedCartHalf/);assert.match(result.get(owned[2]),/readProvedCartByte/);
    for(const [p,v,n=2] of [
        [L+20,0x3208],[L+22,0x6890],[L+26,0xd0f6],[L+32,0x4700],
        [G+34,0x4649],[G+132,1024,4],[A+28,0x78c0],[A+38,0x4249],
        [Q+24,BASE+t+12,4],[S+34,0x7880],[W+48,BASE+t+12,4],[draw+46,0x6863],
        [U+4,0x2220],[BIOS,0xdf0b],[F+54,0x2c08],
        [t+12,keys[0]],[t+2,2,1],[t+3,2,1],[t+4,BASE+G,4],[t+8,BASE+t,4],
        [attrs,16,1],[t+36+8,BASE+attrs,4],[fa+8,1],[fa+22,1],
    ]){
        const b=Buffer.from(rom);if(n===4)b.writeUInt32LE(v,p);else if(n===2)b.writeUInt16LE(v,p);else b.writeUInt8(v,p);
        assert(!sites(b).has(owned[0]),"unexpected transition claim for synthetic mutation "+p);
    }
    assert.match(result.get(owned[3]),/readProvedCartByte/);
    assert(!result.has(BASE+S+34));
    for(const [p,v,n=2] of [
        [V+34,0xd101],[V+38,0x4249],[V+42,0x7890],[V+46,0xd004],
        [V+50,0x1c18],[V+62,0x1c28],[V+64,0x1c32],[V+72,0x0640],[V+80,0x4700],
        [V+56,BASE+fa,4],[V+84,BASE+fa+16,4],[B+30,0xd008],[B+48,BASE+t+12,4],
        [task+10,0x1c1f],
    ]){
        const b=Buffer.from(rom);if(n===4)b.writeUInt32LE(v,p);else b.writeUInt16LE(v,p);
        const x=sites(b);assert.equal(x.size,3);assert(!x.has(owned[3]));
        assert(owned.slice(0,3).every(p=>x.has(p)));
    }
    assert.match(result.get(owned[4]),/^if\(R\[14\]==/);
    for(const [p,v,n=2] of [
        [task+62,0x808d],[worker+28,0x8891],[step+32,0x1c28],
        [restore+10,0xd103],[restore+30,0x1e21],[restore+34,0xe001],
        [redraw+20,0xda07],[redraw+44,desc+0x74,4],[render+22,0xe001],
    ]){
        const b=Buffer.from(rom);if(n===4)b.writeUInt32LE(v,p);else b.writeUInt16LE(v,p);
        const x=sites(b);assert(!x.has(owned[4]));
        assert(owned.slice(0,4).every(p=>x.has(p)));
    }
    assert.match(result.get(owned[5]),/R\[1\]!=0xffff/);
    assert(!result.get(owned[5]).includes("readProvedCartHalf(0x"+(BASE+fa+2).toString(16)+","));
    assert.match(result.get(owned[6]),/readProvedCartWord/);
    assert.match(result.get(BASE+draw+46),/R\[3\]=attrs>=0\?g.readProvedCartWord/);
    assert.match(result.get(BASE+M+10),/R\[0\]=variant>=0\?g.readProvedCartByte\(R\[0\]\+3,variant\):g.rb/);
    assert(!result.has(BASE+M+12)); // preserve the independently retired CMP
    for(const [site,opcode] of [[M,0xb550],[M+2,0xb083],[M+8,0x1c14],[M+10,0x7880],[draw+52,0x1c32]]){
        const changed=Buffer.from(rom);changed.writeUInt16LE(opcode,site);
        assert(!sites(changed).has(BASE+M+10));
    }
    for(const [site,opcode] of [[draw+46,0x68a1],[U+10,0xbc02],[U+12,0x4708]]){
        const changed=Buffer.from(rom);changed.writeUInt16LE(opcode,site);
        assert(!sites(changed).has(BASE+draw+46));
    }
    assert(!result.has(BASE+BIOS)); // original BIOS transfer
    for(const [site,opcode] of [[draw+16,0xd008],[draw+36,0x88a1]]){
        const changed=Buffer.from(rom);changed.writeUInt16LE(opcode,site);
        assert(!sites(changed).has(owned[5]));
    }
    // A well-formed but different grid is not the grid proven by lookup.
    const alt=0x4200+0x100*id,otherGrid=Buffer.from(rom),delta=alt-(render+22)-4;
    rom.copy(otherGrid,alt,G,G+206);
    otherGrid.writeUInt32LE(desc+0x80,alt+52);
    otherGrid.writeUInt16LE(0xf000|((delta>>12)&2047),render+22);
    otherGrid.writeUInt16LE(0xf800|((delta>>1)&2047),render+24);
    assert.deepEqual([...sites(otherGrid)],[...result].filter(([p])=>p!==owned[4]));
    assert.match(result.get(BASE+F+12),/tileTransitionFirstAttrs0\(g,R,0\)/);
    assert.match(result.get(BASE+F+42),/tileTransitionFirstAttrs0\(g,R,4\)/);
    {
        const original=Buffer.from(rom),C=L-0x190,D=C+0x60,reverse=fa+32,rv=BASE+C+42;
        // Reuse the synthetic exact producer and entry shape, relocated,
        // but build separate frame cells and BL edges for the reverse role.
        rom.copy(rom,C,V,V+88);rom.copy(rom,D,B,B+62);
        bl(C+12,G);bl(C+24,L);bl(C+68,task);
        lit(C+48,1,C+56,BASE+reverse+16);lit(C+60,1,C+84,BASE+reverse);
        bl(D+14,last);bl(D+22,last);bl(D+38,C);
        rom[fa]=6;rom[fa+21]=0;rom[fa+20]=2;
        for(const [k,count] of [[0,2],[1,3]])
            for(let i=0;i<count;i++)w(reverse+16*k+4*i,rom.readUInt32LE(fa+16*k+4*(count-1-i)));
        let x=prepare(rom);
        assert.equal(x.sites.size,result.size+1);
        assert.deepEqual(x.plans.tileTransitionReverseVariants,[{dir:BASE+t,site:rv,wrapper:BASE+D,frames:[
            {base:BASE+reverse,offsets:[0,65535],delays:[4,6],byteLength:12},
            {base:BASE+reverse+16,offsets:[32,0,65535],delays:[4,2,4],byteLength:16}]}]);
        const rev="0x"+(BASE+reverse).toString(16),lastRev="0x"+(BASE+reverse+6).toString(16);
        assert(x.sites.get(BASE+draw+10).includes(`case ${rev}:`));
        assert(x.sites.get(BASE+draw+10).includes(`readProvedCartHalf(${lastRev},0xffff)`));
        assert(!x.sites.get(BASE+draw+36).includes(`readProvedCartHalf(${lastRev},0xffff)`));
        const opening=prepare(original),fenced=opening.finalizeTileTransitionAssets(()=>false);
        const both=x.finalizeTileTransitionAssets(()=>false);
        assert(fenced.stats.atoms>0&&both.stats.atoms===fenced.stats.atoms);
        assert.equal(both.stats.windows,fenced.stats.windows);
        assert(x.plans.tileTransitionAssets.transfers.some(q=>q.routes.some(r=>r.frameBase===BASE+reverse)));
        assert(x.plans.tileTransitionAttrs.some(q=>q.group.frames.some(f=>f.base===BASE+reverse)));
        const run=new Function("g","R",x.sites.get(rv)); // this exact Java switch is also JS
        const calls=[],g={readProvedCartByte(a,v){calls.push(["proved",a,v]);return v^1;},
                         rb(a){calls.push(["fallback",a]);return 9;}};
        for(const [p,v,kind] of [[BASE+t,1,"proved"],[BASE+t+12,0,"proved"],
            [BASE+t+36,9,"fallback"],[0,9,"fallback"],[BASE+t+1,9,"fallback"]]){
            const R=[-1,0,p];run(g,R);assert.equal(R[0],v);assert.equal(calls.at(-1)[0],kind);
            assert.equal(calls.at(-1)[1],p+3);
        }
        for(const [p,v,n=2] of [[C+34,0xd101],[C+42,0x7890],[C+46,0xd004],
            [C+56,BASE+reverse,4],[C+84,BASE+fa,4],
            [D+8,0x0428],[D+30,0xd008],[D+48,BASE+t+12,4],
            [reverse+4,0xfffe0006,4],[reverse+8,1,4],[reverse+17,1,1],
            [reverse+24,0xffff0005,4]]){
            const mutated=Buffer.from(rom);
            if(n===4)mutated.writeUInt32LE(v,p);else if(n===2)mutated.writeUInt16LE(v,p);else mutated[p]=v;
            x=prepare(mutated);
            assert(!x.sites.has(rv)&&!x.plans.tileTransitionReverseVariants,"reverse mutation "+p);
            assert(x.sites.has(owned[3]));
        }
        const incorrectCall=Buffer.from(rom);
        bl(D+14,leaf);x=prepare(rom);incorrectCall.copy(rom);
        assert(!x.sites.has(rv)&&x.sites.has(owned[3]));
        original.copy(rom);
    }
    const staged=prepare(rom);
    assert(staged.hasTileTransitionAssetCandidates);
    assert.equal(staged.plans.tileTransitionAttrs[0].admitted.length,0);
    staged.finalizeTileTransitionAssets((a,n)=>a===BASE+attrs+8&&n===8);
    assert.equal(staged.plans.tileTransitionAttrs[0].admitted.length,2);
    staged.finalizeTileTransitionAssets(()=>true);
    assert.equal(staged.plans.tileTransitionAttrs[0].admitted.length,0);
    for(const [site,opcode] of [[M+28,0xe00f],[M+36,0x1d22],[M+56,0x1c22],[M+66,0x1c29]]){
        const changed=Buffer.from(rom);changed.writeUInt16LE(opcode,site);
        assert(!sites(changed).has(BASE+F+12)&&!sites(changed).has(BASE+F+42));
    }
    const neighbor=Buffer.from(rom);neighbor.writeUInt32LE(0xdeadbeef,t+48);
    assert.deepEqual([...sites(neighbor)],[...result]);
    if(!jvm&&!bridge)continue;
    const boot=0x240;
    w(0,0xea00007e);rom[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,BASE+boot+1);
    const mb=0x270,vb=0x2a0,rb=0x2d0,nb=0x300;
    const beq=(p,a)=>h(p,0xd000|(((a-p-4)>>1)&255));
    op(boot,0xb500,0x2e03,0,0x2e04,0,0x2e02,0,0);
    beq(boot+4,rb);beq(boot+8,nb);beq(boot+12,vb);
    h(boot+14,0xe000|(((mb-boot-18)>>1)&2047));
    for(const [entry,callee] of [[mb,A],[vb,V]]){
        op(entry,0x1c0a,0x1c01,0,0,0,0x2709,0xe7fe);
        lit(entry+4,0,entry+20,BASE+t);bl(entry+6,callee);
    }
    bl(rb,draw);op(rb+4,0x2709,0xe7fe);bl(nb,restore);op(nb+4,0x2709,0xe7fe);
    if(bridge){
        // Zero-filled graphics are valid ARM instructions at the raw
        // pointer seed, so the production fence rightly claims them as
        // code. Use distinct original 4bpp patterns that aren't ARM.
        const clean=Buffer.from(rom);
        for(let i=0;i<0x600;i+=4)clean.writeUInt32LE((((i&0x30)<<24)|0x47f000f0)>>>0,pix+i);
        const conflict=Buffer.from(clean),sub=pix-64,from=nb+4,delta=sub-from-4;
        conflict.writeUInt16LE(0xf000|((delta>>12)&2047),from);
        conflict.writeUInt16LE(0xf800|((delta>>1)&2047),from+2);
        conflict.writeUInt16LE(0x2709,nb+8);conflict.writeUInt16LE(0xe7fe,nb+10);
        conflict.writeUInt16LE(0x4f0f,sub); // exact PC-relative word aliases first window
        conflict.writeUInt16LE(0xdf0c,sub+2); // a different SWI must remain unguarded
        conflict.writeUInt16LE(0x4770,sub+4);
        const compile=(label,buffer)=>{
            const file=path.join(tmp,"bridge-"+id+"-"+label+".gba"),java=path.join(tmp,"bridge-"+id+"-"+label);
            fs.writeFileSync(file,buffer);
            try{
                execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),file,"160","--java-dir",java,
                    "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge"],
                {stdio:["ignore","ignore","pipe"]}); // never require --audit for correctness
                const native=fs.readFileSync(path.join(java,"NativeWorldLayout.java"),"utf8"),
                    blocks=fs.readdirSync(java).filter(f=>/^JavaBlock.+\.java$/.test(f))
                        .map(f=>fs.readFileSync(path.join(java,f),"utf8")).join("\n"),
                    guarded=blocks.split(/static void f\d+\(Game g\)/).filter(b=>b.includes("NativeWorldLayout.tileTransitionCopy"));
                assert.equal(guarded.length,1);
                assert(guarded[0].includes("g.swi(12, "+(BASE+BIOS)+")"));
                if(label==="conflict"){
                    const other="g.swi(12, "+(BASE+sub+2)+")";
                    assert(blocks.includes(other));assert(!guarded[0].includes(other));
                }
                return native;
            }finally{
                fs.rmSync(file,{force:true});fs.rmSync(java,{recursive:true,force:true});
            }
        };
        const pointer=off=>"r[0]==0x"+(BASE+pix+off).toString(16),
            positive=compile("clean",clean),negative=compile("conflict",conflict);
        assert(positive.includes(pointer(0))&&!negative.includes(pointer(0)));
        assert(positive.includes(pointer(0x200))&&negative.includes(pointer(0x200)));
        console.log("PASS original FastSet only, late typed literal excludes first atomic window in relocation "+id);
    }
    if(!jvm)continue;
    const r=path.join(tmp,"case"+id+".gba"),out=path.join(tmp,"g"+id),classes=path.join(tmp,"c"+id),probe=path.join(tmp,"Probe.java");
    fs.writeFileSync(r,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),r,"160","--java-dir",out,"--profile",
        path.join(root,"tools/profile-empty.json"),"--no-cartridge"],{stdio:"inherit"});
    fs.unlinkSync(r);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
public class Probe {
    public static void main(String[] args){
        int[] keys={${keys.join(",")},901},expected={${id},${1-id},${id},-1};
        for(int route=1;route<=3;route++)for(int x=0;x<keys.length;x++){
            if(route==3&&x!=0)continue;
            Game g=new Game(new byte[0]);int d=${desc},tiles=${desc+0x100};
            if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
            g.ww(d,4);g.ww(d+4,1);g.ww(d+8,tiles);
            for(int j=0;j<keys.length;j++)g.wh(tiles+2*j,(j<<10)|keys[j]);
            if(route==3)g.beginIndexedTileCopy(${BASE+t+3},-1,1,new String[]{"10"});
            g.R[0]=x;g.R[6]=Math.min(2,route);g.stepFrame(280896);
            int want=route==1?expected[x]:(x==keys.length-1?-1:0);
            if(g.R[0]!=want||g.R[7]!=9||g.rw(d+8)!=tiles)
                throw new AssertionError("mode/variant or miss route="+route+" x="+x+" got "+g.R[0]+" expected="+want);
            if(route>1&&x<keys.length-1){
                int a=${arena};
                if(((g.rh(a)<<16)|g.rh(a+2))!=${BASE+fa}+16*(route==3?1:x&1)||
                    ((g.rh(a+4)<<16)|g.rh(a+6))!=${BASE+t}+12*x)
                    throw new AssertionError("wrong scheduled row or variant lane");
            }
        }
        for(int x=0;x<5;x++){
            Game g=new Game(new byte[0]);int frame=${desc+0x180},marker=${count};
            g.wh(frame+2,65535);g.R[0]=${BASE+t}+(x==3?36:(x==1?12:0));
            g.R[1]=frame;g.R[2]=5;g.R[3]=7;g.R[6]=x==4?4:3;
            if(x==2)g.beginIndexedTileCopy(${BASE+t+3},-1,1,new String[]{"10"});
            if(x>=3){
                try{g.stepFrame(280896);throw new AssertionError("unowned route/address accepted");}
                catch(IllegalStateException failure){
                    if(!failure.getMessage().contains("cartucho no traducida")||g.rb(marker)!=0)throw failure;
                }
            }else{
                g.stepFrame(280896);
                if(g.R[7]!=9||g.rb(marker)!=(x==0?1:2)||g.rh(marker+2)!=5||g.rh(marker+4)!=(x==0?7:6))
                    throw new AssertionError("redraw extent/coordinate variant "+x);
            }
        }
        System.out.println("PASS old mode and sibling plus FFFF restore, one/two redraws, overlay, unowned route/address");
    }
}
`);
    const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin"):"",
        bin=f=>j?path.join(j,f):f,dyn=path.join(root,"java/src/com/gba2apk/game"),
        list=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f));
    execFileSync(bin("javac"),["--release","8","-d",classes,...list(out),...list(dyn),probe],{stdio:"inherit"});
    execFileSync(bin("java"),["-cp",classes,"com.gba2apk.game.Probe"],{stdio:"inherit"});
}
console.log("PASS two relocated tile-transition directories, 48 base, 28 sibling-only and 20 restore-only and 26 reverse-only negative controls, reverse overlay and fallback");
}finally{if(tmp)fs.rmSync(tmp,{recursive:true,force:true});}
