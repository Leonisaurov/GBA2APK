typedef void (*callback)(void);
extern callback const pre_begin[],pre_end[],init_begin[],init_end[];
static volatile unsigned *const log=(volatile unsigned *)0x02000100;
static void first(void){log[0]=log[0]*16+2;}
static void second(void){log[0]=log[0]*16+7;}
static void third(void){log[0]=log[0]*16+3;}
static void fourth(void){log[0]=log[0]*16+9;}
__attribute__((used,section(".preinit_array.1"))) static callback const p1=first;
__attribute__((used,section(".preinit_array.2"))) static callback const p2=second;
__attribute__((used,section(".init_array.1"))) static callback const i1=third;
__attribute__((used,section(".init_array.2"))) static callback const i2=fourth;

void run_init(void){
    log[0]=1;log[1]=0;log[2]=0;log[3]=0;
    for(callback const *p=pre_begin;p<pre_end;p++)(*p)();
    log[1]=log[0]; // caller reached only after both callback returns
    for(callback const *p=init_begin;p<init_end;p++)(*p)();
    log[2]=log[0]; // caller reached only after both callback returns
}
