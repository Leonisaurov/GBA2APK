"use strict";
// Pure design model: locally authored laws, not evidence from user inputs
// or from the bytes being reconstructed. No ROM or runtime read exists here.
const modulus=1n<<32n, mask=modulus-1n,u=x=>x&mask;
function invertOdd(a){
    let m=modulus,n=u(a),x=0n,y=1n;
    if(!(n&1n))return null;
    while(n){
        const q=m/n;
        [m,n]=[n,m-q*n];[x,y]=[y,x-q*y];
    }
    return u(x);
}
function modelPath(ops,semanticLaw){
    let a=1n,b=0n,result=null,checked=0;
    for(const e of ops){
        if(e.kind==="add"&&typeof e.n==="bigint")b=u(b+e.n);
        else if(e.kind==="multiply"&&typeof e.n==="bigint"){
            a=u(a*e.n);b=u(b*e.n);
        }else if(e.kind==="overwrite"&&typeof e.n==="bigint"){
            a=0n;b=u(e.n);
        }else if(e.kind==="semantic-check"&&semanticLaw.has(e.law)){
            const target=semanticLaw.get(e.law),inv=invertOdd(a);
            if(inv===null)return null;
            const seed=u((target-b)*inv);
            if(result!==null&&result!==seed)return null;
            result=seed;checked++;
        }else return null; // Unknown writes/observations, aliases and unsupported paths.
    }
    return checked===1&&ops.at(-1).kind==="semantic-check"?result:null;
}
exports.deriveClosedFixture=function({paths,domain,localLaws}){
    // Independent fixture domain describes all alternatives, not the
    // convenient paths that happened to be observed during a run.
    if(!domain.size||paths.length!==domain.size)return null;
    const names=new Set();let seed=null;
    for(const {name,ops} of paths){
        if(names.has(name)||!domain.has(name))return null;
        names.add(name);
        const current=modelPath(ops,localLaws);
        if(current===null||seed!==null&&current!==seed)return null;
        seed=current;
    }
    return seed;
};
