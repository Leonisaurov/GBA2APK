; Explicitly original, 4-word copy whose width, count and effects are observable.
define i32 @kernel(ptr %src, ptr %dst) nounwind {
entry:
  br label %loop
loop:
  %i = phi i32 [ 0, %entry ], [ %next, %loop ]
  %sum = phi i32 [ 0, %entry ], [ %total, %loop ]
  %a = getelementptr i32, ptr %src, i32 %i
  %b = getelementptr i32, ptr %dst, i32 %i
  %v = load volatile i32, ptr %a, align 4
  store volatile i32 %v, ptr %b, align 4
  %total = xor i32 %sum, %v
  %next = add nuw i32 %i, 1
  %done = icmp eq i32 %next, 4
  br i1 %done, label %end, label %loop
end:
  ret i32 %total
}
