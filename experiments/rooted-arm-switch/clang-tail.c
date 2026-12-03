#define CASE(N,V) case N: out += N; bias = V; break
void jump(unsigned index, volatile int *out) {
    unsigned bias;
    switch(index) {
        CASE(0,13); CASE(1,29); CASE(2,37); CASE(3,45);
        CASE(4,77); CASE(5,17); CASE(6,53); CASE(7,21);
        default: out[0] = 240; return;
    }
    unsigned old = *out;
    if (old & 1) bias ^= 12;
    *out = (int)(old + bias);
}
