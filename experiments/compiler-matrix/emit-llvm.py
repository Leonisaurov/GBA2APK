"""Compile original LLVM IR to ARMv4T ELF; requires an ARM-enabled libLLVM."""
import ctypes as C
import os
import sys

lib = C.CDLL(sys.argv[1])
ir, output, mode, cpuopt = sys.argv[2:]
P, B, I, S = C.c_void_p, C.c_char_p, C.c_int, C.c_size_t


def api(name, restype, *args):
    fn = getattr(lib, "LLVM" + name)
    fn.restype, fn.argtypes = restype, args
    return fn


for name in ("TargetInfo", "Target", "TargetMC", "AsmPrinter"):
    api("InitializeARM" + name, None)()
ctx = api("ContextCreate", P)()
new_buf = api("CreateMemoryBufferWithMemoryRangeCopy", P, B, S, B)
data = open(ir, "rb").read()
buf = new_buf(data, len(data), os.fsencode(ir))
module, error = P(), B()


def check(rc):
    if rc:
        raise SystemExit(error.value.decode(errors="replace") if error.value else "LLVM error")


check(api("ParseIRInContext", I, P, P, C.POINTER(P), C.POINTER(B))(ctx, buf, C.byref(module), C.byref(error)))
triple = (mode + "v4t-none-eabi").encode()
api("SetTarget", None, P, B)(module, triple)
target = P()
check(api("GetTargetFromTriple", I, B, C.POINTER(P), C.POINTER(B))(triple, C.byref(target), C.byref(error)))
machine = api("CreateTargetMachine", P, P, B, B, B, I, I, I)(target, triple, b"arm7tdmi", b"", int(cpuopt), 1, 0)
if not machine:
    raise SystemExit("cannot create requested ARM7TDMI machine")
layout = api("CreateTargetDataLayout", P, P)(machine)
api("SetModuleDataLayout", None, P, P)(module, layout)
check(api("TargetMachineEmitToFile", I, P, P, B, I, C.POINTER(B))(machine, module, os.fsencode(output), 1, C.byref(error)))
