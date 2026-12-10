/* semi_probe.c — sonda para el ABI de semihosting de ARM bajo qemu-system
 * (números de op, modos de SYS_OPEN, semántica de SYS_EXIT). Freestanding.
 *
 * Por qué existe: rom_smoke vuelca el framebuffer por semihosting y había que
 * saber qué canal funciona DE VERDAD en QEMU 11.1 en vez de suponerlo. Resultados
 * medidos (documentados en PROGRESS.md §Limitaciones): SYS_OPEN = -1 en los 12 modos,
 * SYS_WRITE a handle 1/2 = «éxito» con bytes perdidos, SYS_WRITE a handle -1 =
 * VM COLGADA (comes un núcleo), SYS_WRITE0 = ok, SYS_EXIT(0x18,0x20026) = ok.
 *
 * Reproducir:
 *   clang --target=aarch64-linux-android24 -static -nostdlib -ffreestanding -O0 \
 *     -Wl,-Ttext=0x40000800 -Wl,-e,_start -o semi_probe.elf semi_probe.c
 *   qemu-system-aarch64 -machine virt -cpu cortex-a53 -m 256M -nographic \
 *     -chardev file,id=sh,path=c.log -semihosting-config enable=on,chardev=sh \
 *     -kernel semi_probe.elf
 */
typedef unsigned char u8; typedef unsigned int u32; typedef unsigned long u64;

/* Convención ARMv8: x0 = número de op, x1 = argumento (valor o puntero a
 * bloque de palabras). */
__attribute__((noinline)) long sh_call(long op, long arg){
  long ret;
  __asm__ volatile("mov x0, %1\nmov x1, %2\nhlt #0xf000\nmov %0, x0"
    : "=r"(ret) : "r"(op), "r"(arg) : "x0","x1","memory","cc");
  return ret;
}
void w0(const char* s){ sh_call(0x04, (long)s); }
static const char* hx = "0123456789abcdef";
void hexline(const char* tag, long v){
  static char b[40]; int p = 0;
  for (const char* s = tag; *s; ) b[p++] = *s++;
  b[p++] = '0'; b[p++] = 'x';
  for (int i = 60; i >= 0; i -= 4) b[p++] = hx[(v >> i) & 0xF];
  b[p++] = '\n'; b[p] = 0;
  w0(b);
}
void* memset(void* s, int c, u64 n){ u8* p = s; for (u64 i = 0; i < n; i++) p[i] = (u8)c; return s; }

static char namebuf[32];

void compute(void){
  w0("== probe: semihosting ARM bajo qemu-system ==\n");

  /* 1) ¿SYS_OPEN (0x01) crea ficheros? probar los modos 0..11 */
  for (int mode = 0; mode < 12; mode++){
    int p = 0;
    const char* pre = "probe_";
    for (const char* s = pre; *s; ) namebuf[p++] = *s++;
    namebuf[p++] = '0' + (mode / 10); namebuf[p++] = '0' + (mode % 10);
    namebuf[p++] = '.'; namebuf[p++] = 'r'; namebuf[p++] = 'a'; namebuf[p++] = 'w';
    namebuf[p] = 0;
    struct { const char* n; u32 mode; } oa = { namebuf, (u32)mode };
    long h = sh_call(0x01, (long)&oa);
    hexline("open mode ", h);
    if (h >= 0){
      char data[4] = { 'x', 'y', 'z', 0 };
      long blk[3] = { h, (long)data, 3 };
      long r = sh_call(0x05, (long)blk);   /* SYS_WRITE */
      hexline("  write ret ", r);
      sh_call(0x02, h);                    /* SYS_CLOSE */
    }
  }
  w0("== despues del ciclo de open ==\n");

  /* 3) ¿SYS_WRITE sobre los handles preasignados 1 (stdout) y 2 (stderr)?
   *    Si va al chardev, se puede volcar el framebuffer sin SYS_OPEN. */
  { static char pay[16];
    for (int i = 0; i < 16; i++) pay[i] = (char)(0x41 + i);   /* A..P */
    for (long h = 1; h <= 2; h++){
      long blk[3] = { h, (long)pay, 16 };
      long r = sh_call(0x05, (long)blk);
      hexline("write handle ", h);
      hexline("  write ret ", r);
    }
    /* longitud del fichero: SYS_FLEN sobre el handle 1 */
    long fl = sh_call(0x0a, 1);
    hexline("  flen(1)=", fl);
  }
  w0("== antes del exit ==\n");

  /* 4) ¿Qué hace QEMU si se escribe contra un handle INVÁLIDO (el -1 que
   *    devuelve un SYS_OPEN denegado)? Es el caso del vuelco fb.raw. */
  { static char pay2[8] = { 'B', 'A', 'D', 'H', 'A', 'N', 'D', 0 };
    long blk[3] = { -1, (long)pay2, 8 };
    long r = sh_call(0x05, (long)blk);
    hexline("write handle-1 ret ", r);
  }
  w0("vivo-tras-write-handle-m1\n");

  /* 2) SYS_EXIT: 0x16 / 0x18 con valor de razón y con puntero a bloque */
  w0("exit: llamando 0x18 con 0x20026\n");
  sh_call(0x18, 0x20026);
  w0("VIVO-DESPUES-0x18\n");
  sh_call(0x16, 0x20026);
  w0("VIVO-DESPUES-0x16\n");
  { long blk[2] = { 0x20026, 0 }; sh_call(0x18, (long)blk); }
  w0("VIVO-DESPUES-0x18-bloque\n");
  for(;;){}
}

char stksz[1048576] __attribute__((aligned(16), used));
__attribute__((naked, section(".text.start"))) void _start(void){
  __asm__ volatile("adr x0, stksz; add x0, x0, #1048576; mov sp, x0; bl compute; b .");
}
