#include "gba.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>

#define MODE_USR 0
#define MODE_FIQ 1
#define MODE_IRQ 2
#define MODE_SVC 3
#define MODE_ABT 4
#define MODE_UND 5
#define MODE_SYS 6

static const int mode_banked[7] = { 0,1,2,3,4,5,0 }; /* SYS uses USR bank */

/* CPSR bits */
#define N (1<<31)
#define Z (1<<30)
#define C (1<<29)
#define V (1<<28)
#define I (1<<7)
#define F (1<<6)
#define T (1<<5)

/* Current mode index 0..6 */
static int cur_mode(GBA* g){ return g->mode; }

static uint32_t* banked(GBA* g, int idx){
    /* idx 0..6 for r8-r14 bank; mode maps to bank */
    int m = g->mode;
    if (m == MODE_USR || m == MODE_SYS) m = 0;
    else if (m == MODE_FIQ) m = 1;
    else if (m == MODE_IRQ) m = 2;
    else if (m == MODE_SVC) m = 3;
    else if (m == MODE_ABT) m = 4;
    else if (m == MODE_UND) m = 5;
    return &g->banked_r[m][idx];
}

/* Get register r (0-15) with banking */
uint32_t gba_getreg(GBA* g, int r){
    if (r < 8) return g->R[r];
    if (r == 15) return g->R[15];
    /* r8-r14 banked depending on mode */
    if (g->mode == MODE_USR || g->mode == MODE_SYS) return g->R[r];
    /* FIQ banks r8-r14 all */
    if (g->mode == MODE_FIQ) return *banked(g, r-8);
    /* other modes bank r13,r14 only (r8-r12 shared) */
    if (r >= 8 && r <= 12) return g->R[r];
    return *banked(g, r-8); /* r13,r14 */
}

void gba_setreg(GBA* g, int r, uint32_t v){
    if (r < 8){ g->R[r]=v; return; }
    if (r == 15){ g->R[15]=v; return; }
    if (g->mode == MODE_USR || g->mode == MODE_SYS){ g->R[r]=v; return; }
    if (g->mode == MODE_FIQ){ *banked(g,r-8)=v; return; }
    if (r >= 8 && r <= 12){ g->R[r]=v; return; }
    *banked(g,r-8)=v;
}

static void switch_mode(GBA* g, int newmode){
    if (g->mode == newmode) return;
    /* save current spsr? handled by caller */
    /* bank current r13,r14 (and r8-r12 for fiq) into banked */
    /* For simplicity, swap R[13],R[14] with banked slots */
    int m = g->mode;
    if (m == MODE_USR || m == MODE_SYS) m = 0;
    else if (m == MODE_FIQ) m = 1;
    else if (m == MODE_IRQ) m = 2;
    else if (m == MODE_SVC) m = 3;
    else if (m == MODE_ABT) m = 4;
    else if (m == MODE_UND) m = 5;
    /* save r13,r14 */
    g->banked_r[m][5] = g->R[13];
    g->banked_r[m][6] = g->R[14];
    if (m == 1){ /* fiq: also r8-r12 */
        for (int i=0;i<5;i++) g->banked_r[m][i]=g->R[8+i];
    }
    /* restore new */
    int nm = newmode;
    if (nm == MODE_USR || nm == MODE_SYS) nm = 0;
    else if (nm == MODE_FIQ) nm = 1;
    else if (nm == MODE_IRQ) nm = 2;
    else if (nm == MODE_SVC) nm = 3;
    else if (nm == MODE_ABT) nm = 4;
    else if (nm == MODE_UND) nm = 5;
    g->R[13] = g->banked_r[nm][5];
    g->R[14] = g->banked_r[nm][6];
    if (nm == 1){
        for (int i=0;i<5;i++) g->R[8+i]=g->banked_r[nm][i];
    }
    g->mode = newmode;
}

static void set_cpsr(GBA* g, uint32_t v){
    int newmode = v & 0x1F;
    if (newmode != (g->cpsr & 0x1F)) switch_mode(g, newmode);
    g->cpsr = v;
    g->thumb = (v & T) ? 1 : 0;
}

static int check_cond(GBA* g, int cond){
    int n = (g->cpsr>>31)&1;
    int z = (g->cpsr>>30)&1;
    int c = (g->cpsr>>29)&1;
    int v = (g->cpsr>>28)&1;
    switch(cond){
        case 0: return z;
        case 1: return !z;
        case 2: return c;
        case 3: return !c;
        case 4: return n;
        case 5: return !n;
        case 6: return v;
        case 7: return !v;
        case 8: return c && !z;
        case 9: return !c || z;
        case 10: return n==v;
        case 11: return n!=v;
        case 12: return !z && (n==v);
        case 13: return z || (n!=v);
        case 14: return 1;
        case 15: return 0; /* never (used for unconditional in some) */
    }
    return 0;
}

static void update_flags_nz(GBA* g, uint32_t r){ if (r==0) g->cpsr |= Z; else g->cpsr &= ~Z; if (r & 0x80000000) g->cpsr |= N; else g->cpsr &= ~N; }
static void update_flags_nzcv(GBA* g, uint32_t a, uint32_t b, uint32_t r, int sub){
    update_flags_nz(g,r);
    /* carry */
    if (!sub){
        if (r < a) g->cpsr |= C; else g->cpsr &= ~C; /* a+b overflow */
        /* Actually carry for add: r < a (unsigned wrap) */
    } else {
        if (a >= b) g->cpsr |= C; else g->cpsr &= ~C;
    }
    /* overflow */
    int va = (a>>31)&1, vb=(b>>31)&1, vr=(r>>31)&1;
    int ovf;
    if (!sub) ovf = (va==vb) && (va!=vr);
    else ovf = (va!=vb) && (va!=vr);
    if (ovf) g->cpsr |= V; else g->cpsr &= ~V;
}

