"use strict";
// Standalone raw Thumb-1 inputs, not a recognizer. addresses are relative
// to 0x08000200; a CFG adapter must propagate the named function's entry
// token to all reachable paths, including the optional hostile extra entry.
module.exports=[
 {id:"leaf-double-pop",words:[0xb530,0xb082,0x9000,0xb002,0xbc30,0xbc02,0x4708],entry:0,bx:12,want:"entry-link"},
 {id:"wrong-saved-word",words:[0xb530,0xb082,0x9000,0xb001,0xbc30,0xbc02,0x4708],entry:0,bx:12,want:"unknown"},
 {id:"spilled-other-pointer-same-epilogue",words:[0xb401,0xb430,0x46c0,0x46c0,0xbc30,0xbc02,0x4708],entry:0,bx:12,want:"unknown"},
 {id:"overwrite-link-with-word",words:[0xb530,0x9002,0x46c0,0xbc30,0xbc02,0x4708],entry:0,bx:10,want:"unknown"},
 {id:"byte-alias-overwrites-link",words:[0xb530,0xa902,0x7048,0xbc30,0xbc02,0x4708],entry:0,bx:10,want:"unknown"},
 {id:"known-alias-store-other-lane",words:[0xb530,0xa901,0x7048,0xbc30,0xbc02,0x4708],entry:0,bx:10,want:"entry-link"},
 {id:"unknown-pointer-may-alias",words:[0xb530,0x6008,0x46c0,0xbc30,0xbc02,0x4708],entry:0,bx:10,want:"unknown"},
 {id:"simple-join-same-facts",words:[0xb510,0x2800,0xd000,0x2101,0xbc10,0xbc01,0x4700],entry:0,bx:12,want:"entry-link"},
 {id:"join-one-arm-clobbers-lr-word",words:[0xb510,0x2800,0xd000,0x9001,0xbc10,0xbc01,0x4700],entry:0,bx:12,want:"unknown"},
 {id:"trailing-epilogue-also-has-other-entry",words:[0xb510,0x46c0,0xbc10,0xbc01,0x4700],entry:0,extra:[4],bx:8,want:"unknown"},
 {id:"ldr-sp-peek-and-adjust",words:[0xb510,0xb082,0x9803,0xb004,0x4700],entry:0,bx:8,want:"entry-link"},
 {id:"ldr-sp-peek-wrong-slot",words:[0xb510,0xb082,0x9802,0xb004,0x4700],entry:0,bx:8,want:"unknown"},
 {id:"sp-still-unbalanced",words:[0xb510,0x9801,0x4700],entry:0,bx:4,want:"unknown"},
 {id:"plain-single-lr-pop",words:[0xb500,0xbc01,0x4700],entry:0,bx:4,want:"entry-link"},
 {id:"link-restored-before-move",words:[0xb510,0xbc10,0xbc01,0x4601,0x4708],entry:0,bx:8,want:"entry-link"},
 {id:"synthetic-lr-before-push",words:[0x4686,0xb510,0xbc10,0xbc01,0x4700],entry:0,bx:8,want:"unknown"},
 {id:"empty-pop-not-conventional",words:[0xb500,0xbc00,0xbc01,0x4700],entry:0,bx:6,want:"unknown"},
 // Branch-target 0x10 is a known no-write leaf (BX LR). A first-pass
 // verifier may reject both calls; a summary-enabled verifier must
 // recognize only this one, not the alias/clobbering unknown callee.
 {id:"balanced-known-leaf-call",words:[0xb510,0xf000,0xf805,0xbc10,0xbc01,0x4700,0x46c0,0x46c0,0x4770],
  entry:0,bx:10,want:"unknown",withCallSummary:"entry-link"},
 {id:"callee-overwrites-parent-link-via-alias",words:[0xb510,0xa801,0xf000,0xf804,0xbc10,0xbc01,0x4700,0x46c0,0x46c0,0x6001,0x4770],
  entry:0,bx:12,want:"unknown",withCallSummary:"unknown"}
];
