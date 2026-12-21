// Run with playwright-core on NODE_PATH and Chrome installed. No external server.
const fs=require('node:fs');
const os=require('node:os');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const {protocol,data,learner,archive}=require('../src/index.cjs');
const {json,model}=require('../colicast.cjs');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'colicast-browser-'));
const root=path.resolve(__dirname,'..');
const url=pathToFileURL(path.resolve(root,'ColiCast.html')).href;
const exe=process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const files=archive();
const issue=[], external=[];
const save=async(page,id,name,expectedName)=>{
  const [download]=await Promise.all([page.waitForEvent('download'),page.click(id)]);
  if(expectedName) assert.equal(download.suggestedFilename(),expectedName);
  const file=path.join(tmp,name);
  await download.saveAs(file);
  return file;
};
async function open(browser,section) {
  const page=await browser.newPage({acceptDownloads:true,offline:true,viewport:{width:1280,height:870}});
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>issue.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('blob:'))external.push(r.url());});
  page.on('console',msg=>{if(msg.type()==='error')issue.push(msg.text());});
  await page.goto(url+'#'+section);
  await page.waitForSelector('#teams tr',{state:'attached'});
  await page.waitForSelector('#'+section);
  return page;
}
async function navigate(page,section) {
  await page.click('nav a[href="#'+section+'"]');
  await page.waitForSelector('#'+section);
}
async function client(page,parent,code,csv,name) {
  await page.setInputFiles('#teamParent',parent);
  await page.waitForSelector('#teamInfo');
  await page.selectOption('#teamID',code);
  await page.setInputFiles('#visits',csv);
  await page.click('#checkVisits');
  await page.waitForSelector('#reviewed');
  assert.equal(await page.isDisabled('#makeUpdate'),true);
  await page.check('#confirmed');await page.click('#makeUpdate');
  await page.waitForSelector('#updateReady');
  const file=await save(page,'#saveUpdate',name);
  const u=json(file),m=await model(parent);
  assert.deepEqual(u,JSON.parse(await page.textContent('#preview')));
  await protocol.validateUpdate(m,u);
  const cli=await learner.train(m,code,data.parse(files[code],m));
  u.delta.forEach((v,i)=>assert(Math.abs(v-cli.delta[i])<1e-10));
  return file;
}
async function run(browser) {
  const demo=await open(browser,'simulation');
  assert.match(await demo.title(),/^ColiCast V9/);
  assert.equal(await demo.locator('.brand').getAttribute('aria-label'),'ColiCast V9 home');
  await demo.click('#runOne');
  await demo.waitForFunction(()=>document.getElementById('roundText').textContent==='Round 1 of 8');
  await demo.click('#runAll');await demo.waitForSelector('#testPanel');
  const result=JSON.parse(fs.readFileSync(await save(demo,'#saveReport','report.json'),'utf8'));
  assert.equal(result.totals.shared.caught,208);
  assert.equal(result.totals.personal.caught,254);
  const final=await model(await save(demo,'#getDemoModel','demo.json'));
  assert.equal(final.version,'colicast/9.0');
  assert.equal(result.model,final.id);
  assert.equal(result.transfer.metrics.shared.caught,217);
  await demo.click('#transferPanel summary');
  assert.match(await demo.textContent('#transferResult'),/1,283/);
  const validation=await save(demo,'#validationCSV','extra.csv','ColiCast-validation.csv');
  assert.equal(fs.readFileSync(validation,'utf8'),fs.readFileSync(path.join(root,'examples/validation.csv'),'utf8'));
  await demo.click('#budgetRun');
  const budget=await save(demo,'#saveBudgets','budgets.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(budget)).rows.map(r=>r.totals.shared.caught),[212,204,210,208]);
  const az=await save(demo,'button[aria-label="Save Arizona CSV"]','AZ.csv');
  assert.equal(fs.readFileSync(az,'utf8'),files.AZ);
  await demo.selectOption('#profile','regional');
  await demo.waitForFunction(()=>document.getElementById('roundText').textContent==='Round 0 of 8');
  await demo.click('#runAll');await demo.waitForSelector('#testPanel');
  assert.match(await demo.textContent('#demoReport'),/250/);
  await demo.click('#resetDemo');await demo.waitForSelector('#testPanel',{state:'hidden'});
  await navigate(demo,'guide');
  const tmpl=await save(demo,'#guideTemplate','template.csv','ColiCast-visits.csv');
  assert.equal(fs.readFileSync(tmpl,'utf8'),data.timedHeader+'\n');
  const hub=await open(browser,'coordinator');
  const p1=await open(browser,'participant'),p2=await open(browser,'participant');
  await hub.fill('#members','AZ,az');await hub.click('#startStudy');
  await hub.waitForSelector('#setupError');
  await hub.fill('#members','AZ,MN');await hub.fill('#rounds','2');await hub.click('#startStudy');
  await hub.waitForSelector('#activeStudy');
  let current=await save(hub,'#saveHub','model0.json');
  const mn=path.join(root,'examples/MN.csv');
  let old=[];
  for (let n=1;n<=2;n++) {
    const updates=await Promise.all([client(p1,current,'AZ',az,'a'+n+'.json'),client(p2,current,'MN',mn,'b'+n+'.json')]);
    if (n===1) {
      await hub.setInputFiles('#updates',[updates[0]]);
      await hub.waitForSelector('#hubError');
      assert.match(await hub.textContent('#hubError'),/Waiting for MN/);
      await hub.setInputFiles('#updates',[updates[0],updates[0]]);
      await hub.waitForFunction(()=>document.getElementById('hubError').textContent.includes('Duplicate'));
    } else {
      await hub.reload();
      await hub.setInputFiles('#resume',current);
      await hub.waitForSelector('#activeStudy');
      await hub.setInputFiles('#updates',old);
      await hub.waitForSelector('#hubError');
      assert.match(await hub.textContent('#hubError'),/stale/);
    }
    await hub.setInputFiles('#updates',updates);
    await hub.waitForSelector('#batchBox');
    await hub.click('#merge');await hub.waitForSelector('#receipt');
    const next=await save(hub,'#saveHub','model'+n+'.json');
    const expected=await protocol.merge(await model(current),updates.map(json));
    assert.deepEqual(await model(next),expected);
    old=updates;current=next;
  }
  assert(await hub.isVisible('#complete'));
  await p1.setInputFiles('#teamParent',current);
  await p1.waitForFunction(()=>document.getElementById('teamInfo').textContent.includes('Round 2'));
  await p1.click('#checkVisits');
  await p1.waitForSelector('#localEvaluation');
  assert.equal(await p1.isVisible('#makeUpdate'),false);
  await p1.click('#evaluate');
  const file=await save(p1,'#saveScores','scores.csv');
  assert.equal(fs.readFileSync(file,'utf8').trim().split('\n').length,234);
  const r=JSON.parse(fs.readFileSync(await save(p1,'#savePrivateReport','local.json'),'utf8'));
  assert.equal(r.metrics.shared.n,233);
  await p1.click('#clearTeam');
  assert.equal(await p1.isVisible('#updateReady'),false);
  assert.equal(await p1.inputValue('#visits'),'');
  assert.equal(await p1.textContent('#preview'),'');
  await p2.setInputFiles('#visits',{name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from('bad header\n')});
  assert.equal(await p2.isVisible('#saveUpdate'),false);
  await p2.click('#checkVisits');await p2.waitForSelector('#teamError');
  assert.match(await p2.textContent('#teamError'),/seven Pilot/);
  assert.equal(await p2.isVisible('#reviewed'),false);
  for (const width of [320,390,600,640,768,820,980,1280]) {
    await demo.setViewportSize({width,height:820});
    for (const section of ['simulation','coordinator','participant','guide']) {
      await navigate(demo,section);
      const w=await demo.evaluate(()=>document.documentElement.scrollWidth);
      assert(w<=width,section+' overflows at '+width+': '+w);
    }
  }
  assert.deepEqual(external,[]);assert.deepEqual(issue,[]);
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:exe});
  try{
    await run(browser);
    console.log('Offline browser OK. Two profiles, two independent participants, two rounds, coordinator reload, checks, downloads and eight viewport widths. No network requests.');
  }finally{
    await browser.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e,issue,external);process.exitCode=1;});
