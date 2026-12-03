fn copy(d: u32, s: u32, w: u32) void {
    switch (w) {
        4 => @as(*volatile u32, @ptrFromInt(d)).* = @as(*volatile u32, @ptrFromInt(s)).*,
        2 => @as(*volatile u16, @ptrFromInt(d)).* = @as(*volatile u16, @ptrFromInt(s)).*,
        else => @as(*volatile u8, @ptrFromInt(d)).* = @as(*volatile u8, @ptrFromInt(s)).*,
    }
}
fn width(d: u32, s: u32, n: u32) u32 {
    if (n >= 4 and ((d | s) & 3) == 0) return 4;
    if (n >= 2 and ((d | s) & 1) == 0) return 2;
    return 1;
}
export fn kernel(dst: u32, src: u32, length: u32) void {
    var d = dst;
    var s = src;
    var n = length;
    if (d == s or n == 0) return;
    if (d > s and d - s < n) {
        while (n != 0) {
            const w = width(d + n, s + n, n);
            n -= w;
            copy(d + n, s + n, w);
        }
    } else {
        while (n != 0) {
            const w = width(d, s, n);
            copy(d, s, w);
            d += w;
            s += w;
            n -= w;
        }
    }
}
