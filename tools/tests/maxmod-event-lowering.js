"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {prepareMaxmodEventLowering:prepare}=require("../maxmod-event-lowering");
const dir=process.argv[2],body=0x08000280,start=0x08000300,entry=start+1,m=(address,value)=>({address,value});
const modules=[{body,patterns:[{start,end:entry+9,rows:[
    {entry,events:[
        {channel:2,mask:15,next:entry+7,fields:{control:m(entry,131),mask:m(entry+1,15),
            note:m(entry+2,49),instrument:m(entry+3,4),volume:m(entry+4,63),
            effect:m(entry+5,3),parameter:m(entry+6,219)}},
        {channel:-1,mask:null,next:entry+8,fields:{control:m(entry+7,0)}}
    ]},
    {entry:entry+8,events:[{channel:-1,mask:null,next:entry+9,fields:{control:m(entry+8,0)}}]},
]}]}];
const ops=[
    [0x030003ac,"control",9,0,2,1,14],[0x030003d4,"mask",1,1,2,0,1],
    [0x030003ec,"note",9,0,2,1,14],[0x03000424,"instrument",9,0,9,0,14],
    [0x03000444,"volume",1,0,9,1,1],[0x03000454,"effect",1,0,9,0,14],
    [0x0300045c,"parameter",1,1,9,0,14],
];
const sites=ops.map(([address,field,pointerReg,delta,destination,writeback,condition])=>
    ({address,field,pointerReg,delta,destination,writeback,condition}));
const args={modules,sites,romLength:2048,bankSlot:0x03004198,bankCountSlot:0x030041a0,bankAddress:0x08000200,moduleCount:9};
assert.equal(prepare({...args,sites:sites.concat(sites[1])}).size,0);
const invalid=JSON.parse(JSON.stringify(modules));invalid[0].patterns[0].rows[0].events[0].fields.parameter.address=entry+7;
assert.equal(prepare({...args,modules:invalid}).size,0);
const plans=prepare(args,dir);assert.equal(plans.size,7);
const funcs=[...plans].map(([at,p],i)=>"static void s"+i+"(Game g){int[] R=g.R;if("+p.guard+"){"+p.assignment+"}else{g.original++;}}").join("\n");
const code=[
'package com.gba2apk.game;',
'import java.util.HashMap;',
'class Program {static boolean NO_CARTRIDGE=true; static int ROM_LENGTH=2048;}',
'class Game {int[] R=new int[16]; boolean ne=true; int original; final HashMap<Integer,Integer> ram=new HashMap<>(); boolean cond(int i){return ne;} int rw(int a){return ram.getOrDefault(a,0);} int rb(int a){return rw(a);}}',
'public final class MaxmodEventProbe {',
funcs,
'static void check(boolean p,String why){if(!p)throw new AssertionError(why);}',
'public static void main(String[] args){',
'final int start=0x08000300,entry=start+1,owner=0x03003030,channels=0x03002000,ch=channels+80;',
'Game g=new Game();g.R[0]=owner;g.R[3]=ch;g.R[5]=8;g.R[6]=channels;g.R[10]=15;',
'g.ram.put(0x03004198,0x08000200);g.ram.put(0x030041a0,9);',
'g.ram.put(owner+20,0x08000280);g.ram.put(owner+32,entry);g.ram.put(owner+36,entry);g.ram.put(ch+1,15);',
'g.R[9]=entry;s0(g);check(g.R[2]==131&&g.R[9]==entry+1,"control postinc");',
'g.R[1]=entry;s1(g);check(g.R[2]==15&&g.R[1]==entry,"mask");',
'g.R[9]=entry+2;s2(g);check(g.R[2]==49&&g.R[9]==entry+3,"note postinc");',
's3(g);check(g.R[9]==4,"aliased read captures old pointer");',
'g.R[1]=entry+4;s4(g);check(g.R[9]==63&&g.R[1]==entry+5,"volume postinc");',
's5(g);check(g.R[9]==3,"effect");s6(g);check(g.R[9]==219,"effect parameter");',
'int miss=g.original;g.R[1]=entry+6;s5(g);check(g.original==++miss,"parameter as effect");',
'g.R[9]=entry+2;g.ram.put(ch+1,7);s2(g);check(g.original==++miss&&g.R[9]==entry+2,"wrong cached mask");',
'g.ram.put(ch+1,15);g.R[5]=2;s2(g);check(g.original==++miss,"live channel limit");g.R[5]=8;',
'g.R[3]=ch+40;s2(g);check(g.original==++miss,"wrong channel");g.R[3]=ch;',
'g.ram.put(owner+36,entry+8);s2(g);check(g.original==++miss,"valid but alternate row");',
'g.ram.put(owner+36,entry);g.ram.put(owner+32,entry+1);s2(g);check(g.original==++miss,"wrong pattern");g.ram.put(owner+32,entry);',
'g.ram.put(owner+20,0x08000284);s2(g);check(g.original==++miss,"other live module");g.ram.put(owner+20,0x08000280);',
'g.ram.put(0x030041a0,8);s2(g);check(g.original==++miss,"wrong bank count");g.ram.put(0x030041a0,9);',
'g.ne=false;g.R[1]=entry+4;s4(g);check(g.original==++miss&&g.R[1]==entry+4,"CC false leaves writeback to original");',
'g.R[9]=entry+9;s0(g);check(g.original==++miss&&g.R[9]==entry+9,"unmapped padding");',
'g.R[9]=entry+7;s0(g);check(g.R[2]==0&&g.R[9]==entry+8,"row terminator");',
'System.out.println("PASS normalized Maxmod actions, original fallback and exact bank/pattern/row/channel guards");}}'
];
fs.writeFileSync(path.join(dir,"MaxmodEventProbe.java"),code.join("\n"));
