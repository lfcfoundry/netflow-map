/* Copyright (c) 2026 LFC Foundry. MIT License. Helper for the zip-open switch check; paths are the ones used on 2026-12-17 (corpus in /tmp/corpus, old reader copy in /tmp/base/unpack.js from git show fadaac4:src/unpack.js). */
const path=require('path');const [,,which,oldP,newP,N='15']=process.argv;const D=require('../driver.js');
const med=a=>{a=a.slice().sort((x,y)=>x-y);return a[Math.floor((a.length-1)/2)]};
(async()=>{const H=await D.open(which,{timeout:600000});console.log('browser: '+H.version);const r={old:[],new:[],oldE:[],newE:[]};
for(let i=0;i<+N;i++)for(const k of (i%2?['new','old']:['old','new'])){await H.goto('file://'+(k==='old'?oldP:newP)+'?x='+i);await new Promise(o=>setTimeout(o,700));
 const v=await H.eval(()=>{const n=performance.getEntriesByType('navigation')[0];return {load:n.loadEventEnd,dcl:n.domContentLoadedEventEnd,resp:n.responseEnd}});
 r[k].push(v.load-v.resp);}
console.log('load event minus response end (ms) old median',med(r.old).toFixed(1),'new median',med(r.new).toFixed(1),'diff',(med(r.new)-med(r.old)).toFixed(1),'ratio',(med(r.new)/med(r.old)).toFixed(2));
console.log('old',r.old.map(x=>x.toFixed(0)).join(' '));console.log('new',r.new.map(x=>x.toFixed(0)).join(' '));await H.close()})();
