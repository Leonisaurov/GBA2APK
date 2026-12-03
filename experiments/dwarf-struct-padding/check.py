"""Compare structure ownership for equal initializers, without a ROM."""
import os
import re
import shutil
import subprocess


def run(args, data=None, fds=()):
    return subprocess.run(args, input=data, pass_fds=fds, check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def compile_variant(explicit):
    # ABI stride and initializer bytes are identical across both fixtures.
    mode = "unsigned char mode;" if explicit else ""
    check = "unsigned char checksum;" if explicit else ""
    init = ", .mode=0, .checksum=0" if explicit else ""
    source = f'''struct Tone {{ unsigned char lo[7]; {mode} unsigned short period;
        unsigned char hi[3]; {check} }};
_Static_assert(sizeof(struct Tone)==14,"stride");
_Static_assert(__builtin_offsetof(struct Tone,period)==8,"period");
const struct Tone tones[2] = {{
    {{.lo={{3,2,7,1,6,5,4}}, .period=0x31a2, .hi={{8,12,11}}{init}}},
    {{.lo={{15,13,12,6,8,9,10}}, .period=0x1796, .hi={{7,6,18}}{init}}}
}};
'''
    asm = run(['gcc', '-m32', '-g', '-gdwarf-4', '-S', '-x', 'c', '-o', '-', '-'], source.encode())
    obj = os.memfd_create('synthetic-dwarf-object')
    data = os.memfd_create('synthetic-dwarf-data')
    try:
        objpath, datapath = (f'/proc/self/fd/{n}' for n in (obj, data))
        run(['as', '--32', '-o', objpath, '-'], asm, (obj,))
        run(['objcopy', '-O', 'binary', '--only-section=.rodata', objpath, datapath], fds=(obj, data))
        debug = run(['readelf', '-wi', objpath], fds=(obj,)).decode()
        symbols = run(['readelf', '-sW', objpath], fds=(obj,)).decode()
        return os.pread(data, os.fstat(data).st_size, 0), debug, symbols
    finally:
        os.close(data)
        os.close(obj)


def fixture_layout(debug):
    # This parser is intentionally limited to these single-struct fixtures.
    record = debug.split('(DW_TAG_structure_type)', 1)[1].split('<2><', 1)[0]
    assert re.search(r'DW_AT_byte_size\s+: 14\b', record), record
    got = []
    for member in re.findall(r'\(DW_TAG_member\)(.*?)(?=\n <[12]><)', debug, re.S):
        name = re.search(r'DW_AT_name\s+: (.*)$', member, re.M).group(1).split(': ')[-1]
        off = int(re.search(r'DW_AT_data_member_location: (\d+)', member).group(1))
        got.append((name, off))
    return got


if __name__ == '__main__':
    required = ('gcc', 'as', 'objcopy', 'readelf')
    missing = [program for program in required if not shutil.which(program)]
    if not hasattr(os, 'memfd_create'):
        missing.append('Linux memfd')
    if missing:
        raise SystemExit('Missing fixture prerequisites: ' + ', '.join(missing))
    padding = compile_variant(False)
    members = compile_variant(True)
    assert len(padding[0]) == 28 and padding[0] == members[0]
    assert fixture_layout(padding[1]) == [('lo', 0), ('period', 8), ('hi', 10)]
    assert fixture_layout(members[1]) == [('lo', 0), ('mode', 7), ('period', 8), ('hi', 10), ('checksum', 13)]
    for image, debug, symbols in (padding, members):
        assert re.search(r'\b28 OBJECT +GLOBAL.*\btones\b', symbols), symbols
        assert re.search(r'DW_AT_upper_bound\s+: 1\b', debug), debug
        for row in (0, 14):
            assert image[row + 7] == image[row + 13] == 0
    print('PASS: identical 28 initializer bytes and ABI stride; DWARF distinguishes +7/+13 ownership')
