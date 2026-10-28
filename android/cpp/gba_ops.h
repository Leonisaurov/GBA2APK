#ifndef GBA_OPS_H
#define GBA_OPS_H

/*
 * gba_ops.h — Núcleo semántico ARM7TDMI (instrucciones de datos, shifter, flags).
 *
 * Centraliza TODA la semántica de la CPU traducida en funciones inline.
 * Tanto el runtime real (gba_runtime.c) como el harness de pruebas usan este
 * mismo código, de modo que las pruebas ejercitan exactamente la semántica
 * que se empaqueta en el APK.
 *
 * La CPU no se emula: estas funciones son los "helpers" a los que llama el
 * C recompilado en lugar de ejecutar un intérprete de instrucciones.
 */

#include <stdint.h>

/* Registros y flags del CPU (definidos en el C recompilado) */
extern uint32_t R[16];
extern uint32_t CPSR;

#define CPSR_N (1u<<31)
#define CPSR_Z (1u<<30)
#define CPSR_C (1u<<29)
#define CPSR_V (1u<<28)
#define CPSR_I (1u<<7)
#define CPSR_F (1u<<6)
#define CPSR_T (1u<<5)
#define CPSR_MODE 0x1Fu

static inline uint32_t gba_ror32(uint32_t v, uint32_t n){
    n &= 31u;
    return n ? ((v >> n) | (v << (32u - n))) : v;
}

/* Contar ceros a la izquierda (CLZ) */
static inline uint32_t gba_clz(uint32_t v){
    uint32_t n = 0;
    if (v == 0) return 32;
    while (!(v & 0x80000000u)){ v <<= 1; n++; }
    return n;
}

/* Barrel shifter: value + carry-out. type: 0=LSL 1=LSR 2=ASR 3=ROR */static inline uint32_t gba_shifter(uint32_t v, uint32_t type, uint32_t amount,
                                   uint32_t c_in, uint32_t* c_out){
    *c_out = c_in;
    if (amount == 0){
        switch (type){
            case 0: return v;                                   /* LSL#0 */
            case 1: *c_out = (v >> 31) & 1u; return 0;          /* LSR#32 */
            case 2: *c_out = (v >> 31) & 1u;                    /* ASR#32 */
                    return (v & 0x80000000u) ? 0xFFFFFFFFu : 0u;
            case 3: *c_out = (v >> 31) & 1u;                    /* RRX */
                    return ((v >> 1) | (c_in << 31));
        }
    } else {
        switch (type){
            case 0: /* LSL */
                if (amount < 32u){ *c_out = (v >> (32u - amount)) & 1u; return v << amount; }
                if (amount == 32u){ *c_out = v & 1u; return 0; }
                *c_out = 0; return 0;
            case 1: /* LSR */
                if (amount < 32u){ *c_out = (v >> (amount - 1u)) & 1u; return v >> amount; }
                if (amount == 32u){ *c_out = (v >> 31) & 1u; return 0; }
                *c_out = 0; return 0;
            case 2: /* ASR */
                if (amount < 32u){ *c_out = (v >> (amount - 1u)) & 1u;
                                   return (uint32_t)((int32_t)v >> amount); }
                *c_out = (v >> 31) & 1u;
                return (v & 0x80000000u) ? 0xFFFFFFFFu : 0u;
            case 3: { /* ROR */
                uint32_t rot = amount & 31u;
                if (rot == 0){ *c_out = (v >> 31) & 1u; return v; }  /* ROR#32 */
                *c_out = (v >> (rot - 1u)) & 1u;
                return gba_ror32(v, rot);
            }
        }
    }
    return v;
}

/* Offset desplazado para LDR/STR (I=1). Usa el barrel shifter con el carry de
 * entrada actual, pero NO modifica flags (es solo cálculo de dirección).
 * type: 0=LSL 1=LSR 2=ASR 3=ROR, amount: 0..31. */
static inline uint32_t gba_shift_off(uint32_t v, uint32_t type, uint32_t amount){
    uint32_t c_out;
    uint32_t c_in = (CPSR & CPSR_C) ? 1u : 0u;
    return gba_shifter(v, type, amount, c_in, &c_out);
}

