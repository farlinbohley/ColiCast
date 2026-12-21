'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {data,protocol,learner,trial,archive}=require('../src/index.cjs');
const ref=require('../reference/full_dry.json');
const files=archive();
const options={name:'Check',members:['A','B'],rounds:3,profile:'regional',unit:'MPN/100ML',testFrom:'2025-01-01'};
const short=rows=>[data.header,...rows].join('\n')+'\n';
const example='Site,2024-02-29,22.95,7.055,190.75,235,MPN/100ML';
const sample=n=>Array.from({length:n},(_,i)=>example.replace('Site','S'+i).replace('235,',i%3?'235,':'236,'));
const zeros=n=>Array(n).fill(0);
const close=(a,b)=>assert(Math.abs(a-b)<1e-10,a+' vs '+b);

test('strict calendar dates, units, ranges before and after rounding, class boundary and pending labels',()=>{
  const d=data.parse(short([example,example.replace('Site','H').replace('235','235.01'),
    example.replace('2024','2028').replace('235,MPN/100ML',','),
    example.replace('2024-02-29','2025-01-01').replace('235','0'),
    example.replace('Site','bad').replace('190.75','1999.97'),
    example.replace('Site','bad2').replace('190.75','0.99')]),options);
  assert.deepEqual(d.counts,{rows:6,training:2,later:1,pending:1,outside:2,outsideLater:0,outsideElevated:0});
  assert.deepEqual(d.training.map(r=>r.y),[1,0]);
  assert.equal(d.later[0].y,0);assert.equal(d.pending[0].y,null);
  close(d.training[0].x[5],.8); close(d.training[0].x[6],7.06-7.5);
  close(d.training[0].x[7],(Math.log1p(190.8)-Math.log1p(300))/1.25);
  for (const row of [
    example.replace('2024','2023'),example.replace('MPN','CFU'),
    example.replace('235','<235'),example.replace('235','-1'),example.replace('235','Infinity'),
    example.replace('MPN/100ML',''),example.replace('22.95',''),example.replace('Site','=1+2'),
    example.replace('7.055','NaN'),example+',x'
  ]) assert.throws(()=>data.parse(short([row]),options));
  assert.throws(()=>data.parse(short([example,example]),options),/Duplicate/);
  assert.throws(()=>data.parse(short([example]),{...options,profile:'v81'}),/local_time/);
  assert.throws(()=>data.parse(data.timedHeader+'\n'+example+',24:00:00',options),/HH:MM/);
  assert.equal(data.parse('\uFEFF'+short([example]).replaceAll('\n','\r\n'),options).training.length,1);
  assert.equal(data.parse(short([example.replace('MPN','CFU')]),{...options,unit:'CFU/100ML'}).training.length,1);
});
test('the selected date splits history strictly and later labels, missing reports and row order cannot change an update',async()=>{
  const m=await protocol.create(options);
  const d=data.parse(short(sample(20)),m);
  const late=sample(20).map(x=>x.replace('2024-02-29','2025-01-01').replace('22.95','33'));
  const newRows=[...sample(20),...late,example.replace('235,MPN/100ML',',')];
  const update=await learner.train(m,'A',d);
  const alt=data.parse(short(newRows.reverse()),m);
  assert.deepEqual(await learner.train(m,'A',alt),update);
  const flipped=data.parse(short(newRows.map(x=>x.includes('2025')?x.replace(/23[56]/,'8000'):x)),m);
  assert.deepEqual(await learner.train(m,'A',flipped),update);
  const stripY=r=>[r.base,r.local,r.shared,r.personal,r.baseSite,r.localSite];
  assert.deepEqual(learner.predictions(m,alt).test.map(stripY),learner.predictions(m,flipped).test.map(stripY));
  assert.deepEqual(Object.keys(update).sort(),['delta','id','member','n','parent','round','type','version']);
  assert(!JSON.stringify(update).includes('Site'));
  const other=await protocol.create(options);
  await assert.rejects(learner.train(other,'A',d),/Reload/);
  await assert.rejects(learner.train(m,'A',data.parse(short(sample(19)),m)),/20/);
  await assert.rejects(learner.train(m,'A',data.parse(short([example.replace('235,MPN/100ML',',')]),m)),/20/);
});
test('study configuration and model checks reject ambiguous teams, tampering and unknown formats',async()=>{
  for(const change of [{members:['A']},{members:['ABC','abc']},{members:['A','<tag>']},
    {testFrom:'2024-02-30'},{profile:'v81',testFrom:'2024-01-01'},{rounds:0},{rounds:3.2},
    {rounds:51},{unit:'unknown'},{name:'../bad'},{profile:'new'}]) {
    await assert.rejects(protocol.create({...options,...change}));
  }
  const m=await protocol.create(options);
  assert.notEqual(m.id,(await protocol.create(options)).id);
  for(const change of [{id:'x'},{weights:[0]},{weights:Array(8).fill(.001)},
    {testFrom:'2025-02-01'},{unknown:true},{version:8},{members:['B','A']}]) {
    await assert.rejects(protocol.model({...m,...change}));
  }
  assert.throws(()=>protocol.readJSON('x'.repeat(17000)));
  assert.throws(()=>protocol.readJSON('not json'));
});
test('ColiCast starts new studies and resumes original V9 checkpoints with their original IDs',async()=>{
  const current=await trial.start(files,'regional');
  assert.equal(current.model.version,'colicast/9.0');
  const legacy=await protocol.model({...current.model,version:'conrad-field/9.0',
    id:'0962cb2bd4c8321638f6e98c404cb094866ea5602143ec153638371bca4da104'});
  const updates=await Promise.all(legacy.members.map(team=>
    learner.train(legacy,team,data.parse(files[team],legacy))));
  assert(updates.every(u=>u.version===legacy.version));
  await assert.rejects(protocol.validateUpdate(current.model,updates[0]),/version/);
  const resumed=await protocol.merge(legacy,updates);
  assert.equal(resumed.version,legacy.version);
  assert.equal(resumed.id,'24e4f3de7553643417ec8e5286823a3fe0a2d090b5dc5bcf20079eb75749c991');
  assert.deepEqual(resumed.weights,(await current.step()).weights);
});
test('capped aggregation is exact, deterministic, complete and bound to its version',async()=>{
  const m=await protocol.create({...options,rounds:1});
  const a=await protocol.update(m,'A',250,[.5,...zeros(7)]);
  const b=await protocol.update(m,'B',4000,[0,-.5,...zeros(6)]);
  const merged=await protocol.merge(m,[a,b]);
  assert.deepEqual(merged.weights,[.1,-.4,...zeros(6)]);
  assert.deepEqual(await protocol.merge(m,[b,a]),merged);
  assert.equal(merged.parent,m.id);
  assert.equal(m.round,0);
  await assert.rejects(protocol.merge(m,[a]),/Waiting/);
  await assert.rejects(protocol.merge(m,[a,a]),/Duplicate/);
  await assert.rejects(protocol.merge(merged,[a,b]),/stale/);
  await assert.rejects(protocol.update(merged,'A',20,zeros(8)),/complete/);
  const other=await protocol.create({...options,rounds:1});
  await assert.rejects(protocol.merge(other,[a,b]),/parent/);
  for(const change of [{member:'X'},{member:'B'},{n:12},{n:1000000},{n:21.5},{n:'30'},
    {delta:[NaN,...zeros(7)]},{delta:[1e100,...zeros(7)]},{delta:zeros(7)},{delta:zeros(9)},
    {delta:[Infinity,...zeros(7)]},{delta:['0',...zeros(7)]},{id:'0'.repeat(64)},{extra:'private'}]) {
    await assert.rejects(protocol.validateUpdate(m,{...a,...change}));
  }
});
test('saturated client changes are clipped and unseen stations fall back to the shared score',async()=>{
  const m=await protocol.create(options);
  const d=data.parse(short([...sample(50).map(s=>s.replace('235','236').replace('22.95','44').replace('7.055','11')),
    example.replace('Site','Unseen').replace('2024-02-29','2025-03-01'),
    example.replace('Site','S1').replace('2024-02-29','2025-03-01')]),m);
  const u=await learner.train(m,'A',d);
  close(Math.hypot(...u.delta),.5);
  const scores=learner.predictions(m,d).test;
  const known=scores.find(r=>r.site==='S1');
  const unknown=scores.find(r=>r.site==='Unseen');
  assert.equal(unknown.personal,unknown.shared);
  assert(known.personal>known.shared);
  assert.equal(known.shared,unknown.shared);
  const onlyLater=data.parse(short([example.replace('2024-02-29','2025-02-01').replace('235,MPN/100ML',',')]),m);
  assert.equal(learner.evaluate(m,onlyLater).metrics.shared,null);
  assert.match(learner.privateCSV(m,onlyLater),/Site,2025-02-01,,0,/);
});
test('tied ranks share slots within a team and empty sets have no performance score',()=>{
  const r=learner.measure([[.5,1],[.5,0],[.5,0]]);
  close(r.caught,1/3);close(r.falseAlerts,2/3);close(r.missed,2/3);
  assert.equal(learner.measure([[.9,1]]).slots,0);
  assert.equal(learner.measure([]),null);
});
test('V8.1 device backups need exact confirmation. Repeats, missed matches and pending labs are separate',()=>{
  const register='tag,date,local_time,station_id,latitude,longitude,ecoli_per_100ml,ecoli_unit,before_seconds,device_seconds\n';
  const row='L01,2026-05-01,08:30:10,,,,235,MPN/100ML,,\n';
  const entry=[1,'2026-05-01 08:30:10','Combo K=1','Readings only','L01','','','10.1','7.20','88.3',
    ...Array(8).fill(''),'Readings only','',ref.id].join(',');
  const log=ref.deviceHeader+'\n'+entry+'\n';
  const r=data.pair(register+row,[log,log]);
  assert.equal(r.repeats,1);assert.equal(r.matched,1);
  assert.equal(r.csv.split('\n')[1],'L01,2026-05-01,10.1,7.20,88.3,235,MPN/100ML,08:30:10');
  assert.equal(data.pair(register+row.replace('235,MPN/100ML',','),[log]).missing,1);
  assert.equal(data.pair(register+row.replace('08:30:10','08:30:11'),[log]).matched,0);
  assert.throws(()=>data.pair(register+row,[log,log.replace('7.20','7.21')]),/conflicting/);
  assert.throws(()=>data.pair(register+row,[log.replace(ref.id,'mismatch')]),/firmware/);
});
for(const profile of ['v81','regional']) test('archived '+profile+' replay matches coverage, catches and saved coefficients',async()=>{
  const run=await trial.start(files,profile);
  assert.equal(run.counts.reduce((s,a)=>s+a.training,0),6338);
  assert.equal(run.counts.reduce((s,a)=>s+a.later,0),1503);
  assert.equal(run.counts.reduce((s,a)=>s+a.outsideElevated,0),18);
  assert.throws(()=>run.summary());
  for(let i=1;i<=8;i++){
    const next=await run.step();
    const saved=await protocol.model(require('../results/'+profile+'/model-'+i+'.json'));
    next.weights.forEach((w,k)=>close(w,saved.weights[k]));
  }
  const r=run.summary();
  assert.equal(r.totals.shared.high,566);
  assert.equal(r.totals.shared.slots,500);
  assert(run.history.at(-1).loss<run.history[0].loss);
  const counts=profile==='v81'?[209,209,208,259,258,254]:[188.48531930331686,230,250,264.699,290,285];
  learner.methods.forEach((name,i)=>assert(Math.abs(r.totals[name].caught-counts[i])<.001));
  const report=require('../results/'+profile+'/report.json');
  learner.methods.forEach(name=>close(r.totals[name].brier,report.totals[name].brier));
});