/* ---- Memory helpers using gba_read/write ---- */
#define R8(a) gba_read8(g,a)
#define R16(a) gba_read16(g,a)
#define R32(a) gba_read32(g,a)
#define W8(a,v) gba_write8(g,a,v)
#define W16(a,v) gba_write16(g,a,v)
#define W32(a,v) gba_write32(g,a,v)

/* ---- ARM execution ---- */
/* Returns cycles consumed (approx) */
static int exec_arm(GBA* g){
    uint32_t pc = g->R[15];
    uint32_t instr = R32(pc);
    g->R[15] = pc + 4;
    int cond = (instr >> 28) & 0xF;
    if (cond != 14 && !check_cond(g, cond)) {
        /* skipped */
        return 1;
    }
    /* decode */
    /* Data processing */
    if ((instr & 0x0C000000) == 0x00000000) {
        /* Data processing / multiply / misc */
        if ((instr & 0x000000F0) == 0x00000090) {
            /* Multiply / MUL, MLA, UMULL, SMULL, UMLAL, SMLAL */
            int rd = (instr>>16)&0xF;
            int rn = (instr>>12)&0xF;
            int rs = (instr>>8)&0xF;
            int rm = instr & 0xF;
            int S  = (instr>>20)&1;
            int A  = (instr>>21)&1;
            int U  = (instr>>22)&1;
            int L  = (instr>>23)&1; /* long */
            uint32_t m = gba_getreg(g,rm);
            uint32_t s = gba_getreg(g,rs);
            if (!L){
                uint32_t res = m * s;
                if (A) res += gba_getreg(g,rn);
                gba_setreg(g,rd,res);
                if (S){ update_flags_nz(g,res); }
            } else {
                uint64_t acc = ((uint64_t)gba_getreg(g,rn)<<32) | gba_getreg(g,rd);
                uint64_t prod = (uint64_t)m * s;
                if (A) prod += acc;
                gba_setreg(g,rd, (uint32_t)prod);
                gba_setreg(g,rn, (uint32_t)(prod>>32));
                if (S){ /* set N,Z from 64-bit result; C undefined; V unchanged */ if (prod==0) g->cpsr|=Z; else g->cpsr&=~Z; if (prod>>63) g->cpsr|=N; else g->cpsr&=~N; }
            }
            return 1;
        }
        /* Single data swap / BX / CLZ / Q ops — handle BX */
        if ((instr & 0x0FFFFFF0) == 0x012FFF10) {
            /* BX Rm */
            uint32_t rm = gba_getreg(g, instr&0xF);
            if (rm & 1){ g->thumb=1; g->R[15]=rm & ~1; set_cpsr(g, g->cpsr | T); }
            else { g->thumb=0; g->R[15]=rm & ~3; set_cpsr(g, g->cpsr & ~T); }
            return 1;
        }
        if ((instr & 0x0F9000F0) == 0x01000090) {
            /* Single data swap SWP/SWPB */
            int B = (instr>>22)&1;
            int rn = (instr>>16)&0xF;
            int rd = (instr>>12)&0xF;
            int rm = instr & 0xF;
            uint32_t addr = gba_getreg(g,rn);
            uint32_t val = gba_getreg(g,rm);
            uint32_t old;
            if (B){ old = R8(addr); W8(addr, (uint8_t)val); }
            else { old = R32(addr & ~3); W32(addr & ~3, val); }
            gba_setreg(g,rd,old);
            return 1;
        }
        /* Standard data processing */
        {
            int is_imm = (instr>>25)&1;
            int S = (instr>>20)&1;
            int opcode = (instr>>21)&0xF;
            int rn = (instr>>16)&0xF;
            int rd = (instr>>12)&0xF;
            uint32_t op2;
            int carry = (g->cpsr>>29)&1;
            if (is_imm){
                int rotate = (instr>>8)&0xF;
                uint32_t imm = instr & 0xFF;
                imm = (imm >> (rotate*2)) | (imm << (32-rotate*2));
                /* carry from rotate */
                if (rotate) carry = (imm >> 31) & 1;
                op2 = imm;
            } else {
                int shifttype = (instr>>5)&3;
                int shiftby;
                int Rr = (instr>>4)&1;
                uint32_t rmv = gba_getreg(g, instr&0xF);
                if (Rr){
                    shiftby = gba_getreg(g,(instr>>8)&0xF) & 0xFF;
                } else {
                    shiftby = (instr>>7)&0x1F;
                }
                /* compute shift */
                uint32_t res = rmv;
                int c_out = carry;
                if (shiftby == 0 && !Rr){
                    /* no shift */
                } else {
                    switch(shifttype){
                        case 0: /* LSL */
                            if (shiftby==0) { /* no shift */ }
                            else if (shiftby < 32){ c_out=(rmv>>(32-shiftby))&1; res=rmv<<shiftby; }
                            else if (shiftby==32){ c_out=rmv&1; res=0; }
                            else { c_out=0; res=0; }
                            break;
                        case 1: /* LSR */
                            if (shiftby==0 && !Rr){ c_out=(rmv>>31)&1; res=0; }
                            else if (shiftby < 32){ c_out=(rmv>>(shiftby-1))&1; res=rmv>>shiftby; }
                            else if (shiftby==32){ c_out=(rmv>>31)&1; res=0; }
                            else { c_out=0; res=0; }
                            break;
                        case 2: /* ASR */
                            if (shiftby==0 && !Rr){ c_out=(rmv>>31)&1; res = (rmv>>31)?0xFFFFFFFF:0; }
                            else if (shiftby < 32){ c_out=(rmv>>(shiftby-1))&1; res = (int32_t)rmv >> shiftby; }
                            else { c_out=(rmv>>31)&1; res = (rmv>>31)?0xFFFFFFFF:0; }
                            break;
                        case 3: /* ROR / RRX */
                            if (shiftby==0 && !Rr){
                                /* RRX */
                                c_out = rmv & 1;
                                res = (rmv >> 1) | (carry << 31);
                            } else {
                                shiftby &= 31;
                                if (shiftby==0){ c_out=(rmv>>31)&1; /* no change */ }
                                else { c_out=(rmv>>(shiftby-1))&1; res=(rmv>>shiftby)|(rmv<<(32-shiftby)); }
                            }
                            break;
                    }
                }
                op2 = res;
                /* carry update only if S and not immediate? Actually for data proc, carry updated for shifts when S */
                /* We'll set carry after if S */
                if (S) {
                    if (is_imm) { /* carry from rotate already computed above loosely; recompute */
                    } else {
                        /* apply carry from shift */
                        if (shiftby != 0 || Rr || shifttype==3) {
                            if (c_out) g->cpsr |= C; else g->cpsr &= ~C;
                        }
                    }
                }
            }
            /* Now perform operation */
            uint32_t a = (rn==15)? (g->R[15]+4) : gba_getreg(g,rn); /* PC+8 for rn==15? ARM: PC+8 when Rn is PC in data proc? Actually +8 for read */
            /* For PC read in data processing, value is PC+8 (current instr + 8) */
            if (rn == 15) a = pc + 8;
            uint32_t b = op2;
            uint32_t result = 0;
            switch(opcode){
                case 0: result = a & b; break; /* AND */
                case 1: result = a ^ b; break; /* EOR */
                case 2: /* SUB */
                    result = a - b;
                    if (S) update_flags_nzcv(g,a,b,result,1);
                    break;
                case 3: /* RSB */
                    result = b - a;
                    if (S) update_flags_nzcv(g,b,a,result,1);
                    break;
                case 4: /* ADD */
                    result = a + b;
                    if (S) update_flags_nzcv(g,a,b,result,0);
                    break;
                case 5: /* ADC */
                    result = a + b + ((g->cpsr>>29)&1);
                    if (S) update_flags_nzcv(g,a,b,result,0);
                    break;
                case 6: /* SBC */
                    result = a - b - (1-((g->cpsr>>29)&1));
                    if (S) update_flags_nzcv(g,a,b,result,1);
                    break;
                case 7: /* RSC */
                    result = b - a - (1-((g->cpsr>>29)&1));
                    if (S) update_flags_nzcv(g,b,a,result,1);
                    break;
                case 8: /* TST */
                    result = a & b;
                    update_flags_nz(g,result);
                    /* carry already */
                    break;
                case 9: /* TEQ */
                    result = a ^ b;
                    update_flags_nz(g,result);
                    break;
                case 10: /* CMP */
                    result = a - b;
                    update_flags_nzcv(g,a,b,result,1);
                    break;
                case 11: /* CMN */
                    result = a + b;
                    update_flags_nzcv(g,a,b,result,0);
                    break;
                case 12: /* ORR */
                    result = a | b;
                    break;
                case 13: /* MOV */
                    result = b;
                    break;
                case 14: /* BIC */
                    result = a & ~b;
                    break;
                case 15: /* MVN */
                    result = ~b;
                    break;
            }
            if (opcode <= 7 || opcode >= 12) {
                /* write result (except TST/TEQ/CMP/CMN) */
                if (opcode != 8 && opcode != 9 && opcode != 10 && opcode != 11) {
                    if (rd == 15){
                        /* PC write: if S and rd==15, restore CPSR from SPSR (exception return) */
                        if (S){
                            set_cpsr(g, g->spsr);
                        }
                        g->R[15] = result & (g->thumb?~1:~3);
                    } else {
                        gba_setreg(g, rd, result);
                    }
                }
            }
            if (S && (opcode <= 7 || opcode >= 12) && opcode != 8 && opcode != 9 && opcode != 10 && opcode != 11) {
                update_flags_nz(g, result);
                /* carry for logical ops from shift (already handled approx) */
            }
            if (S && opcode <= 3) { /* already updated */ }
            return 1;
        }
    }
    /* Load/Store */
    if ((instr & 0x0C000000) == 0x04000000) {
        /* Single data transfer LDR/STR (immediate/register offset) */
        int is_imm = (instr>>25)&1;
        int P = (instr>>24)&1;
        int U = (instr>>23)&1;
        int B = (instr>>22)&1;
        int W = (instr>>21)&1;
        int L = (instr>>20)&1;
        int rn = (instr>>16)&0xF;
        int rd = (instr>>12)&0xF;
        uint32_t base = (rn==15)? (pc+8) : gba_getreg(g,rn);
        uint32_t offset;
        if (is_imm){
            /* register offset with shift */
            int shifttype = (instr>>5)&3;
            int shiftby = (instr>>7)&0x1F;
            uint32_t rmv = gba_getreg(g, instr&0xF);
            uint32_t res = rmv;
            switch(shifttype){
                case 0: res = rmv << shiftby; break;
                case 1: res = rmv >> shiftby; break;
                case 2: res = (int32_t)rmv >> shiftby; break;
                case 3: if(shiftby) res=(rmv>>shiftby)|(rmv<<(32-shiftby)); break;
            }
            offset = res;
        } else {
            offset = instr & 0xFFF;
        }
        uint32_t addr;
        if (U) addr = base + offset; else addr = base - offset;
        uint32_t effective = addr;
        if (!P){
            /* post-index: addr = base, effective = base +/- offset applied after */
            effective = base;
            /* update base after */
        }
        /* do transfer */
        if (L){
            /* LDR */
            uint32_t val;
            if (B){ val = R8(effective); }
            else {
                if (effective & 3){
                    /* unaligned LDR: rotated */
                    uint32_t a = effective & ~3;
                    uint32_t w = R32(a);
                    int shift = (effective & 3)*8;
                    val = (w >> shift) | (w << (32-shift));
                } else {
                    val = R32(effective);
                }
            }
            if (rd == 15){
                /* PC load: if bit0 set -> thumb */
                if (val & 1){ g->thumb=1; set_cpsr(g,g->cpsr|T); }
                else { g->thumb=0; set_cpsr(g,g->cpsr&~T); }
                g->R[15] = val & (g->thumb?~1:~3);
            } else {
                gba_setreg(g, rd, val);
            }
        } else {
            /* STR */
            uint32_t val = (rd==15)? (pc+12) : gba_getreg(g,rd); /* PC+12 for STR PC? ARM: PC+12 */
            if (B) W8(effective, (uint8_t)val);
            else W32(effective & ~3, val);
        }
        /* writeback */
        if (W || !P){
            gba_setreg(g, rn, addr);
        }
        return 1;
    }
    /* Block data transfer LDM/STM */
    if ((instr & 0x0E000000) == 0x08000000) {
        int P = (instr>>24)&1;
        int U = (instr>>23)&1;
        int S = (instr>>22)&1;
        int W = (instr>>21)&1;
        int L = (instr>>20)&1;
        int rn = (instr>>16)&0xF;
        uint32_t base = gba_getreg(g,rn);
        uint16_t mask = instr & 0xFFFF;
        /* count bits */
        int n = __builtin_popcount(mask);
        /* start address */
        uint32_t addr = base;
        if (!U) addr -= n*4;
        if (P) { if (U) addr += 4; else addr -= 4; } /* pre: adjust first */
        /* Actually standard: pre-index adds offset before first transfer */
        /* Recompute cleanly */
        addr = base;
        if (!U) addr -= n*4;
        if (P){
            if (U) addr += 4; else addr -= 4;
        }
        int first = 1;
        for (int i=0;i<16;i++){
            if (!(mask&(1<<i))) continue;
            if (L){
                uint32_t v = R32(addr);
                if (i==15){
                    if (v&1){g->thumb=1;set_cpsr(g,g->cpsr|T);}else{g->thumb=0;set_cpsr(g,g->cpsr&~T);}
                    g->R[15]=v&(g->thumb?~1:~3);
                } else gba_setreg(g,i,v);
            } else {
                uint32_t v = (i==15)? (pc+12) : gba_getreg(g,i);
                W32(addr, v);
            }
            addr += 4;
        }
        if (W){
            uint32_t newbase = base + (U ? n*4 : -(int)(n*4));
            gba_setreg(g, rn, newbase);
        }
        if (S && L && (mask & 0x8000)){
            /* restore CPSR from SPSR */
            set_cpsr(g, g->spsr);
        }
        return 1;
    }
    /* Branch */
    if ((instr & 0x0E000000) == 0x0A000000) {
        int L = (instr>>24)&1;
        int32_t off = (int32_t)(instr & 0x00FFFFFF) << 2;
        if (off & 0x02000000) off |= 0xFC000000;
        uint32_t target = pc + 8 + off;
        if (L){
            gba_setreg(g, 14, pc+4); /* LR = address of next instruction (pc+4 already advanced) */
            /* Actually LR should be pc+4 (current pc after +4 = instr+4), +4 more? ARM: LR = PC+4 where PC is addr of branch+8? Standard: BL sets LR = address of next instruction = (branch_addr+8). We set R15=pc+4 earlier (pc was branch_addr, now pc+4). So LR = pc+4? Need +4. */
            gba_setreg(g, 14, (pc+4)+4);
        }
        g->R[15] = target & ~3;
        return 1;
    }
    /* Coprocessor / SWI */
    if ((instr & 0x0F000000) == 0x0F000000) {
        /* SWI */
        /* Enter SVC mode */
        g->spsr = g->cpsr;
        switch_mode(g, MODE_SVC);
        set_cpsr(g, (g->cpsr & ~0x1F) | 0x13 | I | F); /* SVC mode, IRQ/FIQ disabled */
        g->R[14] = g->R[15]; /* LR = return address (pc already advanced) */
        /* Actually LR should be pc (current) = branch_addr+4; R15 already +4, so OK approx */
        g->R[15] = 0x00000008; /* SWI vector */
        return 1;
    }
    /* MRS/MSR */
    if ((instr & 0x0FBF0FFF) == 0x010F0000) {
        /* MRS Rd, CPSR */
        int rd = (instr>>12)&0xF;
        gba_setreg(g, rd, g->cpsr);
        return 1;
    }
    if ((instr & 0x0FBF0FFF) == 0x014F0000) {
        /* MRS Rd, SPSR */
        int rd = (instr>>12)&0xF;
        gba_setreg(g, rd, g->spsr);
        return 1;
    }
    if ((instr & 0x0FB0F000) == 0x0120F000) {
        /* MSR CPSR, Rm/imm */
        /* simplified: write low byte (control) and flags if privileged */
        uint32_t val;
        if (instr & (1<<25)){
            int rotate=(instr>>8)&0xF;
            uint32_t imm=instr&0xFF;
            val=(imm>>(rotate*2))|(imm<<(32-rotate*2));
        } else {
            val = gba_getreg(g, instr&0xF);
        }
        int field = (instr>>16)&0xF;
        uint32_t mask = 0;
        if (field & 8) mask |= 0xFF000000; /* flags */
        if (field & 4) mask |= 0x00FF0000;
        if (field & 2) mask |= 0x0000FF00;
        if (field & 1) mask |= 0x000000FF;
        /* only control bits if privileged (always here) */
        uint32_t newcpsr = (g->cpsr & ~mask) | (val & mask);
        /* if changing mode bits, switch */
        set_cpsr(g, newcpsr);
        return 1;
    }
    /* Undefined - halt */
    /* printf("UNDEF ARM %08x at %08x\n", instr, pc); */
    return 1;
}

