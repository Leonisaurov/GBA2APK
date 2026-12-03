typedef unsigned u32;
int kernel(u32 sel, volatile int *p) {
 switch (sel) {
 case 0: p[0] = p[0] + (11); return p[0];
 case 1: p[1] = p[1] + (-33); return p[1];
 case 2: p[2] = p[2] + (78); return p[2];
 case 3: p[3] = p[3] + (12); return p[3];
 case 4: p[4] = p[4] + (-17); return p[4];
 case 5: p[5] = p[5] + (72); return p[5];
 case 6: p[6] = p[6] + (-29); return p[6];
 case 7: p[7] = p[7] + (45); return p[7];
 default: return -241;
 }
}