/* Decodifica operand2 (inmediato rotado o registro desplazado) del propio instr. */
static inline uint32_t gba_op2(uint32_t instr, uint32_t c_in, uint32_t* c_out){    if (instr & (1u << 25)){                       /* I=1: inmediato */
        uint32_t rot = (instr >> 8) & 0xFu;
        uint32_t imm = instr & 0xFFu;
        uint32_t v = gba_ror32(imm, rot * 2u);
        *c_out = (rot != 0u) ? ((v >> 31) & 1u) : c_in;
        return v;
    }
    uint32_t rm       = instr & 0xFu;
    uint32_t type     = (instr >> 5) & 3u;
    uint32_t regshift = (instr >> 4) & 1u;
    uint32_t amount;
    if (regshift){
        /* Desplazamiento POR REGISTRO (ARM7TDMI TRM / GBATEK THUMB.4):
         * amount = R[rs] & 0xFF; si amount == 0 NO se desplaza y el carry
         * queda intacto (a diferencia del inmediato, donde LSR#0 == LSR#32). */
        uint32_t rs = (instr >> 8) & 0xFu;
        amount = R[rs] & 0xFFu;
        if (amount == 0u){ *c_out = c_in; return R[rm]; }
    }
    else         { amount = (instr >> 7) & 0x1Fu; }
    return gba_shifter(R[rm], type, amount, c_in, c_out);
}

/* Evalúa condición ARM (0..15) contra CPSR. Devuelve 1 si se ejecuta. */
static inline int gba_cond(uint32_t cond, uint32_t cpsr){
    int n = (cpsr & CPSR_N) != 0;
    int z = (cpsr & CPSR_Z) != 0;
    int c = (cpsr & CPSR_C) != 0;
    int v = (cpsr & CPSR_V) != 0;
    switch (cond){
        case 0x0: return z;                 /* EQ */
        case 0x1: return !z;                /* NE */
        case 0x2: return c;                 /* CS/HS */
        case 0x3: return !c;                /* CC/LO */
        case 0x4: return n;                 /* MI */
        case 0x5: return !n;                /* PL */
        case 0x6: return v;                 /* VS */
        case 0x7: return !v;                /* VC */
        case 0x8: return c && !z;           /* HI */
        case 0x9: return !c || z;           /* LS */
        case 0xA: return n == v;            /* GE */
        case 0xB: return n != v;            /* LT */
        case 0xC: return !z && n == v;      /* GT */
        case 0xD: return z || n != v;       /* LE */
        default:  return 1;                 /* AL / NV */
    }
}

static inline void gba_set_nz(uint32_t res, uint32_t* cpsr){
    *cpsr &= ~(CPSR_N | CPSR_Z);
    if (res & 0x80000000u) *cpsr |= CPSR_N;
    if (res == 0u)         *cpsr |= CPSR_Z;
}

/* Flags N/Z para resultado de 64 bits (SMLAL/UMLAL/SMULL/UMULL con S):
 * N = bit31 del high; Z = (hi|lo)==0. C y V no las afectan estas ops. */
static inline void gba_set_nz64(uint32_t hi, uint32_t lo, uint32_t* cpsr){
    *cpsr &= ~(CPSR_N | CPSR_Z);
    if (hi & 0x80000000u) *cpsr |= CPSR_N;
    if (((hi | lo) == 0u)) *cpsr |= CPSR_Z;
}

/* Comparación a-b que SETEA flags NZCV, con los operandos ya evaluados como
 * expresión C. Necesaria para CMP de registros altos Thumb (0x4400 grupo),
 * donde un operand puede ser PC (valor de instrucción, no registro).
 * Semántica idéntica a ARM CMP (SUBS con Rd=0). */
