#!/usr/bin/env node
'use strict';
// Optional authenticated transport. The standalone HTML never loads this file.
// The server binds to loopback only. Multi-site studies can put an existing
// authenticated HTTPS gateway in front, or use the offline model exchanges.
const http = require('node:http');
const {randomBytes,timingSafeEqual} = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const {setTimeout:delay} = require('node:timers/promises');
const {read,write,json,model} = require('./colicast.cjs');
const {data,protocol,learner} = require('./src/index.cjs');

const usage = `ColiCast V9 · optional round automation · Node 22+
  node network.cjs setup MODEL-0.json NEW_PRIVATE_DIRECTORY
  node network.cjs serve PRIVATE_DIRECTORY [PORT]
  node network.cjs join URL INVITATION.json PRIVATE.csv FINAL.json
Use one server process per directory. Each team receives only its own secret invitation.
The coordinator listens at http://127.0.0.1:8787 by default. The client accepts
loopback HTTP or an HTTPS origin that you explicitly trust. No CSV is posted.`;
function assert(ok,msg) { if (!ok) throw Error(msg); }
const packetPath=(root,round,team)=>path.join(root,'update-'+round+'-'+team+'.json');
const checkpoint=(root,round)=>path.join(root,'model-'+round+'.json');
const invitePath=(root,team)=>path.join(root,'invite-'+team+'.json');

async function setup(first,root) {
  await protocol.model(first);
  assert(first.round===0,'Start the automated coordinator from a round-zero model.');
  fs.mkdirSync(root,{mode:0o700});
  write(checkpoint(root,0),first);
  for (const member of first.members) {
    write(invitePath(root,member),{member,token:randomBytes(32).toString('hex'),initial:first});
  }
}
// Publish a complete file with exclusive creation. Never replace a checkpoint.
function publish(file,value) {
  const tmp=file+'.'+randomBytes(6).toString('hex')+'.part';
  write(tmp,value);
  try { fs.linkSync(tmp,file); }
  finally { fs.unlinkSync(tmp); }
}
async function invitation(file,first) {
  const v=json(file);
  assert(v && typeof v.token==='string' && /^[0-9a-f]{64}$/.test(v.token),'Invalid invitation.');
  await protocol.model(v.initial);
  assert(v.initial.round===0 && v.initial.members.includes(v.member) && (!first || first.id===v.initial.id),
    'Invalid team or study in invitation.');
  return v;
}
async function restore(root,log) {
  const first=await model(checkpoint(root,0));
  assert(first.round===0,'Invalid initial model.');
  const keys = new Map();
  for (const name of first.members) {
    const v=await invitation(invitePath(root,name),first);
    assert(v.member===name,'Invitation name mismatch.');
    keys.set(name,Buffer.from(v.token,'hex'));
  }
  const identify = auth=>{
    if (typeof auth!=='string'|| !/^Bearer [0-9a-f]{64}$/.test(auth)) return null;
    const token=Buffer.from(auth.slice(7),'hex');
    for (const [member,key] of keys) if(timingSafeEqual(key,token)) return member;
    return null;
  };
  let current=first;
  const present=new Map();
  async function advance() {
    if (present.size!==first.members.length) return;
    const next=await protocol.merge(current,[...present.values()]);
    const file=checkpoint(root,next.round);
    if (fs.existsSync(file)) {
      const saved=await model(file);
      assert(saved.id===next.id,'Saved model does not match the accepted updates.');
    } else publish(file,next);
    current=next;
    present.clear();
    log('Ready · model '+current.round+'/'+first.rounds+' · '+current.id);
  }
  // Revalidate all previously accepted rounds. A power interruption between
  // the last packet and publication is recovered by recomputing that round.
  while (current.round<first.rounds) {
    for (const member of first.members) {
      const file=packetPath(root,current.round+1,member);
      if(!fs.existsSync(file)) continue;
      const u=await protocol.validateUpdate(current,json(file));
      assert(u.member===member,'Team mismatch in saved update.');
      present.set(member,u);
    }
    if (present.size!==first.members.length) {
      assert(!fs.existsSync(checkpoint(root,current.round+1)),'Missing accepted update. Recover from backup.');
      break;
    }
    await advance();
  }
  async function accept(member,packet) {
    assert(packet?.member===member,'Team does not match the invitation.');
    await protocol.validateUpdate(current,packet);
    const prior=present.get(member);
    if (prior) {
      assert(prior.id===packet.id,'A different update has already been accepted for this team.');
    } else {
      if (current.round>0) {
        const previous=json(packetPath(root,current.round,member));
        assert(previous.n===packet.n,'The number of training records changed. Restore the original training CSV.');
      }
      publish(packetPath(root,current.round+1,member),packet);
      present.set(member,packet);
      log('Accepted '+member+' · '+present.size+'/'+first.members.length+' teams for round '+packet.round);
    }
    await advance();
  }
  return {identify,accept,get current(){return current;}};
}

