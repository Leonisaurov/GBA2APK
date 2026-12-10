const options = @import("matrix_options");

export fn kernel(src: [*]const volatile u32, dst: [*]volatile u32) callconv(.c) u32 {
    var sum: u32 = 0;
    for (0..4) |i| {
        var value = src[i];
        if (options.branch) {
            if (value & 1 != 0) {
                value ^= 85;
            } else {
                const signed: i32 = @bitCast(value);
                value = @bitCast(signed >> 2);
            }
        }
        dst[i] = value;
        sum ^= value;
    }
    return sum;
}
