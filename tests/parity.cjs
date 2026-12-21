// Optional independent V8.1 comparison in the original workspace.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {trial,archive,data} = require('../src/index.cjs');
const field = require('../past/conrad_v8/prototype/engine.js')(require('../past/conrad_v8/prototype/packed.json'));
(async()=>{
  const files=archive();
  const run=await trial.start(files);
  const scores=new Map();
  let maxError=0;
  for(const csv of Object.values(files)){
    const rows=data.parse(csv,run.model).later;
    const raw=new Map(csv.trim().split('\n').slice(1).map(s=>[s.split(',').slice(0,2).join(','),s.split(',')]));
    for(const {site,date,base} of rows){
      const key=site+','+date;
      const [,,t,p,e,,,hms]=raw.get(key);
      const round=(x,k)=>Math.floor(Number(x)*k+.5+1e-9)/k;
      const v=field.classify({time:(date+'-'+hms).split(/[-:]/).map(Number),probe:'full',place:'us',
        temp:round(t,10),ph:round(p,100),ec:round(e,10)});
      assert.equal(v.name,'full_dry');
      assert.equal(v.score,base,key);
      scores.set(key,base);
    }
  }
  const csv=fs.readFileSync(require.resolve('../past/conrad_v8/results/agency_predictions.csv'),'utf8').trim().split('\n');
  const head=csv.shift().split(',');
  const checked=new Set();
  for(const line of csv){
    const r=Object.fromEntries(line.split(',').map((s,i)=>[head[i],s]));
    if(r.agency==='LAO') continue;
    const key=r.site_id+','+r.date;
    const error=Math.abs(scores.get(key)-Number(r.us));
    assert(error<1e-6,key+' different from the V8.1 Python full_dry score');
    maxError=Math.max(error,maxError);
    checked.add(key);
  }
  assert.equal(scores.size,1503);
  console.log(scores.size+' exact browser score matches, '+checked.size+' archived Python matches. Maximum Python difference '+maxError+'.');
})();

const pilot=fs.readFileSync(require.resolve('../past/conrad_v8/Pilot.html'),'utf8');
const {schedule,backups}=JSON.parse(pilot.split('id="example">')[1].split('</script>')[0]);
const paired=data.pair(schedule,backups);
assert.equal(paired.matched,118);
assert.equal(paired.repeats,8);
const rivanna=data.parse(paired.csv,{profile:'v81',testFrom:'2025-01-01',unit:'CFU/100ML'});
assert.equal(rivanna.later.length,118);
console.log('V8.1 Pilot historical replay matched 118 visits and removed 8 repeat records.');
