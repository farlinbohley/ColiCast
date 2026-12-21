// Local comparison of an advance visit register against one device's overlapping offline backups.
// No network, clock access, learning, threshold selection or transfer of U.S. scores to other regions.
function pilotTools(model,deviceHeader){
  'use strict';
  const header='tag,date,local_time,station_id,latitude,longitude,ecoli_per_100ml,ecoli_unit,before_seconds,device_seconds';
  const pairsHeader='site_id,date,water_temp_c,ph,specific_conductance_us_cm,ecoli_per_100ml,ecoli_unit';
  const probes=new Map([['Combo K=1','full'],['Two probes','pair'],['pH + temp','ph'],['EC K=1 + temp','ec'],['Temperature','temp']]);
  const tagOK=/^L[0-9]{1,8}$/,decimal=/^\d+(?:\.\d+)?$/;
  const requireOK=(value,reason)=>{if(!value)throw Error(reason)};
  const numeric=x=>decimal.test(x)&&Number.isFinite(Number(x));
  function dateOK(day){
    if(!/^20\d\d-\d\d-\d\d$/.test(day)||day<'2025-01-01')return false;
    const d=new Date(day+'T00:00:00.000Z');
    return Number.isFinite(+d)&&day===d.toISOString().slice(0,10);
  }
  const timeOK=t=>/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(t);
  const csv=rows=>rows.map(x=>x.join(',')).join('\n')+'\n';
  const lines=s=>s.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
  function plan(day,sites=6,weeks=12){
    requireOK(dateOK(day),'Use a start date from 2025 through 2099.');
    requireOK(Number.isInteger(sites)&&sites>=1&&sites<=100&&Number.isInteger(weeks)&&weeks>=1&&weeks<=52,'Use 1–100 sites and 1–52 weeks.');
    const table=[header.split(',')];
    for(let k=0;k<weeks;k++){
      const date=new Date(Date.parse(day+'T00:00:00Z')+k*7*86400000).toISOString().slice(0,10);
      requireOK(dateOK(date),'The planned study goes beyond the clock range.');
      for(let s=1;s<=sites;s++)table.push(['L'+String(s).padStart(6,'0'),date,...Array(8).fill('')]);
    }
    return csv(table);
  }
  function ledger(text){
    const items=lines(text);
    const parse=s=>s.split(',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1'));
    requireOK(items.length>1&&items.length<=10001&&parse(items[0]).join(',')===header,'Use the ten-column schedule template, with 1–10,000 visits.');
    const keys=new Set(),mapping=new Map(),reverse=new Map(),units=new Set();
    const rows=items.slice(1).map((line,i)=>{
      const fields=parse(line),[tag,date,time,station,lat,lon,value,unit,before,after]=fields;
      const check=(test,msg)=>requireOK(test,'Schedule row '+(i+2)+' · '+msg);
      check(fields.length===10&&tagOK.test(tag)&&dateOK(date)&&(!time||timeOK(time)),'Check the tag, date, clock and number of columns.');
      const key=tag+'|'+date;
      check(!keys.has(key),'One planned visit per tag and date. Retain every missing visit.');keys.add(key);
      if(station)check(model.byID.has(station)&&!lat&&!lon,'Use an exact full ID from this build or a coordinate pair. Leave the alternatives blank.');
      if(lat||lon)check(/^\d{2}(?:\.\d{1,5})?$/.test(lat)&&/^-\d{2,3}(?:\.\d{1,5})?$/.test(lon)&&
            +lat>=24&&+lat<=50&&+lon>=-125&&+lon<=-66,'Use only approved U.S. study coordinates with up to 5 decimal places. Leave both blank outside the U.S.');
      const place=station||(!lat?'':+lat+'|'+ +lon);
      check(!mapping.has(tag)||mapping.get(tag)===place,'This tag changed location. Check for missing cells or reused tags.');
      mapping.set(tag,place);
      if(place){
        check(!reverse.has(place)||reverse.get(place)===tag,'The same location has more than one tag. Check your site key.');
        reverse.set(place,tag);
      }
      check((!value&&!unit)||(numeric(value)&&['CFU/100ML','MPN/100ML'].includes(unit.toUpperCase())),'Enter an independent exact E. coli result and unit together, or leave both blank. Keep qualified results separate.');
      if(unit)units.add(unit.toUpperCase());
      check((!before&&!after)||[before,after].every(v=>numeric(v)&&+v<=86400),'Enter both comparable entry times in seconds, or leave both blank.');
      return {key,tag,date,time,station,lat,lon,fields,value:value===''?null:+value,unit:unit.toUpperCase(),seconds:before===''?null:+before- +after};
    });
    requireOK(units.size<=1,'Mixed units. Use one independent reporting method for the pilot.');
    return rows;
  }
  function backups(texts){
    requireOK(texts.length>0&&texts.length<=500,'Select the original USB exports from one device, up to 500 files.');
    const seen=new Map(),profiles=new Set(),matches=new Map();
    let repeats=0,untagged=0,visible=0;
    for(const [file,text] of texts.entries()){
      const data=lines(text);
      requireOK(data[0]===deviceHeader&&data.length<=33,'Export '+(file+1)+' · Choose original 32-record USB backups. Do not edit the device files.');
      data.slice(1).forEach((line,i)=>{
        const f=line.split(','),[seq,stamp,probe,context,tag,,,t,p,e]=f;
        const check=(test,msg)=>requireOK(test,'Export '+(file+1)+' · row '+(i+2)+' · '+msg);
        check(f.length===21&&/^[1-9]\d{0,9}$/.test(seq)&&+seq<=4294967295&&probes.has(probe)&&f[20]===model.build,'Check CSV format, probe model and firmware build.');
        const [date,time]=stamp.split(' ');
        check(dateOK(date)&&timeOK(time)&&stamp===date+' '+time,'Invalid local time.');
        if(seen.has(seq)){
          check(seen.get(seq)===line,'The same sequence has conflicting records. Separate devices or reset histories.');
          repeats++;return;
        }
        seen.set(seq,line);
        if(context!=='Readings only'){visible++;return}
        if(!tag){untagged++;return}
        check(tagOK.test(tag)&&[5,6,14,15,16,17,19].every(j=>f[j]==='')&&f[18]==='Readings only','A tagged backup contains unexpected location or scoring data.');
        const mode=probes.get(probe);
        check(/^\d+\.\d$/.test(t)&&+t<=45,'Invalid temperature.');
        check(['ec','temp'].includes(mode)?p==='':/^\d+\.\d\d$/.test(p)&&+p>=2&&+p<=12,'Invalid pH.');
        check(['ph','temp'].includes(mode)?e==='':/^\d+\.\d$/.test(e)&&+e>=1&&+e<2000,'Invalid EC25.');
        const key=tag+'|'+date;
        if(!matches.has(key))matches.set(key,[]);
        matches.get(key).push({key,seq,time,mode,probe,t,p,e,tag,date});
        profiles.add(mode);
      });
    }
    return {seen:seen.size,profiles,matches,repeats,visible,untagged};
  }
  function metrics(rows){
    const paired=rows.filter(r=>r.paired),relevant=rows.filter(r=>r.result),timed=paired.filter(r=>r.seconds!==null);
    const counts={scheduled:rows.length,logged:rows.filter(r=>r.exact).length,paired:paired.length,scored:relevant.length,
      elevated:rows.filter(r=>r.value>235).length,unpairedElevated:rows.filter(r=>!r.paired&&r.value>235).length,
      labeled:rows.filter(r=>r.value!==null).length,timed:timed.length,seconds:timed.reduce((s,r)=>s+r.seconds,0)};
    for(const level of ['standard','review']){
      let tp=0,fp=0,tn=0,fn=0;
      for(const r of relevant){
        const flag=r.result.score>=r.result[level==='standard'?'threshold':'review'];
        if(r.value>235){if(flag)tp++;else fn++}else{if(flag)fp++;else tn++}
      }
      counts[level]={tp,fp,tn,fn,alerts:tp+fp,recall:tp+fn?tp/(tp+fn):null,
        precision:tp+fp?tp/(tp+fp):null,unscoredElevated:counts.elevated-tp-fn};
    }
    return counts;
  }
  function run(schedule,texts,us=false){
    const rows=ledger(schedule),data=backups(texts),methods=new Set(),used=new Set();
    const pairing=[pairsHeader.split(',')],draft=[header.split(',')],exceptions=[['tag','date','issue','available_times']];
    let paired3=0;
    for(const row of rows){
      const {tag,key,date,time,station,lat,lon,fields,value,unit}=row,options=data.matches.get(key)||[];
      const exact=options.filter(x=>x.time===time);
      const one=exact.length===1?exact[0]:null;
      const issue=!options.length?'missing log':!time?'confirm local time':!exact.length?'time mismatch':!one?'ambiguous time':value===null?'missing report':'';
      if(issue)exceptions.push([tag,date,issue,options.map(x=>x.time).join(' / ')]);
      row.exact=Boolean(one);
      row.paired=!!one&&value!==null;
      const filled=[...fields];
      // Never join a lab result to a guessed time. Offer a candidate only in an unlabeled draft.
      if(!time&&options.length===1&&value===null)filled[2]=options[0].time;
      draft.push(filled);
      if(!one)continue;
      used.add(one.seq);methods.add(one.probe);
      if(!row.paired)continue;
      if(one.e&&one.p){
        pairing.push([tag,date,one.t,one.p,one.e,value,unit]);paired3++;
      }
      if(!us||(!station&&!lat))continue;
      const input={time:(date+'-'+time).split(/[-:]/).map(Number),probe:one.mode,temp:+one.t,ph:one.p?+one.p:null,ec:one.e?+one.e:null,rain:null};
      if(station)Object.assign(input,{place:'station',code:model.byID.get(station)[0]});
      else Object.assign(input,{place:'map',lat:+lat,lon:+lon});
      const r=model.classify(input);
      requireOK(!r.reason,'A matched visit failed input checks. Verify probe ranges and site mapping.');
      row.result=r;
    }
    requireOK(methods.size<=1,'More than one probe setup matched. Keep separate pilot schedules for each device configuration.');
    let extra=0;
    for(const group of data.matches.values())for(const item of group)if(!used.has(item.seq)){
      extra++;
      exceptions.push([item.tag,item.date,'unmatched tagged log',item.time]);
    }
    const groups=new Map();
    for(const row of rows){
      if(!groups.has(row.tag))groups.set(row.tag,[]);
      groups.get(row.tag).push(row);
    }
    const sites=Array.from(groups,([tag,items])=>({tag,...metrics(items)})).sort((a,b)=>a.tag.localeCompare(b.tag));
    const total=metrics(rows);
    const stats=[['group','probe','mode','scheduled','exact_log','reported','paired','scored','elevated_reports','elevated_unpaired','timed_pairs','seconds_saved','standard_tp','standard_fp','standard_fn','standard_tn','review_tp','review_fp','review_fn','review_tn','elevated_unscored']];
    for(const c of [total,...sites]){
      const {standard:a,review:b}=c;
      stats.push([c.tag||'ALL',[...methods][0]||'',us?'US retrospective':'log only',c.scheduled,c.logged,c.labeled,c.paired,c.scored,c.elevated,c.unpairedElevated,c.timed,c.timed?+c.seconds.toFixed(2):'',
        ...(us&&c.scored?[a.tp,a.fp,a.fn,a.tn,b.tp,b.fp,b.fn,b.tn,b.unscoredElevated]:Array(9).fill(''))]);
    }
    return {total,sites,us,probe:[...methods][0]||'',extra,paired3,repeats:data.repeats,unique:data.seen,visible:data.visible,untagged:data.untagged,
      files:{draft:csv(draft),issues:csv(exceptions),paired:csv(pairing),summary:csv(stats)}};
  }
  return {plan,ledger,backups,run,header,pairsHeader};
}
if(typeof module!=='undefined')module.exports=pilotTools;