/* ---- Thumb execution ---- */
static int exec_thumb(GBA* g){
    uint32_t pc = g->R[15] & ~1;
    uint16_t instr = R16(pc);
    g->R[15] = pc + 2;
    /* decode */
    /* Move shifted register */
    if ((instr & 0xE000) == 0x0000) {
        int op = (instr>>13)&3; /* 00:LSL 01:LSR 10:ASR */
        int offset = (instr>>6)&0x1F;
        int rs = (instr>>3)&7;
        int rd = instr & 7;
        uint32_t val = gba_getreg(g, rs); /* r0-r7 */
        /* In thumb, registers are r0-r7 for these (banked? no, thumb uses current mode regs but typically r0-r7) */
        /* Use g->R directly for r0-r7 (they're not banked) */
        val = g->R[rs];
        uint32_t res=val; int carry=(g->cpsr>>29)&1;
        if (op==0){ /* LSL */
            if (offset==0) { res=val; }
            else { carry=(val>>(32-offset))&1; res=val<<offset; }
        } else if (op==1){ /* LSR */
            if (offset==0){ carry=(val>>31)&1; res=0; }
            else { carry=(val>>(offset-1))&1; res=val>>offset; }
        } else { /* ASR */
            if (offset==0){ carry=(val>>31)&1; res=(val>>31)?0xFFFFFFFF:0; }
            else { carry=(val>>(offset-1))&1; res=(int32_t)val>>offset; }
        }
        g->R[rd]=res;
        /* flags */
        if (res==0) g->cpsr|=Z; else g->cpsr&=~Z;
        if (res&0x80000000) g->cpsr|=N; else g->cpsr&=~N;
        if (offset!=0) { if (carry) g->cpsr|=C; else g->cpsr&=~C; }
        return 1;
    }
    /* Add/subtract */
    if ((instr & 0xF800) == 0x1800) {
        int is_imm = (instr>>10)&1;
        int op = (instr>>9)&1; /* 0 add, 1 sub */
        int rn = (instr>>6)&7;
        int rs = (instr>>3)&7;
        int rd = instr & 7;
        uint32_t a = g->R[rn];
        uint32_t b;
        if (is_imm) b = (instr>>6)&7; /* immediate 3-bit? Actually bits 6-8 are immediate (0-7) */
        else b = g->R[rs]; /* wait, need re-decode */
        /* Re-decode properly */
        /* format: 00011 I op Rn/Rs(3) Rs/Rn? Let's use standard:
           1 1 I op (3 bits Rn) (3 bits Rs) (3 bits Rd) ? 
           Actually Thumb add/sub: 0001 1 I op Rn Rs Rd  (I:0=reg,1=imm3)
        */
        /* redo */
        int imm3 = (instr>>6)&7;
        int rns = (instr>>3)&7;
        if (is_imm){ a = g->R[rns]; b = imm3; }
        else { a = g->R[rns]; b = g->R[rs]; } /* hmm rs is bits 0-2? */
        /* Let's just use: rd=bits0-2, rn=bits3-5, rs/imm=bits6-8 */
        rd = instr & 7;
        int r1 = (instr>>3)&7;
        if (is_imm){ a = g->R[r1]; b = (instr>>6)&7; }
        else { a = g->R[r1]; b = g->R[(instr>>6)&7]; }
        uint32_t res;
        if (op){ res = a - b; update_flags_nzcv(g,a,b,res,1); }
        else { res = a + b; update_flags_nzcv(g,a,b,res,0); }
        g->R[rd]=res;
        return 1;
    }
    /* Move/compare/add/subtract immediate */
    if ((instr & 0xE000) == 0x2000) {
        int op = (instr>>13)&3; /* 00:MOV 01:CMP 10:ADD 11:SUB */
        int rd = (instr>>8)&7;
        uint32_t imm = instr & 0xFF;
        if (op==0){ g->R[rd]=imm; update_flags_nz(g,imm); }
        else if (op==1){ uint32_t a=g->R[rd]; uint32_t res=a-imm; update_flags_nzcv(g,a,imm,res,1); }
        else if (op==2){ uint32_t a=g->R[rd]; uint32_t res=a+imm; update_flags_nzcv(g,a,imm,res,0); g->R[rd]=res; }
        else { uint32_t a=g->R[rd]; uint32_t res=a-imm; update_flags_nzcv(g,a,imm,res,1); g->R[rd]=res; }
        return 1;
    }
    /* ALU operations */
    if ((instr & 0xFC00) == 0x4000) {
        int op = (instr>>6)&0xF;
        int rs = (instr>>3)&7;
        int rd = instr & 7;
        uint32_t a = g->R[rd];
        uint32_t b = g->R[rs];
        uint32_t res = 0;
        switch(op){
            case 0: res = a & b; g->R[rd]=res; update_flags_nz(g,res); break;
            case 1: res = a ^ b; g->R[rd]=res; update_flags_nz(g,res); break;
            case 2: /* LSL by register */
                {
                    int s = b & 0xFF;
                    if (s==0){ /* no change, carry unchanged */ }
                    else if (s<32){ int c=(a>>(32-s))&1; if(c)g->cpsr|=C;else g->cpsr&=~C; res=a<<s; }
                    else { if (s==32){ if (a&1) g->cpsr|=C; else g->cpsr&=~C; } else { g->cpsr&=~C; } res=0; }
                    g->R[rd]=res; update_flags_nz(g,res);
                }
                break;
            case 3: /* LSR by register */
                {
                    int s = b & 0xFF;
                    if (s==0){ }
                    else if (s<32){ int c=(a>>(s-1))&1; if(c)g->cpsr|=C;else g->cpsr&=~C; res=a>>s; }
                    else if (s==32){ int c=(a>>31)&1; if(c)g->cpsr|=C;else g->cpsr&=~C; res=0; }
                    else { g->cpsr&=~C; res=0; }
                    g->R[rd]=res; update_flags_nz(g,res);
                }
                break;
            case 4: /* ASR by register */
                {
                    int s = b & 0xFF;
                    if (s==0){ }
                    else if (s<32){ int c=(a>>(s-1))&1; if(c)g->cpsr|=C;else g->cpsr&=~C; res=(int32_t)a>>s; }
                    else { int c=(a>>31)&1; if(c)g->cpsr|=C;else g->cpsr&=~C; res=(a>>31)?0xFFFFFFFF:0; }
                    g->R[rd]=res; update_flags_nz(g,res);
                }
                break;
            case 5: /* ADC */
                res = a + b + ((g->cpsr>>29)&1);
                update_flags_nzcv(g,a,b,res,0);
                g->R[rd]=res;
                break;
            case 6: /* SBC */
                res = a - b - (1-((g->cpsr>>29)&1));
                update_flags_nzcv(g,a,b,res,1);
                g->R[rd]=res;
                break;
            case 7: /* ROR by register */
                {
                    int s = b & 0x1F;
                    if (s==0){ /* no change */ }
                    else { int c=(a>>(s-1))&1; if(c)g->cpsr|=C;else g->cpsr&=~C; res=(a>>s)|(a<<(32-s)); }
                    g->R[rd]=res; update_flags_nz(g,res);
                }
                break;
            case 8: /* TST */
                res = a & b; update_flags_nz(g,res); break;
            case 9: /* NEG */
                res = 0 - b; update_flags_nzcv(g,0,b,res,1); g->R[rd]=res; break;
            case 10: /* CMP */
                res = a - b; update_flags_nzcv(g,a,b,res,1); break;
            case 11: /* CMN */
                res = a + b; update_flags_nzcv(g,a,b,res,0); break;
            case 12: /* ORR */
                res = a | b; g->R[rd]=res; update_flags_nz(g,res); break;
            case 13: /* MUL */
                res = a * b; g->R[rd]=res; update_flags_nz(g,res); /* carry undefined, V cleared */ g->cpsr &= ~(C|V); break;
            case 14: /* BIC */
                res = a & ~b; g->R[rd]=res; update_flags_nz(g,res); break;
            case 15: /* MVN */
                res = ~b; g->R[rd]=res; update_flags_nz(g,res); break;
        }
        return 1;
    }
    /* Hi register operations / BX */
    if ((instr & 0xFC00) == 0x4400) {
        int op = (instr>>8)&3; /* 00:ADD 01:CMP 10:MOV 11:BX */
        int H1 = (instr>>7)&1;
        int H2 = (instr>>6)&1;
        int rs = (instr>>3)&7;
        if (H2) rs += 8;
        int rd = (instr & 7);
        if (H1) rd += 8;
        if (op == 3) { /* BX */
            uint32_t val = g->R[rs]; /* rs includes hi bit */
            /* Actually rs is the register to branch to */
            rs = ((instr>>3)&0xF); /* recompute: bits 3-6 */
            /* Hmm, format: 0100 01 H 1 Rs(3) 000 Rd(3)? Actually BX: 0100 0111 0 Rm(4) 000 */
            /* Let's handle separately */
        }
        /* Re-decode hi-reg properly */
        /* Format: 0100 01 op H1 H2 Rs(3) Rd(3) */
        rd = (instr & 7) | (H1<<3);
        rs = ((instr>>3)&7) | (H2<<3);
        if ((instr & 0xFF00) == 0x4700) {
            /* BX/BLX Rm */
            uint32_t val = g->R[rs];
            if (val & 1){ g->thumb=1; set_cpsr(g,g->cpsr|T); g->R[15]=val&~1; }
            else { g->thumb=0; set_cpsr(g,g->cpsr&~T); g->R[15]=val&~3; }
            return 1;
        }
        if (op==0){ /* ADD */
            g->R[rd] = g->R[rd] + g->R[rs];
            if (rd==15) g->R[15] &= ~1;
        } else if (op==1){ /* CMP */
            uint32_t a=g->R[rd], b=g->R[rs]; uint32_t res=a-b; update_flags_nzcv(g,a,b,res,1);
        } else if (op==2){ /* MOV */
            g->R[rd] = g->R[rs];
            if (rd==15) { g->R[15]&=~1; /* if thumb bit? */ }
        }
        return 1;
    }
    /* PC-relative load */
    if ((instr & 0xF800) == 0x4800) {
        int rd = (instr>>8)&7;
        uint32_t addr = (pc & ~3) + 4 + ((instr & 0xFF)<<2);
        g->R[rd] = R32(addr);
        return 1;
    }
    /* Load/store register offset */
    if ((instr & 0xF200) == 0x5000) {
        int op = (instr>>10)&3; /* 00:STR 01:STRH 10:LDR 11:LDRH/LDRSB/LDRSH */
        int ro = (instr>>6)&7;
        int rb = (instr>>3)&7;
        int rd = instr & 7;
        uint32_t addr = g->R[rb] + g->R[ro];
        if (op==0){ W32(addr & ~3, g->R[rd]); }
        else if (op==1){ W16(addr, (uint16_t)g->R[rd]); }
        else if (op==2){ g->R[rd] = R32(addr & ~3); }
        else {
            int H = (instr>>11)&1;
            int S = (instr>>10)&1;
            if (H==0 && S==0){ /* LDRH */
                g->R[rd] = R16(addr & ~1);
            } else if (H==1 && S==0){ /* LDRSB */
                g->R[rd] = (int8_t)R8(addr);
            } else { /* LDRSH */
                g->R[rd] = (int16_t)R16(addr & ~1);
            }
        }
        return 1;
    }
    /* Load/store immediate offset */
    if ((instr & 0xE000) == 0x6000) {
        int B = (instr>>12)&1; /* 0 word, 1 byte? Actually bit12: 0=STR/LDR word, 1=byte? Let's decode: 0110 0/1 (byte) ... */
        /* Format: 011 L (word/byte) offset(5) Rb(3) Rd(3) */
        int L = (instr>>11)&1;
        int Bflag = (instr>>12)&1; /* 0=word,1=byte? Thumb: 0110 0=STR word, 0111 0=STRB? Actually:
           0110 0 Offset Rb Rd = STR (word)
           0110 1 Offset Rb Rd = LDR (word)
           0111 0 Offset Rb Rd = STRB
           0111 1 Offset Rb Rd = LDRB
        */
        /* Re-decode with bits 11-12 */
        int op2 = (instr>>11)&3; /* 00 STRw, 01 LDRw, 10 STRb, 11 LDRb */
        int offset = (instr>>6)&0x1F;
        int rb = (instr>>3)&7;
        int rd = instr & 7;
        uint32_t addr = g->R[rb] + (offset << ( (op2<2)?2:0 )); /* word offset *4 for word */
        if (op2 < 2) offset <<= 2;
        addr = g->R[rb] + offset;
        if (op2==0){ W32(addr & ~3, g->R[rd]); }
        else if (op2==1){ g->R[rd] = R32(addr & ~3); }
        else if (op2==2){ W8(addr, (uint8_t)g->R[rd]); }
        else { g->R[rd] = R8(addr); }
        return 1;
    }
    /* Load/store halfword immediate */
    if ((instr & 0xF000) == 0x8000) {
        int L = (instr>>11)&1;
        int offset = (instr>>6)&0x1F;
        int rb = (instr>>3)&7;
        int rd = instr & 7;
        uint32_t addr = g->R[rb] + (offset<<1);
        if (L){ g->R[rd] = R16(addr & ~1); }
        else { W16(addr & ~1, (uint16_t)g->R[rd]); }
        return 1;
    }
    /* SP-relative load/store */
    if ((instr & 0xF000) == 0x9000) {
        int L = (instr>>11)&1;
        int rd = (instr>>8)&7;
        uint32_t addr = g->R[13] + ((instr & 0xFF)<<2);
        if (L){ g->R[rd] = R32(addr & ~3); }
        else { W32(addr & ~3, g->R[rd]); }
        return 1;
    }
    /* Load address */
    if ((instr & 0xF000) == 0xA000) {
        int SP = (instr>>11)&1;
        int rd = (instr>>8)&7;
        uint32_t addr;
        if (SP) addr = g->R[13] + ((instr & 0xFF)<<2);
        else addr = (pc & ~3) + 4 + ((instr & 0xFF)<<2);
        g->R[rd] = addr;
        return 1;
    }
    /* Add offset to SP */
    if ((instr & 0xFF00) == 0xB000) {
        int S = (instr>>7)&1;
        uint32_t imm = (instr & 0x7F)<<2;
        if (S) g->R[13] -= imm; else g->R[13] += imm;
        return 1;
    }
    /* Push/Pop */
    if ((instr & 0xF000) == 0xB000 && (instr & 0x0F00) == 0x4000) {
        /* Actually push/pop: 1011 010 (PUSH) / 1011 110 (POP) */
    }
    if ((instr & 0xF600) == 0xB400) {
        int L = (instr>>11)&1; /* 0 push, 1 pop */
        int R = (instr>>8)&1; /* PC/LR */
        uint16_t mask = instr & 0xFF;
        if (!L){ /* PUSH */
            int n = __builtin_popcount(mask) + (R?1:0);
            uint32_t addr = g->R[13] - n*4;
            uint32_t a = addr;
            for (int i=0;i<8;i++) if (mask&(1<<i)){ W32(a, g->R[i]); a+=4; }
            if (R){ W32(a, g->R[14]); a+=4; }
            g->R[13] = addr;
        } else { /* POP */
            uint32_t a = g->R[13];
            for (int i=0;i<8;i++) if (mask&(1<<i)){ g->R[i]=R32(a); a+=4; }
            if (R){ uint32_t v=R32(a); a+=4; if (v&1){g->thumb=1;set_cpsr(g,g->cpsr|T);g->R[15]=v&~1;}else{g->thumb=0;set_cpsr(g,g->cpsr&~T);g->R[15]=v&~3;} }
            g->R[13] = a;
        }
        return 1;
    }
    /* Multiple load/store */
    if ((instr & 0xF000) == 0xC000) {
        int L = (instr>>11)&1;
        int rb = (instr>>8)&7;
        uint16_t mask = instr & 0xFF;
        uint32_t base = g->R[rb];
        uint32_t a = base;
        if (!L){
            for (int i=0;i<8;i++) if (mask&(1<<i)){ W32(a, g->R[i]); a+=4; }
        } else {
            for (int i=0;i<8;i++) if (mask&(1<<i)){ g->R[i]=R32(a); a+=4; }
        }
        /* writeback if rb not in mask */
        if (!(mask & (1<<rb))) g->R[rb] = a; /* actually writeback always? Thumb STM/LDM writeback if Rb not in list */
        return 1;
    }
    /* Conditional branch */
    if ((instr & 0xF000) == 0xD000) {
        int cond = (instr>>8)&0xF;
        if (cond == 14) {
            /* SVC (SWI) in thumb */
            g->spsr = g->cpsr;
            switch_mode(g, MODE_SVC);
            set_cpsr(g, (g->cpsr & ~0x1F) | 0x13 | I | F);
            g->R[14] = g->R[15]; /* LR */
            g->R[15] = 0x00000008;
            return 1;
        }
        if (cond == 15) {
            /* undefined / B? Actually 0xDF is SWI in thumb? 0xDF = SWI */
            /* handled above as cond==14? no. 0xDF -> cond=13? Let's check: instr 0xDF00, (instr>>8)&0xF = 0xF? 0xDF>>8 = 0xD? no. 0xDF00 >>8 = 0xDF. &0xF = 0xF. So cond=15. */
            /* SWI */
            g->spsr = g->cpsr;
            switch_mode(g, MODE_SVC);
            set_cpsr(g, (g->cpsr & ~0x1F) | 0x13 | I | F);
            g->R[14] = g->R[15];
            g->R[15] = 0x00000008;
            return 1;
        }
        if (check_cond(g, cond)){
            int8_t off = (int8_t)(instr & 0xFF);
            g->R[15] += off << 1;
        }
        return 1;
    }
    /* Unconditional branch */
    if ((instr & 0xF800) == 0xE000) {
        int32_t off = (int32_t)(instr & 0x7FF);
        if (off & 0x400) off |= 0xFFFFF800;
        g->R[15] += off << 1;
        return 1;
    }
    /* Long branch with link (BL) - two instructions */
    if ((instr & 0xF000) == 0xF000) {
        /* First instruction: 1111 0 offset_high (sets LR) */
        /* Second: 1111 1 offset_low (branches) */
        /* We need to handle as pair. Simplified: if bit11 of first is 0, it's first half */
        if (!(instr & 0x0800)) {
            /* first half */
            int32_t off = (int32_t)(instr & 0x7FF);
            if (off & 0x400) off |= 0xFFFFF800;
            g->R[14] = g->R[15] + (off << 12);
        } else {
            /* second half */
            int32_t off = (instr & 0x7FF);
            uint32_t target = g->R[14] + (off << 1);
            g->R[14] = (g->R[15] - 2) | 1; /* return address (thumb) */
            g->R[15] = target & ~1;
            /* stay in thumb */
        }
        return 1;
    }
    /* BLX (thumb) - 0100 0111 1 ... handled in hi-reg */
    /* Halfword load/store SP? done */
    /* Undefined - skip */
    return 1;
}

