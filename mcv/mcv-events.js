/* AskManchester events feed. Times are displayed in Europe/London. */
(function(root){
'use strict';
const API_URL='https://api.askmanchester.co.uk/api/v1/events?town=manchester&verified_only=false&manchester_only=true&limit=200&offset=0';
const zone='Europe/London';
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const clockFormat=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fullFormat=new Intl.DateTimeFormat('en-GB',{timeZone:zone,weekday:'short',day:'numeric',month:'short',year:'numeric'});
function day(value){
  if(typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value))return value;
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return '';
  const parts=Object.fromEntries(dayFormat.formatToParts(date).map(part=>[part.type,part.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
function addDays(value,amount){
  const date=new Date(value+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}
function escape(value){
  return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function safeUrl(value){
  try{
    const url=new URL(value);
    return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';
  }catch{return '';}
}
function midnightPlaceholder(value){
  const date=new Date(value);
  return Number.isFinite(date.getTime())&&date.getUTCHours()===0&&date.getUTCMinutes()===0&&date.getUTCSeconds()===0;
}
function rowsFrom(items){
  if(!Array.isArray(items))throw Error('Events response did not contain a results array');
  return items.map(raw=>{
    if(!raw||raw.id==null||!raw.start_date||!Number.isFinite(Date.parse(raw.start_date)))return null;
    const start=String(raw.start_date),startMs=Date.parse(start);
    const timeUnknown=midnightPlaceholder(start);
    const endValue=raw.end_date?String(raw.end_date):'';
    const endMs=endValue?Date.parse(endValue):NaN;
    const hasEnd=!timeUnknown&&Number.isFinite(endMs)&&endMs>startMs&&!midnightPlaceholder(endValue);
    const categories=Array.isArray(raw.categories)?raw.categories.filter(value=>typeof value==='string'&&value.trim()):[];
    const locationName=String(raw.location_name||'').trim();
    const address=String(raw.address||'').trim();
    const venueName=locationName||address||'Location not supplied';
    const status=String(raw.status||'active').toLowerCase();
    return {
      id:String(raw.id),
      event:{
        id:String(raw.id),name:String(raw.title||'Untitled event'),description:String(raw.description||''),
        categories,eventType:String(raw.event_type||''),tags:Array.isArray(raw.tags)?raw.tags:[],
        organiser:String(raw.organiser||''),ageRestriction:String(raw.age_restriction||''),
        imageUrl:safeUrl(raw.image_url),sourceUrl:safeUrl(raw.source_url),
        verificationStatus:String(raw.verification_status||'unverified'),
        status,cancelled:/^(cancelled|canceled|removed)$/i.test(status),
        isFree:raw.is_free===true?true:raw.is_free===false?false:null,
        priceMin:raw.price_min==null||raw.price_min===''?null:Number(raw.price_min),
        currency:/^[A-Za-z]{3}$/.test(String(raw.currency||''))?String(raw.currency).toUpperCase():'GBP'
      },
      place:{
        id:(locationName||address||'event-'+raw.id).toLocaleLowerCase('en-GB'),
        name:venueName,town:String(raw.town||'Manchester'),
        address,postcode:String(raw.postcode||'')
      },
      start,end:hasEnd?endValue:null,date:day(start),finishDate:hasEnd?day(endValue):null,
      timeUnknown,cancelled:/^(cancelled|canceled|removed)$/i.test(status)
    };
  }).filter(Boolean);
}
function filterRows(rows,filters={}){
  const query=String(filters.query||'').trim().toLocaleLowerCase('en-GB');
  return rows.filter(row=>{
    const lastDate=row.finishDate||row.date;
    if(filters.from&&lastDate<filters.from)return false;
    if(filters.to&&row.date>filters.to)return false;
    if(filters.category&&!row.event.categories.includes(filters.category))return false;
    if(filters.venue&&row.place.id!==filters.venue)return false;
    if(filters.price==='free'&&row.event.isFree!==true)return false;
    if(filters.price==='paid'&&row.event.isFree!==false&&!(row.event.priceMin>0))return false;
    if(filters.price==='unknown'&&(row.event.isFree!==null||row.event.priceMin!=null))return false;
    const searchable=[
      row.event.name,row.event.description,row.event.eventType,...row.event.categories,
      ...row.event.tags,row.event.organiser,row.place.name,row.place.address,row.place.town
    ].join(' ').toLocaleLowerCase('en-GB');
    return !query||searchable.includes(query);
  }).sort((a,b)=>{
    if(filters.sort==='title')return a.event.name.localeCompare(b.event.name);
    return Date.parse(a.start)-Date.parse(b.start)||a.event.name.localeCompare(b.event.name);
  });
}
function priceLabel(row){
  if(row.event.isFree===true)return 'Free';
  if(Number.isFinite(row.event.priceMin)){
    try{return 'From '+new Intl.NumberFormat('en-GB',{style:'currency',currency:row.event.currency}).format(row.event.priceMin);}
    catch{return 'From '+row.event.currency+' '+row.event.priceMin.toFixed(2);}
  }
  return row.event.isFree===false?'Paid · price not listed':'Price not supplied';
}
function verificationLabel(value){
  if(value==='verified')return 'Verified';
  if(value==='venue_verified')return 'Venue verified';
  return 'Unverified listing';
}
function timing(row,now=Date.now()){
  const state=row.cancelled?'Cancelled':row.timeUnknown?'Time not supplied':Date.parse(row.start)>now?'Upcoming':row.end&&Date.parse(row.end)>now?'In progress':row.end?'Finished':'Started · end time not supplied';
  return {
    start:row.timeUnknown?'Time not supplied':clockFormat.format(new Date(row.start)),
    finish:row.end?'Ends '+clockFormat.format(new Date(row.end))+(row.finishDate!==row.date?' · '+fullFormat.format(new Date(row.end)):''):'',
    state
  };
}
function card(row,now=Date.now()){
  const times=timing(row,now);
  const image=row.event.imageUrl?'<img class="event-image" src="'+escape(row.event.imageUrl)+'" alt="" loading="lazy" decoding="async">':'';
  const categories=row.event.categories.length?row.event.categories.join(' · '):(row.event.eventType||'Event');
  const address=[row.place.address,row.place.postcode].filter(Boolean).join(', ');
  const tags=row.event.tags.length?'<p class="detail-small event-tags">'+escape(row.event.tags.join(' · '))+'</p>':'';
  const organiser=row.event.organiser?'<p><strong>Organiser:</strong> '+escape(row.event.organiser)+'</p>':'';
  const age=row.event.ageRestriction?'<p><strong>Age guidance:</strong> '+escape(row.event.ageRestriction)+'</p>':'';
  const eventType=row.event.eventType?'<p class="event-type">'+escape(row.event.eventType)+'</p>':'';
  const source=row.event.sourceUrl?'<div class="event-links"><a class="button" href="'+escape(row.event.sourceUrl)+'" target="_blank" rel="noopener noreferrer">View event listing ↗</a></div>':'';
  const finish=times.finish?'<span>'+escape(times.finish)+'</span>':'<span>End time not supplied</span>';
  return '<article class="event-card'+(row.cancelled?' event-cancelled':'')+'">'+image+
    '<div class="event-card-head"><span class="event-category">'+escape(categories)+'</span><span class="event-state">'+escape(verificationLabel(row.event.verificationStatus))+'</span></div>'+
    '<h3>'+escape(row.event.name)+'</h3>'+eventType+
    '<p class="event-venue">'+escape(row.place.name)+'</p>'+
    '<div class="event-performance-time"><time datetime="'+escape(row.start)+'">'+escape(fullFormat.format(new Date(row.date+'T12:00:00Z')))+' · '+escape(times.start)+'</time>'+finish+'</div>'+
    '<dl class="event-facts"><div><dt>Price</dt><dd>'+escape(priceLabel(row))+'</dd></div>'+
    (row.event.ageRestriction?'<div><dt>Age guidance</dt><dd>'+escape(row.event.ageRestriction)+'</dd></div>':'')+'</dl>'+
    '<details class="event-more"><summary>Event details</summary><p>'+escape(row.event.description||'No description supplied.')+'</p>'+
    (address?'<p><strong>Listed address:</strong> '+escape(address)+'</p>':'')+organiser+age+tags+source+'</details></article>';
}
root.MCVEvents={day,addDays,rowsFrom,filterRows,timing,card,priceLabel};
if(!root.document)return;
const $=id=>root.document.getElementById(id);
const state={data:null,rows:[],error:'',checkedAt:0,busy:false,limit:24};
const active=()=>root.location.hash==='#events';
function filters(){
  return {
    from:$('events-from').value,to:$('events-to').value,
    query:$('events-search').value,category:$('events-category').value,
    venue:$('events-venue').value,price:$('events-price').value,
    sort:$('events-sort').value
  };
}
function render(){
  if(!active())return;
  const status=$('events-status');
  if(state.busy&&!state.data){status.textContent='Loading Manchester events from AskManchester…';return;}
  if(!state.data){
    status.textContent=state.error||'No events have been received yet.';
    $('events-list').innerHTML='';
    $('events-more').hidden=true;
    $('events-result-count').textContent='— events';
    $('events-venue-count').textContent='— venues';
    $('events-time-count').textContent='— with start times';
    return;
  }
  const received=new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(state.data.fetchedAt));
  const warning=Boolean(state.error||state.data.truncated||state.data.invalidCount);
  status.classList.toggle('events-warning',warning);
  const coverage=state.data.truncated
    ?'Loaded '+state.rows.length.toLocaleString('en-GB')+' of '+state.data.total.toLocaleString('en-GB')+' listings.'
    :state.rows.length.toLocaleString('en-GB')+' listings loaded.';
  status.textContent=(state.error?'Refresh failed — showing the last successful data. ':'')+
    'AskManchester API · '+coverage+' Retrieved '+received+'.'+
    (state.data.invalidCount?' '+state.data.invalidCount+' incomplete records were skipped.':'');
  const f=filters();
  if(f.from&&f.to&&f.from>f.to){
    $('events-list').innerHTML='<p class="placeholder">Choose an end date on or after the start date.</p>';
    $('events-more').hidden=true;return;
  }
  const rows=filterRows(state.rows,f),shown=rows.slice(0,state.limit);
  $('events-result-count').textContent=rows.length.toLocaleString('en-GB')+' events';
  $('events-venue-count').textContent=new Set(rows.map(row=>row.place.id)).size.toLocaleString('en-GB')+' venues';
  $('events-time-count').textContent=rows.filter(row=>!row.timeUnknown).length.toLocaleString('en-GB')+' with start times';
  $('events-list').innerHTML=shown.length?shown.map(row=>card(row)).join(''):'<p class="placeholder">No events match these filters in the current Manchester listings.</p>';
  $('events-more').hidden=shown.length>=rows.length;
  $('events-more').textContent='Show more ('+shown.length.toLocaleString('en-GB')+' of '+rows.length.toLocaleString('en-GB')+')';
}
function options(){
  const categories=[...new Set(state.rows.flatMap(row=>row.event.categories))].sort((a,b)=>a.localeCompare(b));
  const venues=[...new Map(state.rows.map(row=>[row.place.id,row.place])).values()].sort((a,b)=>a.name.localeCompare(b.name));
  for(const [id,values,placeholder] of [
    ['events-category',categories.map(name=>({id:name,name})),'All categories'],
    ['events-venue',venues,'All venues']
  ]){
    const element=$(id),selected=element.value;
    element.innerHTML='<option value="">'+placeholder+'</option>'+values.map(row=>'<option value="'+escape(row.id)+'">'+escape(row.name)+'</option>').join('');
    if(values.some(row=>row.id===selected))element.value=selected;
  }
}
function urlForOffset(offset){
  const url=new URL(API_URL);url.searchParams.set('offset',String(offset));return url.href;
}
async function fetchPage(offset){
  const response=await root.MCVSite.fetch(urlForOffset(offset),{
    headers:{Accept:'application/json'},cache:'no-store',timeoutMs:20000
  });
  if(!response.ok)throw Error('AskManchester API HTTP '+response.status+' at offset '+offset);
  const data=await response.json();
  if(!data||!Array.isArray(data.results)||!data.page||!Number.isFinite(Number(data.page.total))||!Number.isFinite(Number(data.page.limit)))throw Error('Unexpected AskManchester response at offset '+offset);
  if(Number(data.page.offset)!==offset)throw Error('AskManchester returned the wrong page offset');
  return data;
}
async function load(force=false){
  if(state.busy||(!force&&state.checkedAt&&Date.now()-state.checkedAt<10*60000))return;
  state.busy=true;
  $('events-refresh').disabled=true;
  render();
  try{
    const first=await fetchPage(0);
    const total=Math.max(0,Number(first.page.total));
    const pageSize=Math.max(1,Number(first.page.limit));
    const maxPages=20;
    const wantedPages=Math.max(1,Math.ceil(total/pageSize));
    const pageCount=Math.min(wantedPages,maxPages);
    const offsets=Array.from({length:pageCount-1},(_,index)=>(index+1)*pageSize);
    const remaining=await Promise.all(offsets.map(fetchPage));
    const allPages=[first,...remaining];
    const unique=new Map();
    let receivedItems=0;
    for(const page of allPages){
      receivedItems+=page.results.length;
      for(const event of page.results)if(event&&event.id!=null)unique.set(String(event.id),event);
    }
    const raw=[...unique.values()],rows=rowsFrom(raw);
    state.rows=rows;
    state.data={
      total,loaded:raw.length,fetchedAt:Date.now(),
      truncated:pageCount<wantedPages,invalidCount:raw.length-rows.length
    };
    state.error='';
    options();
  }catch(error){
    state.error='Unable to refresh AskManchester events: '+String(error.message||error);
  }finally{
    state.checkedAt=Date.now();
    state.busy=false;
    $('events-refresh').disabled=false;
    render();
  }
}
function selectView(event){
  if(active()){
    render();load();
  }
  if(event?.type==='hashchange')root.scrollTo({top:0,behavior:'auto'});
}
function setup(){
  const today=day(Date.now());
  $('events-from').value=today;
  $('events-to').value=today;
  $('events-refresh').addEventListener('click',()=>load(true));
  $('events-more').addEventListener('click',()=>{state.limit+=24;render();});
  for(const id of ['events-search','events-from','events-to','events-category','events-venue','events-price','events-sort']){
    $(id).addEventListener(id==='events-search'?'input':'change',()=>{state.limit=24;render();});
  }
  root.document.querySelectorAll('[data-events-range]').forEach(button=>button.addEventListener('click',()=>{
    const today=day(Date.now()),range=button.dataset.eventsRange;
    $('events-from').value=range==='tomorrow'?addDays(today,1):today;
    $('events-to').value=range==='future'?'':range==='week'?addDays(today,6):$('events-from').value;
    state.limit=24;render();
  }));
  root.addEventListener('hashchange',selectView);
  selectView();
  root.setInterval(()=>{if(active()&&!root.document.hidden){render();load();}},60000);
}
if(root.document.readyState!=='complete')root.document.addEventListener('DOMContentLoaded',setup,{once:true});
else setup();
})(typeof window!=='undefined'?window:globalThis);
