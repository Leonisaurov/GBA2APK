const mode = @import("mode.zig").value;
const Ctx = extern struct { a: u32, b: u32 };
const Callback = *const fn (*const Ctx, u32) callconv(.c) u32;
const Pair = extern struct { context: *const Ctx, callback: Callback };
comptime {
    if (@sizeOf(Pair) != 8 or @offsetOf(Pair,"callback") != 4 or @sizeOf(Ctx) != 8)
        @compileError("requires the original ARM32 layout");
}
const contexts: [2]Ctx linksection(".ctx") = .{ .{ .a=40, .b=12 }, .{ .a=99, .b=73 } };
fn add(ctx: *const Ctx, step: u32) linksection(".cb") callconv(.c) u32 { return ctx.a +% step; }
fn sub(ctx: *const Ctx, step: u32) linksection(".cb") callconv(.c) u32 { return ctx.b -% step; }
fn escape(ctx: *const Ctx, step: u32) linksection(".cb") callconv(.c) u32 {
    const sink: *volatile usize = @ptrFromInt(0x02000100);
    sink.* = @intFromPtr(ctx);
    return step;
}
fn wrongArgs(step: u32, ctx: *const Ctx) linksection(".cb") callconv(.c) u32 { return ctx.b -% step; }
const cells: [2]Pair linksection(".pairs") = .{
    .{ .context=&contexts[0], .callback=&add },
    .{ .context=if (mode==1) @ptrCast(&contexts[1].b) else &contexts[1],
       .callback=if (mode==2) &escape else if (mode==3) @ptrCast(&wrongArgs) else &sub },
};
export fn consume(slot: u32, step: u32) callconv(.c) u32 {
    if (slot>=cells.len) return 0;
    const cell: *const volatile Pair = &cells[slot];
    const c=cell.context;
    const callback=cell.callback;
    return callback(c,step);
}