test('a participant can validate without any training history and station effects stay inactive',async()=>{
  const csv=readFileSync(require.resolve('../examples/validation.csv'),'utf8');
  const trainingSites=new Set(Object.keys(require('../reference/basins.json')));
  for (const profile of ['v81','regional']) {
    const m=await protocol.model(require('../results/'+profile+'/model-8.json'));
    const d=data.parse(csv,m);
    assert.equal(d.training.length,0);
    assert.equal(d.later.length,1283);
    assert.equal(d.counts.outside,35);
    assert.equal(d.counts.outsideElevated,18);
    assert.equal(new Set(d.later.map(r=>r.site)).size,214);
    assert(d.later.every(r=>!trainingSites.has(r.site)));
    const r=learner.evaluate(m,d);
    assert.equal(r.metrics.local,null);
    assert.equal(r.returning,0);
    assert.equal(r.metrics.shared.caught,profile==='v81'?217:218);
    assert.deepEqual(r.metrics.shared,r.metrics.personal);
  }
});
test('label scarcity replays use the same test set and restrict all training effects',async()=>{
  const r=await trial.start(files,'v81',20);
  for(const c of r.counts) assert.equal(c.training,20);
  const d=data.parse(files.FL,r.model);
  d.training=d.training.slice(-20);
  const u=await learner.train(r.model,'FL',d);
  const next=await r.step();
  assert.equal(next.round,1);
  assert.equal(u.n,20);
  assert.equal(r.counts.reduce((n,c)=>n+c.withheld,0),6258);
  const b=await trial.budgets(files,'regional');
  assert.deepEqual(b.rows.map(r=>r.training),[80,200,400,6338]);
  assert.deepEqual(b.rows.map(r=>r.totals.shared.slots),[500,500,500,500]);
  assert.deepEqual(b.rows.map(r=>r.totals.shared.caught),[212,205,236,250]);
});
