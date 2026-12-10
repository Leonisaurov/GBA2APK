export fn kernel(sel: u32, words: [*]volatile i32) callconv(.c) i32 {
    switch (sel) {
        0 => return change(words, 0, 11),
        1 => return change(words, 1, -33),
        2 => return change(words, 2, 78),
        3 => return change(words, 3, 12),
        4 => return change(words, 4, -17),
        5 => return change(words, 5, 72),
        6 => return change(words, 6, -29),
        7 => return change(words, 7, 45),
        else => return -241,
    }
}
inline fn change(words: [*]volatile i32, comptime index: usize, comptime delta: i32) i32 {
    words[index] = words[index] +% delta;
    return words[index];
}
