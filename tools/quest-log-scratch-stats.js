"use strict";
const metadata=require("./quest-log-scratch-metadata");
const {discoverConstructor}=require("./script-starter-stats");
const R=0x08000000,H=n=>"0x"+n.toString(16);
function prepare(rom,{entry,name,meta}={},protectedStats=()=>false,protectedEarlier=protectedStats){
    if(meta?.kind!=="quest-log-scratch-metadata"||typeof protectedStats!=="function"||
       typeof protectedEarlier!=="function")return null;
    const known=metadata.prepare(rom,{entry,name},protectedEarlier);
    if(!known||JSON.stringify(meta)!==JSON.stringify(known))return null;
    const create=name.targets[5]&~1,site=create+96,off=site-R;
    if(off<0||off+4>rom.length)return null;
    const a=rom.readUInt16LE(off),b=rom.readUInt16LE(off+2);
    if((a&0xf800)!==0xf000||(b&0xf800)!==0xf800)return null;
    const calc=site+4+((a<<21)>>9)+2*(b&2047);
    const stats=discoverConstructor(rom,{create,calc,species:[known.id],level:1},protectedStats);
    if(!stats||stats.rows.length!==1||stats.rows[0].row!==known.row||!stats.natures||!stats.natureSite)return null;
    const {species,row}=stats.rows[0];
    return {kind:"quest-log-scratch-stats",species,row,party:known.party,outer:known.links.slice(1),...stats};
}
function source(q){
    if(q?.kind!=="quest-log-scratch-stats")return null;
    const saved=q.outer.map((v,i)=>"word(g,"+[144,192,200,208][i]+"+delta,"+H(v)+")").join("&&");
    return [
        "private static boolean word(Game g,int o,int v){return g.copyStackWordAvailable(o)&&g.copyStackWord(o)==v;}",
        "private static boolean context(Game g,int delta){int[] r=g.R;int sp=r[13];",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-212-delta||sp>=0x03000000&&sp<=0x03008000-212-delta)||!g.copyStackWordAvailable(64+delta))return false;",
        "int heap=g.copyStackWord(64+delta);",
        "if((heap&3)!=0||heap<0x02000000||heap>0x02040000-104||!(heap+104<="+H(q.party)+"||heap>="+H(q.party+600)+"))return false;",
        "return (delta!=0||r[5]==heap)&&word(g,68+delta,heap)&&word(g,delta,1)&&r[7]=="+q.species+
            "&&word(g,92+delta,"+H(q.entryLink)+")&&"+saved+";}",
        "private static final int[] STATS={"+q.rows[0].stats.join(",")+"};",
        "private static final int[] LINKS={"+q.links.map(H).join(",")+"};",
        "private static final byte[] NATURE={"+q.natures.flat().map(v=>v===255?-1:v).join(",")+"};",
        "static int stat(Game g,int i){int[] r=g.R;if(i<0||i>=6||!context(g,0))return -1;int p=i==0?r[0]:r[6]+i;",
        "if(p!="+H(q.row)+"+i)return -1;return g.readProvedCartByte(p,STATS[i]);}",
        "static int nature(Game g){int[] r=g.R;int personalityNature=r[4],s=r[5]-1;",
        "if(personalityNature<0||personalityNature>=25||s<0||s>=5||r[14]!=LINKS[s]||!context(g,12))return -1;",
        "int i=5*personalityNature+s,p=r[1];if(p!="+H(q.natureBase)+"+i)return -1;return g.readProvedCartByte(p,NATURE[i]&255);}",
    ].join("\n");
}
function sites(q){
    if(q?.kind!=="quest-log-scratch-stats")return [];
    return [...q.sites.map((site,i)=>({site,reg:0,call:"NativeQuestLogScratchStats.stat(g,"+i+")"})),
        {site:q.natureSite,reg:1,call:"NativeQuestLogScratchStats.nature(g)"}];
}
module.exports={prepare,source,sites};
