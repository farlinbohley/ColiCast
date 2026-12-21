'use strict';

// All functions that see individual visits run on the participant side.
// The coordinator sees only the bounded change produced by train().
function participantTools(protocol) {
  const methods = ['base','local','shared','baseSite','localSite','personal'];
  const sigmoid = z => 1/(1+Math.exp(-z));
  function linear(r,w) {
    let z = r.offset;
    for (let j=0; j<w.length; j++) z += r.x[j]*w[j];
    return z;
  }
  function checkData(m,d) {
    for (const k of ['session','profile','testFrom','unit']) {
      if (m[k] !== d[k]) throw Error('Reload the visits using this study’s model and split.');
    }
  }
  function localChange(rows, start) {
    const w = start.slice();
    for (let step=0; step<4; step++) {
      const g = Array(w.length).fill(0);
      for (const row of rows) {
        const err = sigmoid(linear(row,w)) - row.y;
        for (let j=0; j<w.length; j++) g[j] += row.x[j]*err;
      }
      for (let j=0; j<w.length; j++) w[j] -= .2*(g[j]/rows.length + (j ? .01*w[j] : 0));
    }
    const delta = w.map((v,i)=>v-start[i]);
    const factor = protocol.radius/Math.max(protocol.radius, Math.hypot(...delta));
    return delta.map(v=>v*factor);
  }
  async function train(m,member,d) {
    await protocol.model(m);
    checkData(m,d);
    protocol.canTrain(m,member,d.training.length);
    return protocol.update(m,member,d.training.length,localChange(d.training,m.weights));
  }
  function localOnly(training, m) {
    if (training.length < protocol.minRows) return null;
    let w = m.weights.map(()=>0);
    for (let i=0; i<m.round; i++) {
      const delta = localChange(training,w);
      w = w.map((v,j) => v + delta[j]);
    }
    return w;
  }
  // Conditional MAP offsets. Penalization makes the one-class case finite.
  // Site identity and the fitted intercepts are never included in an update.
  function stationEffects(rows,w) {
    const groups = new Map(), effects = new Map();
    for (const r of rows) {
      if (!groups.has(r.site)) groups.set(r.site,[]);
      groups.get(r.site).push([linear(r,w),r.y]);
    }
    for (const [site,group] of groups) {
      let lo = -24, hi = 24;
      for (let i=0;i<45;i++) {
        const b = (lo+hi)/2;
        let derivative = 3*b;
        for (const [z,y] of group) derivative += sigmoid(z+b)-y;
        if (derivative < 0) lo=b;
        else hi=b;
      }
      effects.set(site,(lo+hi)/2);
    }
    return effects;
  }
  function trainingLoss(d,weights) {
    let total=0;
    for (const r of d.training) {
      const z = linear(r,weights);
      total += Math.max(0,z)-r.y*z+Math.log1p(Math.exp(-Math.abs(z)));
    }
    return total;
  }
  // Rank within a single team, allocating a tied boundary proportionally.
  function measure(pairs) {
    const n = pairs.length;
    if (!n) return null;
    const ranked = pairs.slice().sort((a,b) => b[0]-a[0]);
    const slots = Math.floor(n/3);
    const boundary = slots ? ranked[slots-1][0] : Infinity;
    let ties=0, tiedHigh=0, above=0, high=0, caught=0, error=0;
    for (const [s,y] of pairs) {
      error += (s-y)**2;
      high += y;
      if (s > boundary) { above++; caught+=y; }
      else if (s === boundary) { ties++; tiedHigh+=y; }
    }
    if (ties) caught += (slots-above)*tiedHigh/ties;
    return {n, slots, high, caught, missed:high-caught, falseAlerts:slots-caught, brier:error/n};
  }
  function summarize(reports) {
    const totals = {};
    for (const key of methods) {
      const all = reports.map(r=>r.metrics[key]);
      if (!all.length || all.some(r=>!r)) { totals[key]=null; continue; }
      const sum = {};
      for (const k of ['n','slots','high','caught','missed','falseAlerts']) {
        sum[k] = all.reduce((s,r)=>s+r[k],0);
      }
      sum.brier = all.reduce((s,r)=>s+r.brier*r.n,0)/sum.n;
      totals[key]=sum;
    }
    return totals;
  }
  function predictions(m,d) {
    checkData(m,d);
    const effects = stationEffects(d.training,m.weights);
    const local = localOnly(d.training,m);
    // Additional controls isolate the effect of access to earlier site labels.
    const prior = stationEffects(d.training,m.weights.map(()=>0));
    const localEffects = local && stationEffects(d.training,local);
    function score(r) {
      const z = linear(r,m.weights);
      return {site:r.site,date:r.date,y:r.y, returning:effects.has(r.site),base:r.base,
              local:local ? sigmoid(linear(r,local)) : null,
              baseSite:sigmoid(r.offset+(prior.get(r.site)||0)),
              localSite:local ? sigmoid(linear(r,local)+(localEffects.get(r.site)||0)) : null,
              shared:sigmoid(z), personal:sigmoid(z+(effects.get(r.site)||0))};
    }
    return {test:d.later.map(score), pending:d.pending.filter(r=>r.date>=m.testFrom).map(score)};
  }
  function evaluate(m,d) {
    const {test} = predictions(m,d);
    const metrics = {};
    for (const key of methods) {
      metrics[key] = test.length && test[0][key] !== null ? measure(test.map(r=>[r[key],r.y])) : null;
    }
    return {type:'local-evaluation', model:m.id, round:m.round, profile:m.profile,
      testFrom:m.testFrom, unit:m.unit, counts:d.counts,
      returning:test.filter(r=>r.returning).length, metrics};
  }
  function privateCSV(m,d) {
    const {test,pending} = predictions(m,d);
    const fields = ['site_id','date','label_above_235','returning','baseline','local_only','shared','base_site','local_site','personal','model_id'];
    const rows = [...test,...pending].map(r => [r.site,r.date,r.y,Number(r.returning),r.base,r.local,r.shared,r.baseSite,r.localSite,r.personal,m.id]);
    return [fields,...rows].map(row=>row.join(',')).join('\n')+'\n';
  }
  return {methods,train,trainingLoss,measure,summarize,evaluate,privateCSV,predictions};
}
if (typeof module !== 'undefined') module.exports = participantTools;