/* ---- gba_create etc ---- */
GBA* gba_create(void){
    GBA* g = calloc(1, sizeof(GBA));
    g->mode = MODE_SYS; /* start in system? Actually BIOS starts in SVC */
    g->mode = MODE_SVC;
    g->cpsr = 0x000000D3; /* SVC mode, IRQ/FIQ disabled */
    g->R[13] = 0x03007F00; /* IWRAM top */
    g->R[15] = 0x00000000; /* BIOS entry */
    /* init banked */
    for (int m=0;m<6;m++) for (int i=0;i<7;i++) g->banked_r[m][i]=0;
    g->banked_spsr[0]=g->cpsr;
    return g;
}
void gba_destroy(GBA* g){ if (g->rom) free(g->rom); free(g); }
void gba_load_rom(GBA* g, const uint8_t* data, uint32_t size){
    if (g->rom) free(g->rom);
    g->rom = malloc(size);
    memcpy(g->rom, data, size);
    g->rom_size = size;
}
void gba_load_bios(GBA* g, const uint8_t* data){ memcpy(g->bios, data, BIOS_SIZE); }
void gba_reset(GBA* g){
    /* reload */
    g->mode = MODE_SVC;
    g->cpsr = 0x000000D3;
    g->thumb = 0;
    g->R[13] = 0x03007F00;
    g->R[15] = 0x00000000;
    g->halted = 0;
    g->ime = 0;
    g->ie = 0;
    g->ifl = 0;
    memset(g->io, 0, sizeof(g->io));
}

