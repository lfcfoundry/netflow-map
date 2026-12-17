/* Copyright (c) 2026 LFC Foundry. MIT License. Helper for the zip-open switch check; paths are the ones used on 2026-12-17 (corpus in /tmp/corpus, old reader copy in /tmp/base/unpack.js from git show fadaac4:src/unpack.js). */
const fs=require('fs'),zlib=require('zlib'),Z=require('/home/user/netflow-map/test/zipmake.js');
const sba=zlib.gunzipSync(fs.readFileSync('/home/user/netflow-map/docs/testers/sba-50k.csv.gz'));
console.log('sba csv',sba.length);
const w=(n,b)=>{fs.writeFileSync('/tmp/corpus/'+n,b);console.log(n,b.length)};
w('sba-big.zip',Z.makeZip([{name:'sba.csv',data:sba}]));
const big=Buffer.concat([sba,sba,sba,sba]);w('sba-x4.zip',Z.makeZip([{name:'sba4.csv',data:big}]));
const many=[];for(let i=0;i<600;i++){let s='from,to,value\n';for(let r=0;r<60;r++)s+=`n${i}_${r},m${(i*7+r)%500},${r+i}\n`;many.push({name:`d/f${String(i).padStart(4,'0')}.csv`,data:s});}
w('many-600.zip',Z.makeZip(many));
const rows=[['from','to','amount','date']];for(let r=0;r<120000;r++)rows.push(['a'+(r%900),'b'+((r*13)%1100),r%977+0.5,{d:44000+r%3000}]);
w('sheet-120k.xlsx',Z.makeXlsx([{name:'Flows',rows}]));
const rows2=[['x','y','z']];for(let r=0;r<20000;r++)rows2.push(['p'+r,'q'+(r%300),r]);
w('book-3sheets.xlsx',Z.makeXlsx([{name:'A',rows:rows2},{name:'B',rows:rows2.slice(0,5000)},{name:'C',rows:rows2.slice(0,800)}]));
w('nested.zip',Z.makeZip([{name:'in/a.zip',data:Z.makeZip([{name:'x.csv',data:'a,b\n1,2\n'},{name:'deeper/y.csv',data:'c,d\n3,4\n'}])},{name:'book.xlsx',data:fs.readFileSync('/tmp/corpus/book-3sheets.xlsx')},{name:'n.txt',data:'hello'},{name:'img.png',data:Buffer.from([1,2,3])},{name:'__MACOSX/._a',data:'x'}]));
fs.copyFileSync('/home/user/netflow-map/test/maps/netflow-test-maps.zip','/tmp/corpus/real-test-maps.zip');