static inline void gba_cmpv(uint32_t a, uint32_t b, uint32_t* cpsr){
    uint64_t d = (uint64_t)a - (uint64_t)b;
    uint32_t res = (uint32_t)d;
    gba_set_nz(res, cpsr);
    if ((d >> 32) == 0u) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
    if (((a ^ b) & (a ^ res)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V;
}

/* Data-processing completo. Escribe R[rd] (salvo ops test) y flags si S.
 * Devuelve el resultado (útil si rd==15 u observación). */
static inline uint32_t gba_dp(uint32_t instr, uint32_t* cpsr){
    uint32_t opcode = (instr >> 21) & 0xFu;
    uint32_t S      = (instr >> 20) & 1u;
    uint32_t rn     = (instr >> 16) & 0xFu;
    uint32_t rd     = (instr >> 12) & 0xFu;
    uint32_t c_in   = (*cpsr & CPSR_C) ? 1u : 0u;
    uint32_t c_out;
    uint32_t op2 = gba_op2(instr, c_in, &c_out);
    uint32_t a   = R[rn];
    uint32_t result = 0u;
    int isTest = (opcode >= 8u && opcode <= 11u);
    /* Las ops test (TST/TEQ/CMP/CMN) SIEMPRE setean flags (son las versiones S=1
     * de AND/EOR/SUB/ADD). Las demás solo si S=1. */
    int setf = (S || isTest);
    uint64_t r64;

    switch (opcode){
        case 0x0: result = a & op2; break;                       /* AND */
        case 0x1: result = a ^ op2; break;                       /* EOR */
        case 0x2: r64 = (uint64_t)a - (uint64_t)op2;             /* SUB */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) == 0) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if (((a ^ op2) & (a ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0x3: r64 = (uint64_t)op2 - (uint64_t)a;             /* RSB */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) == 0) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if (((op2 ^ a) & (op2 ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0x4: r64 = (uint64_t)a + (uint64_t)op2;             /* ADD */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) & 1) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if ((~(a ^ op2) & (a ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0x5: r64 = (uint64_t)a + (uint64_t)op2 + c_in;      /* ADC */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) & 1) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if ((~(a ^ op2) & (a ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0x6: r64 = (uint64_t)a - (uint64_t)op2 - (1u - c_in); /* SBC */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) == 0) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if (((a ^ op2) & (a ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0x7: r64 = (uint64_t)op2 - (uint64_t)a - (1u - c_in); /* RSC */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) == 0) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if (((op2 ^ a) & (op2 ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0x8: result = a & op2; break;                       /* TST */
        case 0x9: result = a ^ op2; break;                       /* TEQ */
        case 0xA: r64 = (uint64_t)a - (uint64_t)op2;             /* CMP */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) == 0) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if (((a ^ op2) & (a ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0xB: r64 = (uint64_t)a + (uint64_t)op2;             /* CMN */
                  result = (uint32_t)r64;
                  if (setf){ gba_set_nz(result, cpsr);
                          if ((r64 >> 32) & 1) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
                          if ((~(a ^ op2) & (a ^ result)) >> 31) *cpsr |= CPSR_V; else *cpsr &= ~CPSR_V; }
                  break;
        case 0xC: result = a | op2; break;                       /* ORR */
        case 0xD: result = op2; break;                           /* MOV */
        case 0xE: result = a & ~op2; break;                      /* BIC */
        case 0xF: result = ~op2; break;                          /* MVN */
    }

    if (isTest){
        /* TST/TEQ/CMP/CMN: solo flags. Lógicas usan carry del shifter. */
        if (opcode == 0x8 || opcode == 0x9){
            gba_set_nz(result, cpsr);
            if (c_out) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
        }
        /* CMP/CMN ya setearon flags aritméticos arriba */
        return result;
    }

    R[rd] = result;
    if (S){
        if (opcode == 0x0 || opcode == 0x1 || opcode == 0xC || opcode == 0xD ||
            opcode == 0xE || opcode == 0xF){
            /* lógicas: C = carry del shifter, V sin cambio */
            gba_set_nz(result, cpsr);
            if (c_out) *cpsr |= CPSR_C; else *cpsr &= ~CPSR_C;
        }
        /* aritméticas (2,3,4,5,6,7) ya setearon N,Z,C,V en su case */
    }
    if (rd == 15u){ R[15] = result & ~1u; return result; } /* por si rd=15 */
    return result;
}

#endif /* GBA_OPS_H */
