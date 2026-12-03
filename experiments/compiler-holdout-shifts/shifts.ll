define i32 @kernel(i32 %op,i32 %a,i32 %b) nounwind "no-jump-tables"="true" {
entry:
 switch i32 %op, label %fallback [ i32 0, label %logical
 i32 1, label %arith
 i32 2, label %sign
 i32 3,label %compare ]
logical:
 %ls=and i32 %b,31
 %lr=lshr i32 %a,%ls
 ret i32 %lr
arith:
 %as=and i32 %b,31
 %ar=ashr i32 %a,%as
 ret i32 %ar
sign:
 %tr=trunc i32 %a to i8
 %sr=sext i8 %tr to i32
 ret i32 %sr
compare:
 %s=icmp slt i32 %a,%b
 %c=select i1 %s,i32 4951,i32 9320
 ret i32 %c
fallback:
 %ab=xor i32 %a,%b
 %ar2=xor i32 %ab,255
 ret i32 %ar2
}
