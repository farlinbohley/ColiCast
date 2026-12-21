// Optional shared-archive analysis only. Never use participant files in this script.
// Cluster whole watersheds within team, re-rank each resampled team and compute
// a paired difference per 100 slots. Fixed predictions, no refits.
'use strict';
const {data,learner,trial,archive}=require('../src/index.cjs');
const {model}=require('../colicast.cjs');
const basins=require('../reference/basins.json');
const path=require('node:path');
const seed=261221;
const repetitions=5000;
const contrasts=[['shared','base'],['shared','local'],['personal','baseSite'],['personal','localSite']];
const quantile=(values,p)=>{
  const q=(values.length-1)*p, i=Math.floor(q), f=q-i;
  return values[i]*(1-f)+values[Math.ceil(q)]*f;
};
function teamIndex(rows) {
  const keys=Array.from(new Set(rows.map(r=>basins[r.site]))).sort();
  if (keys.includes(undefined)) throw Error('Missing watershed.');
  const index=new Map(keys.map((v,i)=>[v,i]));
  const cluster=rows.map(r=>index.get(basins[r.site]));
  const sizes=keys.map(()=>0);
  for(const i of cluster) sizes[i]++;
  // Traverse unique scores instead of replicating and re-sorting each row.
  const lists=learner.methods.map(key=>{
    const grouped=new Map();
    rows.forEach((r,i)=>{
      if (!grouped.has(r[key])) grouped.set(r[key],[]);
      grouped.get(r[key]).push([cluster[i],r.y]);
    });
    return [...grouped].sort((a,b)=>b[0]-a[0]).map(pair=>pair[1]);
  });
  function count(draw) {
    const slots=Math.floor(sizes.reduce((n,s,i)=>n+s*draw[i],0)/3);
    const result={slots};
    lists.forEach((ranked,j)=>{
      let total=0,left=slots;
      for(const block of ranked) {
        if(!left) break;
        let size=0,events=0;
        for(const [i,y] of block) {size+=draw[i];events+=y*draw[i];}
        if(!size)continue;
        total+=events*Math.min(1,left/size);left-=Math.min(left,size);
      }
      result[learner.methods[j]]=total;
    });
    return result;
  }
  return {n:keys.length,count};
}
async function compare(profile,files) {
  let state=seed;
  // Reproducible draws for the public statistical replay.
  const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
  const m=await model(path.join(__dirname,'../results',profile,'model-8.json'));
  const groups=trial.members.map(key=>teamIndex(learner.predictions(m,data.parse(files[key],m)).test));
  const draws=contrasts.map(()=>[]);
  let observed;
  for(let r=0;r<=repetitions;r++){
    const results=groups.map(g=>{
      const sample=new Int32Array(g.n);
      if(!r)sample.fill(1);
      else for(let j=0;j<g.n;j++) sample[Math.floor(random()*g.n)]++;
      return g.count(sample);
    });
    const slots=results.reduce((s,x)=>s+x.slots,0);
    const effect=contrasts.map(([a,b])=>100*results.reduce((s,x)=>s+x[a]-x[b],0)/slots);
    if(!r) observed=effect;
    else effect.forEach((v,i)=>draws[i].push(v));
  }
  return {profile,watersheds:groups.reduce((s,g)=>s+g.n,0),differences:contrasts.map(([a,b],i)=>{
    draws[i].sort((a,b)=>a-b);
    return {a,b,per100:observed[i],lower:quantile(draws[i],.025),upper:quantile(draws[i],.975)};
  })};
}
(async()=>{
  const files=archive();
  const results=[];
  for(const p of ['v81','regional']) results.push(await compare(p,files));
  console.log(JSON.stringify({seed,repetitions,results},null,2));
})();
