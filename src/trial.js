'use strict';

// In-process replay only. Each simulated participant closes over its own file.
// Real clients can exchange the exact same artifacts without the archive.
function trialRunner(data,protocol,learner) {
  const names = {AZ:'Arizona',FL:'Florida',IN:'Indiana',MN:'Minnesota'};
  const members = Object.keys(names);
  const limits = [20,50,100,null];
  async function start(files,profile='v81',limit=null) {
    if (!limits.includes(limit)) throw Error('Unknown archive training limit.');
    const spec = {name:limit?'Archive'+limit:'Archive',profile,unit:'MPN/100ML',testFrom:'2025-01-01',members,rounds:8};
    let model = await protocol.create(spec,'ca09ca09ca09ca09ca09ca09ca09ca09');
    const clients = members.map(member => {
      const d = data.parse(files[member],model);
      if (limit !== null) {
        const earlier = d.training.length;
        d.training = d.training.slice(-limit);
        d.counts.training = d.training.length;
        d.counts.withheld = earlier-d.training.length;
      }
      return {
        member, counts:d.counts, update:m=>learner.train(m,member,d),
        loss:m=>learner.trainingLoss(d,m.weights),
        report:m=>({member,...learner.evaluate(m,d)})
      };
    });
    const training = clients.reduce((n,c)=>n+c.counts.training,0);
    const history = [];
    function log() {
      history.push({round:model.round, id:model.id,
        loss:clients.reduce((s,c)=>s+c.loss(model),0)/training});
    }
    log();
    async function step() {
      const updates = await Promise.all(clients.map(c=>c.update(model)));
      model = await protocol.merge(model,updates);
      log();
      return model;
    }
    function summary() {
      if (model.round !== model.rounds) throw Error('Complete the run before checking later records.');
      const teams = clients.map(c=>c.report(model));
      return {type:'archive-replay',model:model.id,profile,training,history,teams,totals:learner.summarize(teams)};
    }
    return {step,summary,history,get model(){return model;},counts:clients.map(c=>c.counts)};
  }
  async function budgets(files,profile) {
    const rows = [];
    for (const limit of limits) {
      const run=await start(files,profile,limit);
      while (run.model.round<run.model.rounds) await run.step();
      const result=run.summary();
      rows.push({limit,training:result.training,totals:result.totals,
        teams:result.teams.map(t=>({member:t.member,returning:t.returning,metrics:t.metrics}))});
    }
    return {type:'label-sensitivity',profile,rows};
  }
  return {start,names,members,budgets};
}
if (typeof module !== 'undefined') module.exports = trialRunner;