async function createServer(root,log=()=>{}) {
  const state=await restore(root,log);
  let queue=Promise.resolve();
  const server=http.createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:4096},async(req,res)=>{
    function send(code,obj){
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(obj));
    }
    try {
      const member=state.identify(req.headers.authorization);
      if (!member || req.headers.origin) return send(403,{error:'Team authentication required.'});
      if (req.method==='GET' && req.url==='/v9/model') return send(200,state.current);
      if (req.method!=='POST' || req.url!=='/v9/update') return send(404,{error:'Unsupported request.'});
      if(req.headers['content-type']!=='application/json') return send(415,{error:'Use JSON updates only.'});
      const len=Number(req.headers['content-length']);
      if(!Number.isInteger(len)||len<1||len>16384) return send(413,{error:'Expected a small update packet.'});
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      const packet=protocol.readJSON(Buffer.concat(chunks).toString('utf8'));
      const pending=queue.then(()=>state.accept(member,packet));
      queue=pending.catch(()=>{});
      await pending;
      send(200,{accepted:packet.id});
    } catch(e) {
      // Avoid returning local filesystem details.
      send(e.code?500:409,{error:e.code?'Check coordinator storage.':e.message});
    }
  });
  return server;
}
function endpoint(url) {
  const u=new URL(url);
  assert(u.pathname==='/' && !u.search && !u.hash && !u.username && !u.password &&
         (u.protocol==='https:' || (u.protocol==='http:' && u.hostname==='127.0.0.1')),
    'Use a trusted HTTPS origin or http://127.0.0.1 with a port.');
  return u.origin;
}
async function join(url,file,csv,log=()=>{},pollMs=1000,timeoutMs=30*60*1000) {
  const origin=endpoint(url);
  const {member,initial,token}=await invitation(file);
  const d=data.parse(csv,initial);
  protocol.canTrain(initial,member,d.training.length);
  const request=async (route,update)=>{
    const response=await fetch(origin+'/v9/'+route,{
      redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      method:update?'POST':'GET',body:update?JSON.stringify(update):undefined
    });
    const obj=protocol.readJSON(await response.text());
    assert(response.ok,obj.error || 'Coordinator refused the request.');
    return obj;
  };
  let sent=null, last=Date.now();
  while (Date.now()-last<timeoutMs) {
    const m=await protocol.model(await request('model'));
    for(const key of ['version','session','algorithm','name','reference','profile','unit','testFrom','rounds','members']) {
      assert(JSON.stringify(m[key])===JSON.stringify(initial[key]),'The coordinator changed the agreed study.');
    }
    if(m.round===0) assert(m.id===initial.id,'Different starting model.');
    if (sent && m.id!==sent.id) {
      assert(m.parent===sent.id && m.round===sent.round+1,'Unexpected model history. Confirm with the coordinator.');
    }
    if(m.round===m.rounds) return m;
    if (!sent || m.id!==sent.id) {
      const u=await learner.train(m,member,d);
      const receipt=await request('update',u);
      assert(receipt.accepted===u.id,'Unexpected coordinator receipt.');
      sent=m;
      last=Date.now();
      log('Submitted '+member+' round '+u.round+'/'+m.rounds);
    }
    await delay(pollMs);
  }
  throw Error('Still waiting for other teams. Resume with the same join command and CSV.');
}
async function main([verb,...args]) {
  if (!verb || ['-h','help','--help'].includes(verb)) return console.log(usage);
  if (verb==='setup' && args.length===2) {
    await setup(await model(args[0]),args[1]);
    return console.log('Private directory created. Deliver each invite file only to its named team.');
  }
  if (verb==='serve' && [1,2].includes(args.length)) {
    const port=Number(args[1]??8787);
    assert(Number.isInteger(port)&&port>0&&port<=65535,'Invalid port.');
    const server=await createServer(args[0],console.log);
    server.on('error',e=>{console.error(e.message);process.exitCode=1;});
    server.listen(port,'127.0.0.1',()=>console.log('Listening on http://127.0.0.1:'+port+' · Ctrl+C to stop.'));
    return;
  }
  if(verb==='join' && args.length===4) {
    const [url,invite,input,output]=args;
    assert(!fs.existsSync(output),'Choose a new output file.');
    const m=await join(url,invite,read(input),console.log);
    write(output,m);
    return console.log('Saved final model '+m.id+'. Evaluate locally with colicast.cjs.');
  }
  throw Error(usage);
}
if (require.main===module) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={setup,createServer,endpoint,join};
