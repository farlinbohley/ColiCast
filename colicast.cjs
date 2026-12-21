#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {data,protocol,learner,trial,archive} = require('./src/index.cjs');
const usage = `ColiCast V9 · research only
  node colicast.cjs demo [v81|regional] [new-output-folder]
  node colicast.cjs budgets v81|regional [REPORT.json]
  node colicast.cjs init NAME v81|regional MPN/100ML|CFU/100ML YYYY-MM-DD ROUNDS A,B,C MODEL.json
  node colicast.cjs train MODEL.json TEAM PRIVATE.csv UPDATE.json
  node colicast.cjs merge MODEL.json NEXT.json UPDATE1.json UPDATE2.json ...
  node colicast.cjs evaluate MODEL.json PRIVATE.csv [REPORT.json]
  node colicast.cjs scores MODEL.json PRIVATE.csv PRIVATE-SCORES.csv
  node colicast.cjs pair REGISTER.csv PRIVATE-PAIRS.csv BACKUP1.csv [BACKUP2.csv ...]
  node colicast.cjs inspect MODEL.json
  node network.cjs help
The date is the first held-out day. Only the model and individual updates are exchanged.
All outputs are new files. Protect private inputs, reports and scores.`;

function read(file, max = 8000000) {
  const info = fs.statSync(file);
  if (!info.isFile() || info.size > max) throw Error('Expected a regular file up to '+max+' bytes.');
  return fs.readFileSync(file,'utf8');
}
const json = file=>protocol.readJSON(read(file,16384));
const model = file=>protocol.model(json(file));
function write(file, object) {
  fs.writeFileSync(file, typeof object === 'string' ? object : JSON.stringify(object,null,2)+'\n',
                   {flag:'wx',mode:0o600});
}
function table(metrics) {
  const fmt = n=>Number(n.toFixed(3));
  console.table(Object.fromEntries(Object.entries(metrics).filter(([,v])=>v).map(([k,v])=>[k,{
    visits:v.n, slots:v.slots, elevated:v.high, caught:fmt(v.caught), missed:fmt(v.missed),
    falseAlerts:fmt(v.falseAlerts), brier:fmt(v.brier)
  }])));
}
async function main([verb,...args]) {
  const expect = (lo,hi=lo)=>{
    if (args.length < lo || args.length > hi) throw Error(usage);
  };
  if (!verb || ['help','-h','--help'].includes(verb)) { console.log(usage); return; }
  if (verb === 'demo') {
    expect(0,2);
    const [profile='v81',folder] = args;
    const run = await trial.start(archive(),profile);
    if (folder) {
      fs.mkdirSync(folder,{mode:0o700});
      write(path.join(folder,'model-0.json'),run.model);
    }
    while (run.model.round < run.model.rounds) {
      const next = await run.step();
      if (folder) write(path.join(folder,'model-'+next.round+'.json'),next);
    }
    const result=run.summary();
    if (folder) write(path.join(folder,'report.json'),result);
    console.log(profile+' · archived simulation · 4 participants · '+result.training+' training visits');
    console.table(result.history.map(x=>({round:x.round,trainingLogLoss:x.loss.toFixed(5)})));
    table(result.totals);
    console.log('One follow-up per three eligible later visits, separately by team. Research comparison only.');
  } else if (verb === 'budgets') {
    expect(1,2);
    const sensitivity = await trial.budgets(archive(),args[0]);
    if (args[1]) write(args[1],sensitivity);
    console.table(sensitivity.rows.map(r=>({perTeam:r.limit??'All',training:r.training,
      ...Object.fromEntries(learner.methods.map(k=>[k,Number(r.totals[k].caught.toFixed(1))]))})));
    console.log('Elevated visits reached at equal capacity. Recent history only. Exploratory replay.');
  } else if (verb === 'init') {
    expect(7);
    const [name, profile, unit, testFrom, rounds, teams, output]=args;
    const m = await protocol.create({name, profile, unit, testFrom, rounds:Number(rounds), members:teams.split(',')});
    write(output,m);
    console.log('Distribute round 0 to '+m.members.join(', ')+'. Model '+m.id);
  } else if (verb === 'train') {
    expect(4);
    const [parent,team,input,output] = args;
    const m = await model(parent);
    const d = data.parse(read(input),m);
    const update = await learner.train(m,team,d);
    write(output,update);
    console.log('Round '+update.round+' · '+team+' · '+update.n+' earlier visits. Only send the update to the coordinator.');
  } else if (verb === 'merge') {
    expect(4,2+protocol.maxMembers);
    const [parent,output,...files] = args;
    const m = await protocol.merge(await model(parent),files.map(json));
    write(output,m);
    console.log('Round '+m.round+'/'+m.rounds+' · '+m.id);
  } else if (verb === 'evaluate' || verb === 'scores') {
    expect(verb === 'scores' ? 3 : 2,3);
    const [parent,input,output] = args;
    const m = await model(parent);
    const d = data.parse(read(input),m);
    if (verb === 'scores') {
      write(output,learner.privateCSV(m,d));
      console.log('Private retrospective data. Keep this file local.');
    } else {
      const report=learner.evaluate(m,d);
      if(output) write(output,report);
      console.log('Local report · '+m.round+'/'+m.rounds+' · '+m.id);
      console.log(report.counts);
      if (report.metrics.shared) table(report.metrics);
      else console.log('No eligible labelled visits on or after '+m.testFrom+'.');
    }
  } else if (verb === 'pair') {
    expect(3,502);
    const [register,output,...files]=args;
    const d=data.pair(read(register,4000000),files.map(f=>read(f,30000)));
    write(output,d.csv);
    console.log(d.matched+' complete pairs of '+d.scheduled+' planned visits, '+d.missing+' missing reports. Keep the CSV private.');
    if (d.issues.trim().split('\n').length > 1) console.log('Review unmatched visits in V8.1 Pilot.');
  } else if (verb === 'inspect') {
    expect(1);
    console.log(await model(args[0]));
  } else throw Error(usage);
}
if (require.main === module) main(process.argv.slice(2)).catch(e=>{
  console.error(e.message); process.exitCode=1;
});
module.exports = {read,write,json,model};
