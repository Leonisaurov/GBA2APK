"use strict";
// Proof-local recognizer for a single straight-line fragment. This never
// reads a ROM, matches a title, installs any initializer or blesses a CFG.
function extract(text) {
    const regs = new Array(16);
    let proof = null;
    const num = Number;
    const rows = text.split("\n").map(s=>s.trim()).filter(Boolean);
    for (const row of rows) {
        if (/^(static void \w+\(Game g\) \{ int\[\] R = g.R;|\})$/.test(row)) continue;
        let m;
        if ((m=/^R\[(\d+)\] = (0x[0-9a-f]+);$/.exec(row))) {
            regs[num(m[1])]={tag:"const",value:num(m[2])}; continue;
        }
        if ((m=/^R\[(\d+)\] = g.ldrh\(\(R\[(\d+)\] \+ (\d+)\)\);$/.exec(row))) {
            const src=regs[num(m[2])];
            regs[num(m[1])]=src?.tag==="const" ? {tag:"raw16",address:src.value+num(m[3])} : undefined;
            continue;
        }
        if ((m=/^g.alu\((\d+),(\d+),(\d+),g.shift\((\d+),(\d+),(\d+),false\),true,false,false\);$/.exec(row))) {
            const [op, rd, rs, shift, amount] = [m[1],m[2],m[4],m[5],m[6]].map(num);
            const s=regs[rs]; let v;
            if(op===15 && shift===0 && amount===0 && s?.tag==="raw16")v={...s,tag:"not16"};
            if(op===13 && shift===0 && amount>0 && s?.tag==="not16")v={...s,tag:"shiftedNot",amount};
            if(op===13 && shift===1 && s?.tag==="shiftedNot" && amount===s.amount)
                v={...s,tag:"activeLowBits",bits:32-amount};
            regs[rd]=v; continue;
        }
        if ((m=/^R\[(\d+)\] = \(int\)g.rb\(\(R\[(\d+)\] \+ (\d+)\)\);$/.exec(row))) {
            const base=regs[num(m[2])];
            regs[num(m[1])]=base?.tag==="const" ? {tag:"field8",address:base.value+num(m[3])} : undefined;
            continue;
        }
        if ((m=/^g.wb\(\(R\[(\d+)\] \+ (\d+)\), \(byte\)R\[(\d+)\]\);$/.exec(row))) {
            const base=regs[num(m[1])], value=regs[num(m[3])];
            const dst=base?.tag==="const" ? base.value+num(m[2]):NaN;
            const key=regs.find(v=>v?.tag==="activeLowBits" && v.address===0x04000130 && v.bits===10);
            const isIwram=a=>a>=0x03000000 && a<=0x03007fff;
            if(key&&value?.tag==="field8"&&isIwram(value.address)&&isIwram(dst)&&
                (value.address&3)===2&&dst===value.address+2) {
                if(proof)return null; // ambiguous ownership
                proof={input:key.address,bits:key.bits,polarity:"active-low",
                    width:16,fieldRead:value.address,counterWrite:dst,domain:"IWRAM"};
            }
            continue;
        }
        return null; // unknown ops, calls or branches: no linear substitution
    }
    return proof;
}
module.exports={extract};