/* ---- Frame execution ---- */
void gba_run_frame(GBA* g){
    /* Run ~280896 cycles (one frame at 16.78MHz / 59.73 Hz) */
    int target_cycles = 280896;
    int c = 0;
    while (c < target_cycles) {
        if (g->halted) {
            /* HLE: wait for interrupt */
            if (g->ime && (g->ie & g->ifl)) {
                g->halted = 0;
            } else {
                c += 1;
                continue;
            }
        }
        if (g->thumb) c += exec_thumb(g); else c += exec_arm(g);
        /* handle interrupts after instruction */
        if (g->ime && (g->ie & g->ifl)) {
            /* fire highest priority interrupt */
            uint16_t pending = g->ie & g->ifl;
            int vec = 0x00000000; /* default */
            /* determine vector by priority: VBlank(0), HBlank(1), VCount(2), Timer0..3, Serial, DMA0..3, Keypad, Gamepak */
            /* simplified: if VBlank pending, vector 0x40+... Actually IRQ vector is 0x00000018 for all; handler reads IF */
            g->spsr = g->cpsr;
            switch_mode(g, MODE_IRQ);
            set_cpsr(g, (g->cpsr & ~0x1F) | 0x12 | I); /* IRQ mode, IRQ disabled */
            g->R[14] = g->R[15]; /* LR */
            g->R[15] = 0x00000018;
            g->thumb = 0;
        }
        g->cycles = c;
    }
    /* VBlank: set IF bit 0 */
    g->ifl |= 1;
    g->vcount = 160;
    /* Render frame */
    gba_render(g);
}
void gba_set_keys(GBA* g, uint16_t keys){ g->keys = ~keys; /* GBA: 0=pressed */ 
    g->io[0x130/2] = g->keys; /* KEYINPUT at 0x04000130 */
}
const uint16_t* gba_get_fb(GBA* g){ return g->fb; }
void gba_save(GBA* g, const char* path){ /* TODO */ (void)g;(void)path; }
void gba_load_save(GBA* g, const char* path){ (void)g;(void)path; }

