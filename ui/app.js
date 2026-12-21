(() => {
  const $ = id => document.getElementById(id);
  const put = (id,value) => { $(id).textContent = value; };
  const show = (id,yes=true) => { $(id).hidden = !yes; };
  const format = n => n.toLocaleString('en-US',{maximumFractionDigits:1});
  const button = (id,fn) => $(id).addEventListener('click',fn);
  const change = (id,fn) => $(id).addEventListener('change',fn);
  const icon = id => '<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
  const csvLimit = 8000000;
  const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const profiles = {v81:'V8.1 + shared correction',regional:'Regional'};
  const hints = {
    v81:'U.S. study with all three sensor readings and verified HH:MM:SS times. Use a timed CSV or pair device logs below.',
    regional:'Uses all three readings and the date. Accepts the seven-column Pilot paired CSV without clock times.'
  };
  const visits = visitData(reference, frozenBase, pilotTools);
  const fed = federationProtocol(visits);
  const study = participantTools(fed);
  const trial = trialRunner(visits,fed,study);

  function navigate() {
    const pages = [...document.querySelectorAll('.page')];
    const active = pages.find(p=>'#'+p.id === location.hash) || pages[0];
    pages.forEach(p=>p.hidden=p!==active);
    for (const a of document.querySelectorAll('nav a')) {
      if (a.hash==='#'+active.id) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    }
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange',navigate);
  navigate();

  function save(filename,content) {
    const text = typeof content === 'string' ? content : JSON.stringify(content,null,2)+'\n';
    const type = filename.endsWith('csv')?'text/csv;charset=utf-8':'application/json';
    const url = URL.createObjectURL(new Blob([text],{type}));
    const a = document.createElement('a');
    a.href=url; a.download=filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  function saveModel(m) { save(m.name+'-model-r'+m.round+'-'+m.id.slice(0,8)+'.json',m); }
  async function read(file,max=16384) {
    if (!file) throw Error('Choose a file first.');
    if (file.size>max) throw Error('File too large. Limit '+format(max)+' bytes.');
    return file.text();
  }
  const loadModel = async input => fed.model(fed.readJSON(await read($(input).files[0])));
  function error(id,e) {
    put(id,e ? e.message || String(e) : '');
    show(id,!!e);
  }
  function create(tag,text,parent) {
    const el=document.createElement(tag);
    el.textContent=text;
    parent.append(el);
    return el;
  }
  function describe(el,m) {
    el.replaceChildren();
    create('strong',m.name+' · Round '+m.round+' of '+m.rounds,el);
    create('div',profiles[m.profile]+' · '+m.unit,el);
    create('div','Training before '+m.testFrom,el);
    const details=create('details','',el);
    create('summary','Check model ID',details);
    create('code',m.id,details);
  }
  function table(parent,headings,rows,highlight=-1) {
    const wrap = create('div','',parent);
    wrap.className='scroll'; wrap.tabIndex=0;
    const t = create('table','',wrap);
    const h=t.createTHead().insertRow();
    headings.forEach(title=>create('th',title,h));
    const body=t.createTBody();
    rows.forEach((values,i)=>{
      const tr=body.insertRow();
      if (i === highlight) tr.className='highlight';
      values.forEach(v=>{tr.insertCell().textContent=v;});
    });
  }

  function comparison(el,m,metrics,teams,counts,returning) {
    el.replaceChildren();
    const shared=metrics.shared;
    if (!shared) {
      create('p','No eligible later visits with lab reports. Add independent reports to evaluate this model.',el);
      return;
    }
    const hasSites=teams || returning>0;
    const base = m.profile==='v81' ? 'V8.1' : 'Flat score';
    const names={base,local:'Local only',shared:'Federated',baseSite:base+' + site',localSite:'Local + site',personal:'Federated + site'};
    if (shared.slots) {
      const lead=create('div','',el); lead.className='takeaway';
      create('strong',format(shared.caught)+' / '+format(shared.high),lead);
      const compare = metrics.local ? ' Local training alone caught '+format(metrics.local.caught)+'.' : '';
      create('p','Elevated results caught by the shared model with '+format(shared.slots)+' follow-ups.'+
        compare+(hasSites?' With local station history, the shared model caught '+format(metrics.personal.caught)+'.':' No station adjustment was possible.'),lead);
    }
    const rows = study.methods.filter(k=>metrics[k] && (hasSites || ['base','local','shared'].includes(k))).map(k=>{
      const r=metrics[k];
      return [names[k],format(r.caught),format(r.missed),format(r.falseAlerts),r.brier.toFixed(3)];
    });
    table(el,['Model','Caught','Missed','False alerts','Brier ↓'],rows,rows.findIndex(row=>row[0]==='Federated'));
    const note = create('p','Each team gets one follow-up per three eligible test visits, rounded down. Ties share slots. Lower Brier scores mean smaller squared errors. Site adjustments use only earlier reports from that station.',el);
    note.className='small';
    if (teams) {
      const detail = create('details','',el);
      create('summary','Compare all four teams',detail);
      table(detail,['Team','Slots',base,'Local','Federated','Federated + site'], teams.map(t=>
        [trial.names[t.member],t.metrics.shared.slots,...['base','local','shared','personal'].map(k=>format(t.metrics[k].caught))]));
      const n=teams.reduce((s,t)=>s+t.returning,0);
      create('p',format(n)+' test visits had earlier site history. The rest used no site adjustment. The later period excludes 74 out-of-range visits including 18 elevated reports.',detail);
    } else {
      create('p',format(shared.n)+' later visits compared. '+format(counts.outsideLater)+' later visits excluded by instrument range, including '+format(counts.outsideElevated)+' elevated reports.',el).className='small';
    }
    create('p','This retrospective exercise cannot set a field threshold.'+(hasSites?' A site adjustment can help even without sharing. Compare the rows with the same history.':''),el);
  }

  // Fixed diagram labels are derived exclusively from the four public files.
  function network(run) {
    const small=matchMedia('(max-width:600px)').matches;
    const w=small?518:680;
    const h=small?330:288;
    $('map').setAttribute('viewBox',[(680-w)/2,(288-h)/2,w,h].join(' '));
    const contours=[];
    for (let i=0;i<27;i++) {
      const a=i*8;
      contours.push('<path d="M-140 '+(170+a)+' C 140 '+(155+a*1.25)+' 89 '+(471-a*.6)+' 320 '+(425-a)+' S 581 '+(375-a)+' 842 '+(490-a)+'" fill="none" stroke="#479b95" stroke-opacity=".19" stroke-width=".85"/>');
      contours.push('<path d="M-110 '+(58-a)+' C 230 '+(-80-a*.45)+' 257 '+(147-a*1.2)+' 520 '+(37-a)+' S 691 '+(196-a)+' 895 '+(80-a)+'" fill="none" stroke="#54a39b" stroke-opacity=".15" stroke-width=".85"/>');
    }
    $('contours').innerHTML=contours.join('');
    const links=[],teams=[];
    trial.members.forEach((id,i)=>{
      const l=i%2===0, top=i<2, side=l?-1:1;
      const x=340+side*(small?172:216),y=144+(top?-1:1)*(small?101:78);
      const width=small?161:176;
      const d='M'+x+' '+y+' C '+(340+side*80)+' '+y+' '+(340+side*120)+' 144 340 144';
      links.push('<path class="track" d="'+d+'"/>');
      const a=x-width/2;
      teams.push('<g transform="translate('+a+','+(y-36)+')"><rect width="'+width+'" height="72" rx="13" class="team"/>'+
        '<circle class="marker" cx="30" cy="36" r="19"/><text class="code" x="30" y="41" text-anchor="middle">'+id+'</text>'+
        '<text class="state" x="58" y="31">'+trial.names[id]+'</text><text class="count" x="58" y="53">'+format(run.counts[i].training)+' visits</text></g>');
    });
    $('links').innerHTML=links.join('');
    $('stations').innerHTML=teams.join('');
  }
  function plot(history) {
    const points=history.map(v=>v.loss), value=points.at(-1);
    const top=Math.ceil(Math.max(.70,...points)*100)/100;
    const bottom=Math.floor(Math.min(.62,...points)*100)/100;
    const x=i=>48+59*i, y=n=>12+122*(top-n)/(top-bottom);
    const svg=['<defs><linearGradient id="shade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#73d9bd" stop-opacity=".35"/><stop offset="1" stop-color="#73d9bd" stop-opacity=".03"/></linearGradient></defs>'];
    for(let i=0;i<5;i++){
      const level=top-(top-bottom)*i/4, pos=y(level);
      svg.push('<text x="2" y="'+(pos+4)+'">'+level.toFixed(2)+'</text><path d="M48 '+pos+'h472" stroke="#e0e8e7" stroke-dasharray="3 3"/>');
    }
    for(let i=0;i<=8;i++) svg.push('<text text-anchor="middle" x="'+x(i)+'" y="157">'+i+'</text>');
    const line=points.map((v,i)=>(i?'L':'M')+x(i)+' '+y(v)).join(' ');
    if (points.length>1) {
      svg.push('<path d="'+line+' L'+x(points.length-1)+' 134H48Z" fill="url(#shade)"/><path d="'+line+'" fill="none" stroke="#078271" stroke-linejoin="round" stroke-width="2.6"/>');
    } else {
      svg.push('<text text-anchor="middle" x="290" y="66">Run a round to see how training changes the loss.</text>');
    }
    points.forEach((v,i)=>svg.push('<circle cx="'+x(i)+'" cy="'+y(v)+'" r="4.8" fill="#078271" stroke="white" stroke-width="2"/>'));
    $('plot').innerHTML=svg.join('');
    $('plot').setAttribute('aria-label','Training loss for rounds 0 to '+(points.length-1)+', '+points.map(p=>p.toFixed(4)).join(', '));
    put('loss',value.toFixed(4));
  }
  let run=null, busy=false, demoResult=null, budgetReport=null;
  function renderRun() {
    const m=run.model, done=m.round===m.rounds;
    put('roundText','Round '+m.round+' of '+m.rounds);
    put('percent',Math.round(m.round/m.rounds*100)+'%');
    put('networkStatus',done?'Complete':busy?'Training':m.round?'Paused':'Ready');
    $('progress').setAttribute('aria-valuenow',m.round);
    $('progress').innerHTML=Array.from({length:m.rounds},(_,i)=>'<span'+(i<m.round?' class="filled"':'')+'></span>').join('');
    $('runAll').innerHTML=icon(done?'arrow':'play')+(done?'View results':busy?'Training…':m.round?'Finish run':'Run 8 rounds');
    $('runAll').disabled=busy;
    $('runOne').disabled=busy||done;
    for(const id of ['getDemoModel','profile','resetDemo','budgetRun']) $(id).disabled=busy;
    $('map').classList.toggle('running',busy);
    plot(run.history);
  }
  async function resetDemo() {
    if (busy) return;
    try {
      error('demoError');
      busy=true;
      for(const id of ['getDemoModel','runAll','runOne','profile','resetDemo']) $(id).disabled=true;
      run=await trial.start(examples,$('profile').value);
      demoResult=null; show('testPanel',false);$('transferPanel').open=false;
      budgetReport=null; show('saveBudgets',false); show('budgetRun');
      $('budgetResult').replaceChildren();
      network(run);
      const sum=k=>run.counts.reduce((n,r)=>n+r[k],0);
      put('trainingCount',format(sum('training')));put('testCount',format(sum('later')));
      $('teams').replaceChildren();
      trial.members.forEach((id,i)=>{
        const tr=$('teams').insertRow();
        const cell=tr.insertCell();
        create('span',id,cell).className='abbr'; cell.append(trial.names[id]);
        tr.insertCell().textContent=format(run.counts[i].training);
        tr.insertCell().textContent=format(run.counts[i].later);
        const button=create('button','',tr.insertCell());
        button.className='link';button.innerHTML=icon('down');
        button.setAttribute('aria-label','Save '+trial.names[id]+' CSV');
        button.onclick=()=>save('ColiCast-'+id+'.csv',examples[id]);
      });
    } catch(e) { error('demoError',e); }
    finally { busy=false; if (run) renderRun(); }
  }
  async function trainDemo(all) {
    if (!run||busy) return;
    busy=true; renderRun();
    try {
      do {
        await run.step();
        renderRun();
        if (all) await pause(120);
      } while(all && run.model.round<run.model.rounds);
      if(run.model.round===run.model.rounds){
        demoResult=run.summary();
        comparison($('demoReport'),run.model,demoResult.totals,demoResult.teams);
        const check=study.evaluate(run.model,visits.parse(validation,run.model));
        demoResult.transfer=check;
        const m=check.metrics, n=check.counts;
        const output=$('transferResult');output.replaceChildren();
        const label=run.model.profile==='v81'?'V8.1':'Flat score';
        table(output,['Model','Caught','Missed','False alerts','Brier ↓'],[['base',label],['shared','Federated']].map(([k,title])=>
          [title,format(m[k].caught),format(m[k].missed),format(m[k].falseAlerts),m[k].brier.toFixed(3)]),1);
        create('p',format(n.later)+' eligible visits treated as one group with '+m.shared.slots+' follow-ups. '+n.outside+' visits were outside range, including '+n.outsideElevated+' elevated reports. These stations were examined in previous research.',output).className='small';
        show('testPanel');
      }
    } catch(e) { error('demoError',e); }
    finally { busy=false; renderRun(); }
  }
  button('budgetRun',async()=>{
    if (busy || !run) return;
    busy=true;renderRun();
    put('budgetResult','Replaying the four training windows…');
    await pause(20);
    try {
      const profile=run.model.profile;
      budgetReport=await trial.budgets(examples,profile);
      const target=$('budgetResult');target.replaceChildren();
      const fields=['local','shared','baseSite','localSite','personal'];
      const rows=budgetReport.rows.map(r=>[r.limit??'All',format(r.training),
        ...fields.map(k=>format(r.totals[k].caught))]);
      const base=profile==='v81'?'V8.1':'Flat';
      table(target,['Per team','Train','Local','Federated',base+' + site','Local + site','Federated + site'],rows);
      create('p','Cells show elevated results caught. The unchanged '+base+' baseline caught '+
        format(budgetReport.rows[0].totals.base.caught)+' at every limit. The dates and sites represented change with the limit. This exercise cannot determine a minimum sample size.',target).className='small';
      show('saveBudgets');show('budgetRun',false);
    } catch(e) { error('demoError',e); }
    finally { busy=false;renderRun(); }
  });
  button('saveBudgets',()=>save('ColiCast-'+budgetReport.profile+'-report-counts.json',budgetReport));
  button('validationCSV',()=>save('ColiCast-validation.csv',validation));
  button('runAll',()=>{
    if (run && run.model.round===run.model.rounds) $('testPanel').scrollIntoView({block:'start'});
    else trainDemo(true);
  });
  button('runOne',()=>trainDemo(false));
  button('getDemoModel',()=>saveModel(run.model));
  button('saveReport',()=>save('ColiCast-archive-'+run.model.profile+'.json',demoResult));
  change('profile',resetDemo); button('resetDemo',resetDemo);
  matchMedia('(max-width:600px)').addEventListener('change',()=>{if(run)network(run);});

  // Participant workspace. Any input change invalidates derived downloads.
  let parent=null, dataset=null, pairing=null, update=null, report=null;
  let reviewSeq=0, modelSeq=0, pairSeq=0;
  const template=timed=>save('ColiCast-visits.csv',(timed?visits.timedHeader:visits.header)+'\n');
  button('template',()=>template(parent?.profile!=='regional'));
  button('guideTemplate',()=>template(true));
  function clearReview() {
    ++reviewSeq;
    dataset=null; update=null; report=null;
    show('reviewed',false);show('teamEmpty');
    show('localEvaluation',false);show('evalResults',false);show('updateReady',false);
    $('confirmed').checked=false;
    $('makeUpdate').disabled=true;
    for(const id of ['preview','coverage','canTrain','privateReport','updateStatus']) $(id).replaceChildren();
    error('teamError');
  }
  function clearPairs() {
    ++pairSeq; pairing=null;
    show('pairDownloads',false);
    put('pairInfo','');
    clearReview();
  }
  function clearParent() {
    ++modelSeq; parent=null;
    $('teamID').replaceChildren(new Option('Load a model first',''));
    show('teamID');show('teamLabel');$('teamID').disabled=true;show('teamInfo',false);$('teamInfo').replaceChildren();
    put('templateHelp','Use confirmed lab reports. Leave both result fields blank for a pending report.');
    clearReview();
  }
  button('clearTeam',()=>{
    for (const id of ['teamParent','visits','register','backups']) $(id).value='';
    clearPairs();clearParent();$('pairing').open=false;
  });
  change('teamParent',async()=>{
    const previous=$('teamID').value;
    clearParent();
    const seq=modelSeq;
    if (!$('teamParent').files.length) return;
    try {
      const m=await loadModel('teamParent');
      if (seq!==modelSeq) return;
      parent=m;
      describe($('teamInfo'),m);show('teamInfo');
      $('teamID').replaceChildren(new Option('Select your code',''),...m.members.map(v=>new Option(v,v)));
      const active=m.round<m.rounds;show('teamID',active);show('teamLabel',active);
      $('teamID').disabled=!active;
      if (m.members.includes(previous)) $('teamID').value=previous;
      put('templateHelp',hints[m.profile]+' Leave both lab fields blank for a pending report.');
    } catch(e) { if(seq===modelSeq)error('teamError',e); }
  });
  change('teamID',clearReview);
  change('visits',()=>{clearPairs();$('register').value='';$('backups').value='';});
  change('register',clearPairs);change('backups',clearPairs);
  button('makePairs',async()=>{
    clearPairs();
    const seq=pairSeq;
    try {
      const files=[...$('backups').files];
      if (!files.length || files.length>500) throw Error('Choose 1–500 original USB exports.');
      const schedule=await read($('register').files[0],4000000);
      const backups=await Promise.all(files.map(f=>read(f,30000)));
      if (seq!==pairSeq) return;
      const r=visits.pair(schedule,backups);
      $('visits').value='';pairing=r;
      put('pairInfo',r.matched+' complete pairs from '+r.scheduled+' planned visits. '+r.missing+' reports missing. '+r.repeats+' repeated records removed. '+(r.matched?'These pairs are ready to review.':'Review the issues and confirm the clock times.'));
      show('pairDownloads');
    } catch(e) { if(seq===pairSeq)error('teamError',e); }
  });
  button('pairDownload',()=>save('PRIVATE-pairs.csv',pairing.csv));
  button('issueDownload',()=>save('PRIVATE-issues.csv',pairing.issues));
  button('checkVisits',async()=>{
    clearReview();
    const seq=reviewSeq;
    try {
      if (!parent) throw Error('Choose the model file from your coordinator first.');
      const team=$('teamID').value;
      const text=pairing ? pairing.csv : await read($('visits').files[0],csvLimit);
      if(seq!==reviewSeq) return;
      dataset=visits.parse(text,parent);
      show('reviewed');show('teamEmpty',false);
      const c=dataset.counts;
      for(const [label,value] of [['Earlier labels',c.training],['Later labels',c.later],['Pending',c.pending],['Out of range',c.outside]]){
        const el=create('div',label,$('coverage'));
        create('strong',format(value),el);
      }
      const done=parent.round===parent.rounds;
      const ok=!done && team && c.training>=fed.minRows;
      show('approval',ok);
      put('canTrain',done?'This model is final. Check the results on your later records.':
        !team?'Select your team code and review again before training.':
        !ok?'You need '+fed.minRows+' eligible earlier reports for an update. Pending visits are never used for training.':
          'Ready for round '+(parent.round+1)+'. Use the same earlier records across all rounds. Only earlier labels contribute.');
      if (c.training && dataset.training.every(r=>r.y===dataset.training[0].y)) {
        $('canTrain').append(' All earlier labels are in one class. Interpret local results cautiously.');
      }
      show('localEvaluation',done);
      put('evalNote',c.later?'Use the final model on records from '+parent.testFrom+' onward. These records were excluded from training.':'No later labels yet. Retrospective scores can be exported for later visits with pending reports.');
      put('evaluate',c.later?'Compare on later visits':'Review score export');
    } catch(e) { if(seq===reviewSeq)error('teamError',e); }
  });
  change('confirmed',()=>{$('makeUpdate').disabled=!$('confirmed').checked;});
  button('makeUpdate',async()=>{
    const seq=reviewSeq;
    try {
      $('makeUpdate').disabled=true;
      const u=await study.train(parent,$('teamID').value,dataset);
      if (seq!==reviewSeq || !$('confirmed').checked) return;
      update=u;show('approval',false);show('updateReady');put('canTrain','');
      put('updateStatus',u.member+' · Round '+u.round+' · '+format(u.n)+' earlier visits. Share only this file.');
      put('preview',JSON.stringify(u,null,2));
    } catch(e) {
      if (seq===reviewSeq) {error('teamError',e);$('makeUpdate').disabled=false;}
    }
  });
  button('saveUpdate',()=>save(parent.name+'-update-'+update.member+'-r'+update.round+'-'+update.id.slice(0,8)+'.json',update));
  button('evaluate',()=>{
    try {
      report=study.evaluate(parent,dataset);
      show('evalResults');
      comparison($('privateReport'),parent,report.metrics,null,report.counts,report.returning);
    } catch(e){error('teamError',e);}
  });
  button('savePrivateReport',()=>save('PRIVATE-report-'+parent.id.slice(0,8)+'.json',report));
  button('saveScores',()=>save('PRIVATE-scores-'+parent.id.slice(0,8)+'.csv',study.privateCSV(parent,dataset)));

  // Coordinator workspace. It consumes only model and update packets.
  let hub=null, batch=null, hubSeq=0;
  const tip=()=>put('profileTip',$('studyProfile').value==='v81'?'U.S. study using three sensors and verified clock times.':'Study using three sensors and the date. Clock times are optional.');
  change('studyProfile',tip);tip();
  function resetBatch() {
    ++hubSeq;batch=null;
    show('batchBox',false);
    $('batch').replaceChildren();$('merge').disabled=true;
    error('hubError'); show('receipt',false);
  }
  function activate(m,receipt='') {
    resetBatch();hub=m;
    $('updates').value='';$('resume').value='';error('setupError');
    show('activeStudy',!!m);show('studySetup',!m);show('hubEmpty',!m);
    show('aggregation',m && m.round<m.rounds);show('complete',m && m.round===m.rounds);
    if (!m) return;
    put('activeName',m.name);
    put('roundBadge','Round '+m.round+' of '+m.rounds);
    put('hubTip',m.round===m.rounds?'Send the final model to all teams for local evaluation.':
        'Send this model to all '+m.members.length+' teams. Each update must name the current model ID as its parent.');
    put('batchTitle','Updates for round '+(m.round+1));
    describe($('hubInfo'),m);
    $('roster').replaceChildren();
    m.members.forEach(key=>create('span',key,$('roster')));
    if (receipt) { put('receipt',receipt);show('receipt'); }
  }
  button('clearHub',()=>activate(null));
  button('saveHub',()=>saveModel(hub));
  button('startStudy',async()=>{
    const seq=++hubSeq;
    try {
      const m=await fed.create({name:$('studyName').value.trim(),members:$('members').value.split(',').map(v=>v.trim()),
        profile:$('studyProfile').value,unit:$('unit').value,testFrom:$('date').value,rounds:Number($('rounds').value)});
      if (seq===hubSeq) activate(m);
    } catch(e) { if(seq===hubSeq)error('setupError',e); }
  });
  change('resume',async()=>{
    const seq=++hubSeq;
    try {
      const m=await loadModel('resume');
      if (seq===hubSeq) activate(m);
    } catch(e) { if(seq===hubSeq)error('setupError',e); }
  });
  change('updates',async()=>{
    resetBatch();
    const seq=hubSeq, current=hub;
    try {
      const files=[...$('updates').files];
      if (files.length>current.members.length) throw Error('Choose exactly one update per team.');
      const updates=await Promise.all(files.map(async f=>fed.readJSON(await read(f))));
      // Validate the full round before enabling an operator decision.
      const next=await fed.merge(current,updates);
      if (seq!==hubSeq) return;
      const total=updates.reduce((s,u)=>s+Math.min(fed.weightCap,u.n),0);
      for (const u of updates) {
        const row=$('batch').insertRow();
        const weight=(100*Math.min(fed.weightCap,u.n)/total).toFixed(1)+'%';
        for (const value of [u.member,format(u.n),weight,Math.hypot(...u.delta).toFixed(3)]) row.insertCell().textContent=value;
      }
      batch=next;show('batchBox');$('merge').disabled=false;
    } catch(e) { if(seq===hubSeq)error('hubError',e); }
  });
  button('merge',()=>{
    if(batch) activate(batch,'Round '+batch.round+' complete. Save this version before continuing.');
  });
  resetDemo().catch(e=>error('fatal',e));
})();
