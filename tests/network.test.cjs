'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {once}=require('node:events');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {createServer,setup,join,endpoint}=require('../network.cjs');
const {model,json}=require('../colicast.cjs');
const {archive,trial,protocol,learner,data}=require('../src/index.cjs');
const files=archive();
const root=path.resolve(__dirname,'..');
const run=(...args)=>promisify(execFile)(process.execPath,args,{cwd:root,timeout:35000});
function temporary(t) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'colicast-net-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  return tmp;
}
async function listen(dir) {
  const server=await createServer(dir);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>{
    server.close(resolve);server.closeAllConnections();
  })};
}
function request(url,token,update,options={}) {
  return fetch(url+'/v9/'+(update?'update':'model'),{method:update?'POST':'GET',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:update?JSON.stringify(update):undefined,...options});
}
test('server binds only to loopback and rejects cross-team, stale, excessive and non-JSON updates',async t=>{
  const dir=path.join(temporary(t),'hub');
  const m=(await trial.start(files)).model;
  await setup(m,dir);
  const hub=await listen(dir);t.after(hub.close);
  const token=json(path.join(dir,'invite-AZ.json')).token;
  assert.equal((await request(hub.url,'wrong')).status,403);
  assert.deepEqual(await (await request(hub.url,token)).json(),m);
  const u=await learner.train(m,'AZ',data.parse(files.AZ,m));
  assert.equal((await request(hub.url,token,{...u,member:'MN'})).status,409);
  assert.equal((await request(hub.url,token,{...u,round:2})).status,409);
  assert.equal((await request(hub.url,token,{...u,extra:'raw data'})).status,409);
  assert.equal((await request(hub.url,token,{junk:'a'.repeat(18000)})).status,413);
  assert.equal((await request(hub.url,token,u,{headers:{authorization:'Bearer '+token,'content-type':'text/plain'}})).status,415);
  const sent=await Promise.all([request(hub.url,token,u),request(hub.url,token,u)]);
  assert.deepEqual(sent.map(r=>r.status),[200,200]);
  const other=await protocol.update(m,'AZ',101,Array(9).fill(0));
  assert.equal((await request(hub.url,token,other)).status,409);
  assert.equal(fs.readdirSync(dir).filter(s=>s.startsWith('update')).length,1);
  assert.throws(()=>endpoint('http://example.org'));
  assert.throws(()=>endpoint('https://example.org/path'));
  assert.equal(endpoint('https://example.org'),'https://example.org');
});
test('recover incomplete rounds, resume clients, reproduce all models without raw records',async t=>{
  const dir=path.join(temporary(t),'hub');
  const r=await trial.start(files,'regional');
  await setup(r.model,dir);
  const a=await listen(dir);
  const invite=team=>path.join(dir,'invite-'+team+'.json');
  try {
    const u=await learner.train(r.model,'AZ',data.parse(files.AZ,r.model));
    assert.equal((await request(a.url,json(invite('AZ')).token,u)).status,200);
  } finally {await a.close();}
  const b=await listen(dir);
  try {
    const result=await Promise.all(trial.members.map(team=>join(b.url,invite(team),files[team],()=>{},10,10000)));
    for(let i=0;i<8;i++) {
      const generated=await r.step();
      assert.deepEqual(await model(path.join(dir,'model-'+(i+1)+'.json')),generated);
    }
    for (const m of result) assert.deepEqual(m,r.model);
    for (const name of fs.readdirSync(dir)) {
      const bytes=fs.readFileSync(path.join(dir,name),'utf8');
      assert(!/AZDEQ_SW|21FLGW_WQX|MNPCA-|INSTOR_WQX|site_id|ecoli_per_100ml/.test(bytes));
    }
  } finally {await b.close();}
  // Recreate the final checkpoint from its complete packet set.
  fs.unlinkSync(path.join(dir,'model-8.json'));
  const c=await listen(dir);
  try {
    assert.deepEqual(await model(path.join(dir,'model-8.json')),r.model);
    const old=json(path.join(dir,'update-1-AZ.json'));
    assert.equal((await request(c.url,json(invite('AZ')).token,old)).status,409);
  } finally {await c.close();}
});
test('end-to-end network CLI with four independent worker processes', {timeout:40000}, async t=>{
  const dir=temporary(t);
  const first=path.join(root,'results/v81/model-0.json');
  const hubDir=path.join(dir,'hub');
  await run('network.cjs','setup',first,hubDir);
  const hub=await listen(hubDir);
  t.after(hub.close);
  await Promise.all(trial.members.map(async member=>{
    const out=path.join(dir,member+'-final.json');
    const r=await run('network.cjs','join',hub.url,path.join(hubDir,'invite-'+member+'.json'),
      path.join('examples',member+'.csv'),out);
    assert.match(r.stdout,/round 8\/8/);
    assert.deepEqual(await model(out),await model(path.join(root,'results/v81/model-8.json')));
  }));
});
