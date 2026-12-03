.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b arm_entry
.space 0xae
.byte 0x96
.org 0xc0
arm_entry:
 mov sp,#0x03000000
 add sp,sp,#0x7000
 mov r4,#0x02000000
 mov r7,r4
.macro call_thumb dest_code
 adr lr, 91f
 ldr r3, =\dest_code+1
 bx r3
91:
.endm
.if MODE == 0
 mov r6,#0
cases:
 mov r5,r6
 call_thumb choose
 str r0,[r7],#4
 add r6,r6,#1
 cmp r6,#5
 bne cases
 mvn r5,#0
 call_thumb choose
 str r0,[r7],#4
 @ Alternate entry at the PC add: legal table selection with live R5.
 mov r5,#2
 call_thumb bias_add
 str r0,[r7],#4
 @ Same load site, but live address is ordinary EWRAM, not the table.
 add r1,r4,#0x200
 ldr r0,=case_three_half
 strh r0,[r1]
 ldr r5,=ram_basis
 call_thumb bias_add
 str r0,[r7],#4
.elseif MODE == 1
 @ Real ROM can read an additional halfword; detached has no such resource.
 mov r5,#8
 call_thumb bias_add
 str r0,[r7],#4
.elseif MODE == 2
 @ A direct entry at the ADD-to-PC cannot borrow the preceding table's targets.
 ldr r5,=rogue_delta
 call_thumb pc_branch
 str r0,[r7],#4
.elseif MODE == 3
 @ Direct entry at LDRH with a valid ROM address, no proof-path prefix.
 ldr r5,=table-2
 call_thumb load_site
 str r0,[r7],#4
.else
 .error "invalid MODE"
.endif
 ldr r0,=0x13572468
 str r0,[r4,#0x100]
done: b done
.ltorg

.thumb
.balign 4
choose:
 cmp r5,#3
 bhi fallback
 movs r2,#19
 nop
 lsls r5,r5,#1
bias_add:
 add r5,pc
load_site:
 ldrh r5,[r5,#4]
 lsls r5,r5,#1
pc_branch:
 add pc,r5
.set pc_origin,pc_branch+4
table:
 .hword (case_zero-pc_origin)/2
 .hword (case_one-pc_origin)/2
 .hword (case_two-pc_origin)/2
 .hword (case_three-pc_origin)/2
 .hword (fallback-pc_origin)/2
case_zero:  movs r0,#41
 bx lr
case_one:   movs r0,#77
 bx lr
case_two:   movs r0,#109
 bx lr
case_three: movs r0,#203
 bx lr
fallback:   movs r0,#240
 bx lr
unknown_case: movs r0,#222
 bx lr
.equ case_three_half,(case_three-pc_origin)/2
.equ ram_basis,0x02000200-((load_site-_start)+0x08000006)
.equ rogue_delta,unknown_case-pc_origin
