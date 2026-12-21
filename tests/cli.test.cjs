'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {read,model,json}=require('../colicast.cjs');
const {protocol}=require('../src/index.cjs');
const root=path.resolve(__dirname,'..');
const run=(...args)=>execFileSync(process.execPath,['colicast.cjs',...args],{cwd:root,encoding:'utf8',stdio:'pipe'});

test('file workflow writes new packets, verifies the final model and refuses accidental overwrites',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'colicast-files-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const file=name=>path.join(folder,name);
  const first=file('start.json'),last=file('final.json');
  const argv=['init','Pilot','regional','MPN/100ML','2025-01-01','1','AZ,IN',first];
  run(...argv);
  const initial=await model(first);
  assert.throws(()=>run(...argv),/EEXIST/);
  assert.deepEqual(await model(first),initial);
  for(const key of initial.members) {
    run('train',first,key,'examples/'+key+'.csv',file(key));
  }
  assert.throws(()=>run('merge',first,last,file('AZ'),file('AZ')),/Duplicate/);
  assert(!fs.existsSync(last));
  run('merge',first,last,file('IN'),file('AZ'));
  const m=await model(last);
  assert.deepEqual(m,await protocol.merge(initial,[json(file('AZ')),json(file('IN'))]));
  assert.match(run('inspect',last),/regional/);
  run('evaluate',last,'examples/AZ.csv',file('report'));
  assert.equal(json(file('report')).metrics.shared.n,233);
  run('scores',last,'examples/AZ.csv',file('scores'));
  assert.equal(read(file('scores')).trim().split('\n').length,234);
  assert.throws(()=>run('train',last,'AZ','examples/AZ.csv',file('extra')),/complete/);
});
