/* Copyright (c) 2026 LFC Foundry. MIT License. Helper for the zip-open switch check; paths are the ones used on 2026-12-17 (corpus in /tmp/corpus, old reader copy in /tmp/base/unpack.js from git show fadaac4:src/unpack.js). */
const fs=require('fs');
global.NFMImport=require('/home/user/netflow-map/src/importers.js');
const O=require('/tmp/base/unpack.js'),N=require('/home/user/netflow-map/vendor/zip-open.js');
const norm=r=>JSON.stringify({f:r.files.map(f=>[f.name,f.path,f.text]),n:r.notes});
const run=async(U,b,n)=>{try{return {ok:norm(await U.expand(new Uint8Array(b),n))}}catch(e){return {err:e.message}}};
(async()=>{let same=0,diffs=[];const files=fs.readdirSync('/tmp/corpus');
for(const f of files){const b=fs.readFileSync('/tmp/corpus/'+f);const a=await run(O,b,f),c=await run(N,b,f);
 const eq=JSON.stringify(a)===JSON.stringify(c);console.log((eq?'SAME ':'DIFF ')+f,a.ok?('ok '+a.ok.length):('err '+a.err));if(!eq)diffs.push(f+'\n old: '+(a.ok||a.err).slice(0,300)+'\n new: '+(c.ok||c.err).slice(0,300));}
// mutations
let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
let bases=['nested.zip','real-test-maps.zip','book-3sheets.xlsx'].map(f=>fs.readFileSync('/tmp/corpus/'+f));
let nm=0,nd=0,mism=[];
for(let i=0;i<400;i++){const b=Buffer.from(bases[i%3]);const k=1+Math.floor(rnd()*4);for(let j=0;j<k;j++)b[Math.floor(rnd()*b.length)]^=1<<Math.floor(rnd()*8);
 const cut=rnd()<0.15?b.subarray(0,Math.floor(rnd()*b.length)):b;
 const a=await run(O,cut,'m.zip'),c=await run(N,cut,'m.zip');nm++;
 const aF=a.ok&&JSON.parse(a.ok).f,cF=c.ok&&JSON.parse(c.ok).f;
 const same=(a.ok&&c.ok)?JSON.stringify(aF)===JSON.stringify(cF):(!a.ok&&!c.ok);
 if(!same){nd++;if(mism.length<6)mism.push(i+': old '+(a.ok?'ok '+aF.length+' files':'err '+a.err.slice(0,80))+' | new '+(c.ok?'ok '+cF.length+' files':'err '+c.err.slice(0,80)));}}
console.log('mutations',nm,'file-result differences',nd);mism.forEach(m=>console.log(' ',m));
console.log(diffs.length?'DIFFS:\n'+diffs.join('\n'):'corpus: all identical (files and notes)');process.exit(0)})();
