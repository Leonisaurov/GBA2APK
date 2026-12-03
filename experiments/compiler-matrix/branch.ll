; Holdout family: bit predicates select different effects on signed input.
define i32 @kernel(ptr %src, ptr %dst) nounwind {
entry:
  br label %loop
loop:
  %i = phi i32 [ 0, %entry ], [ %next, %join ]
  %sum = phi i32 [ 0, %entry ], [ %total, %join ]
  %a = getelementptr i32, ptr %src, i32 %i
  %b = getelementptr i32, ptr %dst, i32 %i
  %v = load volatile i32, ptr %a, align 4
  %bit = and i32 %v, 1
  %odd = icmp ne i32 %bit, 0
  br i1 %odd, label %mask, label %shift
mask:
  %x = xor i32 %v, 85
  store volatile i32 %x, ptr %b, align 4
  br label %join
shift:
  %y = ashr i32 %v, 2
  store volatile i32 %y, ptr %b, align 4
  br label %join
join:
  %value = phi i32 [ %x, %mask ], [ %y, %shift ]
  %total = xor i32 %sum, %value
  %next = add nuw i32 %i, 1
  %done = icmp eq i32 %next, 4
  br i1 %done, label %end, label %loop
end:
  ret i32 %total
}
