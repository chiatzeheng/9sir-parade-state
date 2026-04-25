'use strict';
/* ════════════════════════════════════════════════════════
   app.js — Parade State Dashboard
   OPS  = daily camp operations, ALL personnel, 3 day cards
   TRAINING = commander-created exercises, CBT personnel
════════════════════════════════════════════════════════ */

// ── State ─────────────────────────────────────────────────────────────────────
const S = {
  page:        'ops',
  subview:     null,       // { mode:'ops'|'trn', exId, date, dayNumber }
  // OPS
  opsConfig:   null,       // { unitName, abbreviation, startDate, totalDays, submitTime, opsRequirement }
  allPersonnel:[],         // all soldiers (used for OPS)
  // Training
  trainingExs: [],
  selTraining: null,       // selected training exercise
  exPersonnel: {},         // { exId: [persons] }
  // Shared day data — keyed by `${exId}_${date}`  (OPS uses exId='OPS')
  dayData:     {},
  pending:     [],
  filterType:  'ALL',
};

// ── Helpers ───────────────────────────────────────────────────────────────────
const pad2   = n => String(n).padStart(2,'0');
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function todayDDMMYY() {
  const n=new Date(); return `${pad2(n.getDate())}${pad2(n.getMonth()+1)}${String(n.getFullYear()).slice(2)}`;
}
function parseDate(s) {
  return new Date(2000+parseInt(s.slice(4,6)),parseInt(s.slice(2,4))-1,parseInt(s.slice(0,2)));
}
function getDatesInRange(rangeStr) {
  if (!rangeStr || !rangeStr.includes('-')) return [];
  const [s, e] = rangeStr.split('-');
  if (s.length !== 6 || e.length !== 6) return [];
  const start = parseDate(s);
  const end = parseDate(e);
  start.setHours(0,0,0,0); end.setHours(0,0,0,0);
  if (isNaN(start) || isNaN(end) || start > end) return [];
  const dates = [];
  let cur = new Date(start);
  while (cur <= end) {
    dates.push(`${pad2(cur.getDate())}${pad2(cur.getMonth()+1)}${String(cur.getFullYear()).slice(2)}`);
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}
function fmtShort(s) { if(!s||s.length<6) return '—'; return `${parseInt(s.slice(0,2))} ${MONTHS[parseInt(s.slice(2,4))-1]}`; }
function fmtFull(s)  { if(!s||s.length<6) return '—'; return `${parseInt(s.slice(0,2))} ${MONTHS[parseInt(s.slice(2,4))-1]} ${2000+parseInt(s.slice(4,6))}`; }
function opsDays(cfg) {
  const start = parseDate(cfg.startDate);
  start.setHours(0,0,0,0);
  const today = new Date();
  today.setHours(0,0,0,0);

  const diffDays = Math.max(0, Math.floor((today - start) / 86400000));
  const currentDayNum = diffDays + 1; 
  
  const blockIndex = Math.floor((currentDayNum - 1) / 3);
  
  const days = [];
  for (let i = 0; i < 3; i++) {
    const targetDayNum = (blockIndex * 3) + i + 1;
    const d = new Date(start);
    d.setDate(start.getDate() + targetDayNum - 1);
    
    days.push({
      dayNumber: targetDayNum,
      date: `${pad2(d.getDate())}${pad2(d.getMonth()+1)}${String(d.getFullYear()).slice(2)}`
    });
  }
  return days;
}
function exDays(ex) {
  const start=parseDate(ex.startDate); const days=[];
  for(let i=0;i<ex.totalDays;i++){
    const d=new Date(start); d.setDate(d.getDate()+i);
    days.push({dayNumber:i+1, date:`${pad2(d.getDate())}${pad2(d.getMonth()+1)}${String(d.getFullYear()).slice(2)}`});
  }
  return days;
}
function dkey(exId,date) { return `${exId}_${date}`; }
function isWeekend(dateStr) {
  const d = parseDate(dateStr);
  return d.getDay() === 0 || d.getDay() === 6;
}

function counts(exId, date) {
  const dd = S.dayData[dkey(exId,date)]||{};
  const statuses = dd.statuses||{};
  let persons = exId==='OPS' ? S.allPersonnel : (S.exPersonnel[exId]||[]);
  
  if (exId === 'OPS') {
    const activeTeam = dd.dailyState?.activeTeam || 'BOTH';
    const weekend = isWeekend(date);
    persons = persons.filter(p => {
       if (!p.shiftGroup || p.shiftGroup === 'ALL') return !weekend;
       if (activeTeam === 'BOTH') return true;
       return p.shiftGroup === activeTeam;
    });
  }

  const c = { PRESENT_COMD: 0, PRESENT_CBT: 0, PRESENT_SVC: 0, TOTAL_COMD: 0, TOTAL_CBT: 0, TOTAL_SVC: 0 };
  
  // Detachment Maps
  const dets = dd.dailyState?.detachments || [];
  const detIds = new Set(dets.map(d => d.personnelId));

  // Base Logic
  for (const p of persons) {
    if (p.role === 'COMD') c.TOTAL_COMD++;
    else if (p.type === 'CBT') c.TOTAL_CBT++;
    else c.TOTAL_SVC++;

    if (detIds.has(p.id)) {
      c['DETACHED'] = (c['DETACHED']||0) + 1;
      continue;
    }

    const s = statuses[p.id];
    if (!s) {
      if (p.role === 'COMD') c.PRESENT_COMD++;
      else if (p.type === 'CBT') c.PRESENT_CBT++;
      else c.PRESENT_SVC++;
    } else {
      c[s.status] = (c[s.status]||0) + 1;
    }
  }

  // Appending Attachments natively 
  const atts = dd.dailyState?.attachments || [];
  for (const a of atts) {
    // We strictly use type for attachment payload
    if (a.type === 'CBT') { c.PRESENT_CBT++; c.TOTAL_CBT++; }
    else { c.PRESENT_SVC++; c.TOTAL_SVC++; }
  }

  return c;
}
const esc = s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// ── Toast / Modal ─────────────────────────────────────────────────────────────
function toast(msg, type='info'){
  const colors = { info: 'var(--blue)', success: 'var(--s-present)', error: 'var(--s-ma)' };
  if(typeof Toastify !== 'undefined') {
    Toastify({
      text: msg, duration: 3000, gravity: "bottom", position: "right",
      style: { background: (colors[type] || 'var(--card)'), color: 'white', borderRadius: "6px", fontSize: "13px", fontWeight: "600", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }
    }).showToast();
  }
}
const Modal={
  show(title,body,footer='',lg=false){
    document.getElementById('modal-title').textContent=title;
    document.getElementById('modal-body').innerHTML=body;
    document.getElementById('modal-footer').innerHTML=footer;
    document.getElementById('modal').className=lg?'modal modal-lg':'modal';
    document.getElementById('modal-overlay').removeAttribute('hidden');
  },
  hide(){document.getElementById('modal-overlay').setAttribute('hidden','');},
};
document.getElementById('modal-close').onclick=()=>Modal.hide();
document.getElementById('modal-overlay').addEventListener('click',e=>{if(e.target.id==='modal-overlay')Modal.hide();});

// ── Router ────────────────────────────────────────────────────────────────────
function navigate(page){
  S.page=page; S.subview=null; S.selTraining=null; S.filterType='ALL';
  document.querySelectorAll('.sb-link').forEach(l=>l.classList.remove('active'));
  const el=document.getElementById(`nav-${page}`); if(el)el.classList.add('active');
  renderPage();
}
document.querySelectorAll('.sb-link').forEach(l=>l.addEventListener('click',()=>navigate(l.dataset.page)));
function renderPage(){({ops,training,pending:pendingPage,personnel,settings})[S.page]?.();}

// ── Data Loading ──────────────────────────────────────────────────────────────
async function loadAll(){
  if (!localStorage.getItem('commanderSignature')) {
    const sig = prompt('Ops Room Identity (e.g. CPT Lee):');
    if (sig) localStorage.setItem('commanderSignature', sig);
  }
  const [cfg,allP,trEx,pend]=await Promise.all([
    API.getOpsConfig().catch(()=>null),
    API.getPersonnel().catch(()=>[]),
    API.getExercises().catch(()=>[]).then(exs=>exs.filter(e=>e.exerciseType==='TRAINING')),
    API.getPending().catch(()=>[]),
  ]);
  S.opsConfig    = cfg;
  S.allPersonnel = allP;
  S.trainingExs  = trEx;
  S.pending      = pend;

  // Pre-assign personnel per training exercise
  for(const ex of trEx){
    S.exPersonnel[ex.id]=allP.filter(p=>(p.exerciseIds||[]).includes(ex.id));
  }
  // OPS uses ALL personnel
  S.exPersonnel['OPS']=allP;

  // Load day data for OPS if configured
  if(cfg) await Promise.all(opsDays(cfg).map(({date})=>refreshDay('OPS',date)));

  updateSidebar();
}

async function refreshDay(exId,date){
  try{
    const data=await API.getDailyState(exId,date);
    const sm={};for(const s of data.statuses||[])sm[s.personnelId]=s;
    S.dayData[dkey(exId,date)]={dailyState:data.dailyState||{},statuses:sm};
  }catch(_){S.dayData[dkey(exId,date)]={dailyState:{},statuses:{}};}
}

function updateSidebar(){
  const u=document.getElementById('sb-unit');
  if(u) u.textContent=S.opsConfig?.unitName||'Not configured';
  const pc=document.getElementById('pending-count');
  if(pc){pc.textContent=S.pending.length;pc.style.display=S.pending.length?'inline':'none';}
}

window.updateShift = async (exId, date, val) => {
   try {
     const dd = S.dayData[dkey(exId,date)]?.dailyState || {};
     await API.saveDailyStateMeta(exId, date, { ...dd, activeTeam: val });
     toast('Shift updated', 'success');
     await refreshDay(exId, date);
     if(S.subview) renderDayDetail();
     else ops();
   } catch(e) { toast(e.message, 'error'); }
};

// ══════════════════════════════════════════════════════
//  OPS PAGE  — 3 day cards, ALL personnel
// ══════════════════════════════════════════════════════
async function ops(){
  if(S.subview?.mode==='ops') return renderDayDetail();
  const el=document.getElementById('main');

  if(!S.opsConfig){
    el.innerHTML=`
      <div class="ph"><div class="ph-left">
        <div class="ph-title">Daily Operations</div>
        <div class="ph-sub">Configure your camp details to get started</div>
      </div></div>
      <div style="background:var(--card);border:1px solid var(--border-2);border-radius:var(--r-lg);padding:32px;max-width:520px">
        ${opsConfigForm(null)}
        <div style="display:flex;gap:8px;margin-top:4px">
          <button class="btn btn-primary" onclick="saveOpsConfig()">Save &amp; Start</button>
        </div>
      </div>`;
    return;
  }

  const cfg   = S.opsConfig;
  const days  = opsDays(cfg);
  const today = todayDDMMYY();
  const pend  = S.pending.length;

  el.innerHTML=`
    <div class="ph">
      <div class="ph-left">
        <div class="ph-title">${cfg.unitName}</div>
        <div class="ph-sub">
          <span class="type-badge type-badge-ops">Daily Ops</span>
          ${fmtShort(cfg.startDate)} &ndash; ${fmtFull(days[days.length-1]?.date)}
          &nbsp;&middot;&nbsp; ${S.allPersonnel.length} personnel
        </div>
      </div>
      <div class="ph-actions">
        <button class="btn btn-default btn-sm" onclick="showOpsConfigModal()">Edit Config</button>
      </div>
    </div>
    ${pend?`<div class="banner">${pend} trooper report${pend>1?'s':''} awaiting approval<button class="banner-btn" onclick="navigate('pending')">Review</button></div>`:''}
    <div class="day-grid">${days.map(d=>renderDayCard('OPS',d,today)).join('')}</div>`;
}

function renderDayCard(exId,{date,dayNumber},today){
  const dd     = S.dayData[dkey(exId,date)]||{statuses:{}};
  const locked = dd.dailyState?.locked||false;
  const isT    = date===today;
  const c      = counts(exId,date);
  let totalPersons = (exId==='OPS'?S.allPersonnel:S.exPersonnel[exId]||[]);
  if (exId === 'OPS') {
    const activeTeam = dd.dailyState?.activeTeam || 'BOTH';
    const weekend = isWeekend(date);
    totalPersons = totalPersons.filter(p => {
       if (!p.shiftGroup || p.shiftGroup === 'ALL') return !weekend;
       if (activeTeam === 'BOTH') return true;
       return p.shiftGroup === activeTeam;
    });
  }
  const totalObj = c.TOTAL_COMD !== undefined ? `${c.TOTAL_COMD}/${c.TOTAL_CBT}/${c.TOTAL_SVC}` : totalPersons.length;
  const presentObj = c.PRESENT_COMD !== undefined ? `${c.PRESENT_COMD}/${c.PRESENT_CBT}/${c.PRESENT_SVC}` : (c.PRESENT||0);
  const presentDesc = c.PRESENT_COMD !== undefined ? `(${c.PRESENT_COMD} COMD, ${c.PRESENT_CBT} COMBATANTS, ${c.PRESENT_SVC} SERVICE)` : '';

  const RANKS = ['PTE','LCP','CPL','3SG','2SG','SSG','MSG','1SG','SMS','WO','2WO','1WO','MWO','SWO','CWO','2LT','LT','CPT','MAJ','LTC','COL'];
  
  const detIds = new Set((dd.dailyState?.detachments || []).map(d => d.personnelId));

  const absenteeProfiles = totalPersons.filter(p => {
    if (detIds.has(p.id)) return true;
    const s = dd.statuses[p.id];
    return s && s.status !== 'PRESENT';
  }).sort((a,b) => {
    const rA = RANKS.indexOf(a.rank);
    const rB = RANKS.indexOf(b.rank);
    return rB - rA; // Descending Rank (highest/COL first)
  });

  const sliced = absenteeProfiles.slice(0, 8);
  const overflow = absenteeProfiles.length - 8;

  let absentRows = sliced.map(p => {
    const isDet = detIds.has(p.id);
    const st = isDet ? 'DETACHED' : dd.statuses[p.id].status;
    return `<div class="dc-stat-row"><span class="dc-stat-key">${p.rank} ${p.name}</span><span class="dc-stat-val" style="color:var(--s-${st.toLowerCase()},'var(--tx)')">${st}</span></div>`;
  }).join('');

  if (overflow > 0) {
    absentRows += `<div class="dc-stat-row" style="margin-top:4px"><span class="dc-stat-key" style="color:var(--tx-3)">+ ${overflow} more</span></div>`;
  }

  return `<div class="day-card${isT?' is-today':''}">
    <div class="dc-header">
      <span class="dc-day-num">Day ${dayNumber}</span>
      ${locked?'<span class="dc-locked-badge">Locked</span>':''}
    </div>
    <div class="dc-date">${fmtShort(date)}</div>
    <div class="dc-date-full">${fmtFull(date)}</div>
    <div class="dc-strength">
      <div class="dc-strength-nums">
        <span class="dc-strength-present" style="font-size:24px">${presentObj}</span>
      </div>
      <div class="dc-strength-label" style="font-size:10px;text-transform:uppercase;color:var(--tx-3)">${presentDesc}</div>
    </div>
    <div class="dc-statuses">${absentRows||'<div class="dc-all-present">All present</div>'}</div>
    <div class="dc-actions">
      <button class="btn btn-default btn-sm" onclick="viewDay('${exId}','${date}',${dayNumber},'ops')">View</button>
      <button class="btn btn-ghost btn-sm" onclick="genParade('${exId}','${date}')">Generate</button>
    </div>
  </div>`;
}

// ── OPS Config ────────────────────────────────────────────────────────────────
function opsConfigForm(cfg){
  return `
    <div class="form-row">
      <div class="form-group"><label>Unit / Camp Name</label><input id="oc-name" value="${cfg?.unitName||''}" placeholder="RIFLE RANGE ROAD CAMP"/></div>
      <div class="form-group"><label>Abbreviation</label><input id="oc-abbr" value="${cfg?.abbreviation||''}" placeholder="RRRC"/></div>
    </div>
    <div class="form-group"><label>Start Date (DDMMYY)</label><input id="oc-start" value="${cfg?.startDate||''}" placeholder="110426"/></div>`;
}

function showOpsConfigModal(){
  Modal.show('Edit Ops Configuration', opsConfigForm(S.opsConfig),
    `<button class="btn btn-default" onclick="Modal.hide()">Cancel</button>
     <button class="btn btn-primary" onclick="saveOpsConfig()">Save</button>`);
}

async function saveOpsConfig(){
  const data={
    unitName:     document.getElementById('oc-name')?.value?.toUpperCase(),
    abbreviation: document.getElementById('oc-abbr')?.value?.toUpperCase(),
    startDate:    document.getElementById('oc-start')?.value,
    opsRequirement: { comd: 1, cbt: 4, svc: 3 }
  };
  if(!data.unitName||!data.startDate){toast('Unit name and start date required','error');return;}
  try{
    await API.saveOpsConfig(data);
    Modal.hide(); toast('OPS configured','success');
    S.opsConfig=data;
    S.exPersonnel['OPS']=S.allPersonnel;
    await Promise.all(opsDays(data).map(({date})=>refreshDay('OPS',date)));
    ops();
  }catch(err){toast(err.message,'error');}
}

// ══════════════════════════════════════════════════════
//  TRAINING PAGE
// ══════════════════════════════════════════════════════
async function training(){
  if(S.subview?.mode==='trn') return renderDayDetail();
  if(S.selTraining) return renderTrainingDays();
  const el=document.getElementById('main');
  const list=S.trainingExs;
  el.innerHTML=`
    <div class="ph">
      <div class="ph-left">
        <div class="ph-title">Training Exercises</div>
        <div class="ph-sub">${list.length} exercise${list.length!==1?'s':''} &nbsp;&middot;&nbsp; CBT personnel only</div>
      </div>
      <div class="ph-actions">
        <button class="btn btn-primary" onclick="showExerciseModal()">New Exercise</button>
      </div>
    </div>
    ${list.length ? `<div class="ex-list">${list.map(renderExCard).join('')}</div>` : `
    <div class="empty">
      <div class="empty-icon">&#9670;</div>
      <div class="empty-title">No training exercises</div>
      <div class="empty-sub">Create a training exercise for field exercises, ranges, etc.</div>
    </div>`}`;
}

function renderExCard(ex){
  const persons=S.exPersonnel[ex.id]||[];
  return `<div class="ex-card" onclick="selectTraining('${ex.id}')">
    <div class="ex-card-main">
      <div class="ex-card-name">${ex.name}</div>
      <div class="ex-card-meta">${fmtShort(ex.startDate)} &ndash; ${fmtFull(ex.endDate)} &nbsp;&middot;&nbsp; ${ex.totalDays} days &nbsp;&middot;&nbsp; ${persons.length} CBT personnel</div>
    </div>
    <div class="ex-card-status" style="display:flex;align-items:center;gap:8px">
      <span class="type-badge type-badge-trn">Training</span>
      <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();showExerciseModal('${ex.id}')">Edit</button>
      <button class="btn btn-danger btn-sm" onclick="event.stopPropagation();deleteEx('${ex.id}')">Delete</button>
    </div>
  </div>`;
}

async function selectTraining(exId){
  S.selTraining=S.trainingExs.find(e=>e.id===exId)||null;
  if(!S.selTraining)return;
  if(!S.exPersonnel[exId]) S.exPersonnel[exId]=S.allPersonnel.filter(p=>(p.exerciseIds||[]).includes(exId));
  await Promise.all(exDays(S.selTraining).map(({date})=>refreshDay(exId,date)));
  renderTrainingDays();
}

function renderTrainingDays(){
  const el=document.getElementById('main');
  const ex=S.selTraining;
  const days=exDays(ex);
  const today=todayDDMMYY();
  el.innerHTML=`
    <div class="back-btn" onclick="backToTraining()">&#8592; Training Exercises</div>
    <div class="ph">
      <div class="ph-left">
        <div class="ph-title">${ex.name}</div>
        <div class="ph-sub"><span class="type-badge type-badge-trn">Training</span> ${fmtShort(ex.startDate)} &ndash; ${fmtFull(ex.endDate)}</div>
      </div>
    </div>
    <div class="day-grid">${days.map(d=>renderDayCard(ex.id,d,today)).join('')}</div>`;
}

function backToTraining(){S.selTraining=null;training();}

// ══════════════════════════════════════════════════════
//  DAY DETAIL — shared for OPS and TRAINING
// ══════════════════════════════════════════════════════
function viewDay(exId,date,dayNumber,mode){
  S.subview={mode,exId,date,dayNumber}; S.filterType='ALL'; renderDayDetail();
}

function renderDayDetail(){
  const {mode,exId,date,dayNumber}=S.subview;
  const el=document.getElementById('main');
  const dd=S.dayData[dkey(exId,date)]||{statuses:{}};
  const locked=dd.dailyState?.locked||false;
  const c=counts(exId,date);
  const ex=mode==='ops'?{name:S.opsConfig?.unitName}:S.trainingExs.find(e=>e.id===exId)||{};

  const allP=mode==='ops'?S.allPersonnel:(S.exPersonnel[exId]||[]);
  let personsForShift = allP;
  if(mode === 'ops') {
    const activeTeam = dd.dailyState?.activeTeam || 'BOTH';
    const weekend = isWeekend(date);
    personsForShift = allP.filter(p => {
       if (!p.shiftGroup || p.shiftGroup === 'ALL') return !weekend;
       if (activeTeam === 'BOTH') return true;
       return p.shiftGroup === activeTeam;
    });
  }

  const persons=personsForShift.filter(p=>{
    if(S.filterType==='CBT') return p.type==='CBT';
    if(S.filterType==='SVC') return p.type==='SVC';
    return true;
  });

  const statsLine=Object.entries(c).filter(([,v])=>v>0).map(([k,v])=>`${k}: ${v}`).join(' &middot; ');
  const atts=dd.dailyState?.attachments||[];
  const dets=dd.dailyState?.detachments||[];

  el.innerHTML=`
    <div class="back-btn" onclick="backFromDay()">&#8592; ${mode==='ops'?'Ops Overview':'Training Exercises'}</div>
    <div class="ph">
      <div class="ph-left">
        <div class="ph-title">Day ${dayNumber} &mdash; ${fmtFull(date)}</div>
        <div class="ph-sub">${ex.name} &nbsp;&middot;&nbsp; ${statsLine}</div>
      </div>
      <div class="ph-actions">
        ${locked
          ?`<button class="btn btn-default btn-sm" onclick="unlockDay()">Unlock</button>`
          :`<button class="btn btn-danger btn-sm" onclick="lockDay()">Lock Day</button>`}
        <button class="btn btn-default" onclick="genParade('${exId}','${date}')">Generate</button>
      </div>
    </div>
    <div class="section">
      <div class="section-hd">
        <div class="filter-tabs">
          ${['ALL','CBT','SVC'].map(t=>`<button class="filter-tab${S.filterType===t?' active':''}" onclick="setFilter('${t}')">${t}</button>`).join('')}
        </div>
        <div style="display:flex;gap:8px">
          ${locked?'':`<button class="btn btn-primary btn-sm" id="bulk-btn" onclick="showBulkException()" style="display:none">Bulk Set Status (0)</button><button class="btn btn-default btn-sm" onclick="showAddException()">Add exception</button>`}
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr>${locked?'':'<th style="width:30px"><input type="checkbox" onchange="toggleAllCb(this)"></th>'}<th>Rank</th><th>Name</th><th>Type</th><th>Role</th><th>Status</th><th>Detail</th>${locked?'':'<th></th>'}</tr></thead>
        <tbody id="day-tbody">${persons.length
          ?persons.map(p=>renderPRow(p,dd.statuses,locked)).join('')
          :'<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--tx-3);font-size:12px">No personnel</td></tr>'
        }</tbody>
      </table></div>
    </div>
    <div class="section">
      <div class="section-hd">
        <span class="section-title">Attachments / Detachments</span>
        ${locked?'':`<button class="btn btn-ghost btn-sm" onclick="showAttachModal()">Add</button>`}
      </div>
      ${[...atts.map((a,i)=>({...a,dir:'ATTACHED',i})),...dets.map((d,i)=>({...d,dir:'DETACHED',i}))]
        .map(a=>`<div class="att-item">
          <span class="att-badge ${a.dir==='ATTACHED'?'att-in':'att-out'}">${a.dir}</span>
          <span class="att-label">${a.rank} ${a.name}, ${a.type} &mdash; ${a.fromToUnit} (${a.startDate}&ndash;${a.endDate})</span>
          ${locked?'':`<button class="btn btn-ghost btn-sm" onclick="removeAtt('${a.dir}',${a.i})">Remove</button>`}
        </div>`).join('')||'<p style="font-size:12px;color:var(--tx-3)">None</p>'}
    </div>`;
}

function renderPRow(p,statuses,locked){
  const s=statuses[p.id]; const status=s?.status||'PRESENT';
  let detail='';
  if(status==='MA'||status==='RSO') detail=`${s?.maTime||''} ${s?.maLocation||''}`.trim();
  if(status==='LEAVE') detail=`${s?.leaveType||''} ${s?.leaveDateRange?`(${s.leaveDateRange})`:''}`.trim();
  return `<tr>
    ${locked?'':`<td><input type="checkbox" class="row-chk" value="${p.id}" onchange="updateBulkBtn()"></td>`}
    <td class="mono tx-2" style="font-size:12px">${p.rank}</td>
    <td class="fw-7">${p.name}</td>
    <td class="tx-2 text-sm">${p.type}</td>
    <td class="tx-3" style="font-size:11px">${p.role}</td>
    <td><span class="pill pill-${status}">${status}</span></td>
    <td class="tx-2 text-sm">${detail}</td>
    ${locked?'':`<td><button class="btn btn-ghost btn-sm" onclick="editStatus('${p.id}','${p.rank} ${p.name}','${status}')">Edit</button></td>`}
  </tr>`;
}

function backFromDay(){
  const mode=S.subview?.mode; S.subview=null;
  if(mode==='ops'){ S.page='ops'; ops(); }
  else { S.page='training'; renderTrainingDays(); }
}

function setFilter(t){ S.filterType=t; renderDayDetail(); }

window.toggleAllCb = (el) => {
  document.querySelectorAll('.row-chk').forEach(c => c.checked = el.checked);
  updateBulkBtn();
}
window.updateBulkBtn = () => {
  const cnt = document.querySelectorAll('.row-chk:checked').length;
  const btn = document.getElementById('bulk-btn');
  if(btn) {
    btn.style.display = cnt > 0 ? 'inline-block' : 'none';
    btn.textContent = `Bulk Set Status (${cnt})`;
  }
}
window.showBulkException = () => {
  const ids = Array.from(document.querySelectorAll('.row-chk:checked')).map(c => c.value);
  if(ids.length === 0) return;
  editStatus(ids.join(','), `Bulk Modifying (${ids.length} soldiers)`, 'PRESENT');
}


// ── Edit Status ───────────────────────────────────────────────────────────────
function editStatus(pid,name,cur){
  const {exId,date,dayNumber}=S.subview;
  const s=(S.dayData[dkey(exId,date)]?.statuses||{})[pid]||{};
  Modal.show(`${name}`,`
    <div class="form-group"><label>Status</label>
      <select id="ss" onchange="toggleSF()">
        ${['PRESENT','LEAVE','MA','RSO','RSI','UFD','OTHER'].map(st=>`<option${cur===st?' selected':''}>${st}</option>`).join('')}
      </select>
    </div>
    <div id="sf-leave" class="status-extra${cur==='LEAVE'?' visible':''}">
      <div class="form-group"><label>Leave Type</label><select id="sl">${['OL','OFF','AL','CL'].map(lt=>`<option${s.leaveType===lt?' selected':''}>${lt}</option>`).join('')}</select></div>
      <div class="form-group"><label>Date Range (DDMMYY-DDMMYY)</label><input id="sr" value="${s.leaveDateRange||''}" placeholder="110426-120426"/></div>
    </div>
    <div id="sf-ma" class="status-extra${(cur==='MA'||cur==='RSO')?' visible':''}">
      <div class="form-group"><label>Time</label><input id="st" value="${s.maTime||''}" placeholder="10:30"/></div>
      <div class="form-group"><label>Location</label><input id="sl2" value="${s.maLocation||''}" placeholder="Raffles Medical"/></div>
    </div>
    <div id="sf-other" class="status-extra${cur==='OTHER'?' visible':''}">
      <div class="form-group"><label>Reason</label><input id="so" value="${s.otherReason||''}" placeholder="Reason"/></div>
    </div>
    <div id="sf-date" class="status-extra${cur!=='PRESENT'&&cur!=='LEAVE'?' visible':''}">
      <div class="form-group"><label>Apply Until (DDMMYY) - Auto Propagates</label><input id="se" placeholder="Optional end date"/></div>
    </div>`,
    `<button class="btn btn-default" onclick="Modal.hide()">Cancel</button>
     <button class="btn btn-primary" onclick="saveStatus('${pid}')">Save</button>`
  );
}

function toggleSF(){
  const v=document.getElementById('ss')?.value;
  document.getElementById('sf-leave').classList.toggle('visible',v==='LEAVE');
  document.getElementById('sf-ma').classList.toggle('visible',v==='MA'||v==='RSO');
  document.getElementById('sf-other').classList.toggle('visible',v==='OTHER');
  const dNode = document.getElementById('sf-date');
  if(dNode) dNode.classList.toggle('visible', v!=='PRESENT'&&v!=='LEAVE');
}

async function saveStatus(pid){
  const {exId,date}=S.subview;
  const status=document.getElementById('ss').value;
  const data={status};
  if(status==='LEAVE'){data.leaveType=document.getElementById('sl').value;data.leaveDateRange=document.getElementById('sr').value;}
  if(status==='MA'||status==='RSO'){data.maTime=document.getElementById('st').value;data.maLocation=document.getElementById('sl2').value;}
  if(status==='OTHER')data.otherReason=document.getElementById('so').value;
  const endDate = document.getElementById('se')?.value;
  const dates = (status==='LEAVE' && data.leaveDateRange) ? getDatesInRange(data.leaveDateRange) 
              : (endDate ? getDatesInRange(`${date}-${endDate}`) : [date]);

  const pids = pid.split(',');
  try{
    const reqs = [];
    for(const d of (dates.length ? dates : [date])) {
      for(const id of pids) reqs.push(API.setStatus(exId,d,id,data));
    }
    await Promise.allSettled(reqs);
    await refreshDay(exId,date); Modal.hide(); toast('Updated','success'); renderDayDetail();
  }catch(err){toast(err.message,'error');}
}

function showAddException(){
  const {exId}=S.subview;
  const persons=exId==='OPS'?S.allPersonnel:(S.exPersonnel[exId]||[]);
  Modal.show('Add Exception',`
    <div class="form-group"><label>Soldier</label>
      <select id="ae-pid"><option value="">-- select --</option>
        ${persons.map(p=>`<option value="${p.id}">${p.rank} ${p.name} (${p.type})</option>`).join('')}
      </select>
    </div>
    <div class="form-group"><label>Status</label>
      <select id="ae-s">${['LEAVE','MA','RSO','RSI','UFD','OTHER'].map(s=>`<option>${s}</option>`).join('')}</select>
    </div>`,
    `<button class="btn btn-default" onclick="Modal.hide()">Cancel</button>
     <button class="btn btn-primary" onclick="applyException()">Continue</button>`
  );
}

async function applyException(){
  const pid=document.getElementById('ae-pid').value;
  const status=document.getElementById('ae-s').value;
  if(!pid){toast('Select a soldier','error');return;}
  const persons=S.subview.exId==='OPS'?S.allPersonnel:(S.exPersonnel[S.subview.exId]||[]);
  const p=persons.find(x=>x.id===pid);
  if(p) editStatus(pid,`${p.rank} ${p.name}`,status);
}

// ── Generate ──────────────────────────────────────────────────────────────────
async function genParade(exId,date){
  Modal.show('Parade State','<div class="loading-wrap"><div class="spinner"></div></div>','',true);
  try{
    const data = exId==='OPS' ? await API.getOpsParade(date) : await API.getParade(exId,date);
    document.getElementById('modal-body').innerHTML=`<div class="parade-output" id="pout">${esc(data.text)}</div>`;
    document.getElementById('modal-footer').innerHTML=
      `<button class="btn btn-default" onclick="Modal.hide()">Close</button>
       <button class="btn btn-primary" id="cpb" onclick="copyParade()">Copy</button>`;
  }catch(err){document.getElementById('modal-body').innerHTML=`<p class="text-danger">${err.message}</p>`;}
}
async function copyParade(){
  const t=document.getElementById('pout')?.textContent;if(!t)return;
  await navigator.clipboard.writeText(t);toast('Copied','success');
  const b=document.getElementById('cpb');if(b){b.textContent='Copied';setTimeout(()=>b.textContent='Copy',2000);}
}

// ── Lock / Unlock ─────────────────────────────────────────────────────────────
async function lockDay(){
  const {exId,date}=S.subview;
  if(!confirm('Lock this day? No further edits.'))return;
  try{await API.lockState(exId,date);await refreshDay(exId,date);toast('Locked','success');renderDayDetail();}
  catch(err){toast(err.message,'error');}
}
async function unlockDay(){
  const {exId,date}=S.subview;
  const reason = prompt('Enter legally required reason for unlocking this finalized state (audit log):');
  if (!reason) return;
  try{await API.unlockState(exId,date,reason);await refreshDay(exId,date);toast('Unlocked','info');renderDayDetail();}
  catch(err){toast(err.message,'error');}
}

// ── Attachments ───────────────────────────────────────────────────────────────
function showAttachModal(){
  const persons = S.subview.exId === 'OPS' ? S.allPersonnel : (S.exPersonnel[S.subview.exId]||[]);
  Modal.show('Add Attachment / Detachment',`
    <div class="form-group"><label>Direction</label>
      <select id="ad" onchange="toggleAttType()"><option value="ATTACHED">Attached (coming in)</option><option value="DETACHED">Detached (going out)</option></select>
    </div>
    
    <div id="att-in-fields">
      <div class="form-row">
        <div class="form-group"><label>Rank</label><input id="ar" placeholder="LCP"/></div>
        <div class="form-group"><label>Name</label><input id="an" placeholder="RALPH"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Type</label><select id="at"><option>CBT</option><option>SVC</option></select></div>
        <div class="form-group"><label>From Unit</label><input id="au_in" placeholder="RRRC B"/></div>
      </div>
    </div>

    <div id="att-out-fields" style="display:none">
      <div class="form-group"><label>Soldier</label>
        <select id="a-pid"><option value="">-- select --</option>
          ${persons.map(p=>`<option value="${p.id}">${p.rank} ${p.name} (${p.type})</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label>To Unit</label><input id="au_out" placeholder="HQ 9DIV"/></div>
    </div>
    
    <div class="form-row">
      <div class="form-group"><label>Start (DDMMYY)</label><input id="as" placeholder="090426"/></div>
      <div class="form-group"><label>End (DDMMYY)</label><input id="ae" placeholder="110426"/></div>
    </div>`,
    `<button class="btn btn-default" onclick="Modal.hide()">Cancel</button>
     <button class="btn btn-primary" onclick="saveAtt()">Add</button>`
  );
  window.toggleAttType = () => {
    const isOut = document.getElementById('ad').value === 'DETACHED';
    document.getElementById('att-in-fields').style.display = isOut ? 'none' : 'block';
    document.getElementById('att-out-fields').style.display = isOut ? 'block' : 'none';
  };
}
async function saveAtt(){
  const {exId,date}=S.subview;
  const dir = document.getElementById('ad').value;
  let data = { direction: dir, startDate: document.getElementById('as').value, endDate: document.getElementById('ae').value };
  
  if (dir === 'ATTACHED') {
    data.rank = document.getElementById('ar').value.toUpperCase();
    data.name = document.getElementById('an').value.toUpperCase();
    data.type = document.getElementById('at').value;
    data.fromToUnit = document.getElementById('au_in').value.toUpperCase();
    if(!data.rank||!data.name){toast('Rank and name required','error');return;}
  } else {
    data.personnelId = document.getElementById('a-pid').value;
    data.fromToUnit = document.getElementById('au_out').value.toUpperCase();
    if(!data.personnelId){toast('Select a soldier','error');return;}
    const persons = exId === 'OPS' ? S.allPersonnel : (S.exPersonnel[exId]||[]);
    const p = persons.find(x => x.id === data.personnelId);
    data.rank = p.rank; data.name = p.name; data.type = p.type;
  }

  try{
    await API.addAttachment(exId,date,data);
    if (dir === 'DETACHED' && data.personnelId) {
       const dates = getDatesInRange(`${data.startDate}-${data.endDate}`);
       const statusObj = { status: 'DETACHED', otherReason: `To ${data.fromToUnit}` };
       if(dates.length) await Promise.allSettled(dates.map(d=>API.setStatus(exId,d,data.personnelId,statusObj)));
       else await API.setStatus(exId,date,data.personnelId,statusObj);
    }
    await refreshDay(exId,date); Modal.hide(); toast('Added','success'); renderDayDetail();
  }catch(err){toast(err.message,'error');}
}
async function removeAtt(direction,idx){
  const {exId,date}=S.subview;
  if(!confirm('Remove?'))return;
  const dd = S.dayData[dkey(exId,date)]||{};
  const item = direction === 'DETACHED' ? dd.dailyState?.detachments?.[idx] : null;
  try{
    await API.removeAttachment(exId,date,direction,idx);
    if (item && item.personnelId) {
      const dates = getDatesInRange(`${item.startDate}-${item.endDate}`);
      const statusObj = { status: 'PRESENT' };
      if(dates.length) await Promise.allSettled(dates.map(d=>API.setStatus(exId,d,item.personnelId,statusObj)));
      else await API.setStatus(exId,date,item.personnelId,statusObj);
    }
    await refreshDay(exId,date); toast('Removed','success'); renderDayDetail();
  }catch(err){toast(err.message,'error');}
}

// ══════════════════════════════════════════════════════
//  PENDING PAGE
// ══════════════════════════════════════════════════════
async function pendingPage(){
  const el=document.getElementById('main');
  const reports=await API.getPending().catch(()=>[]);
  el.innerHTML=`
    <div class="ph">
      <div class="ph-left">
        <div class="ph-title">Pending Approvals</div>
        <div class="ph-sub">${reports.length} report${reports.length!==1?'s':''} awaiting review</div>
      </div>
    </div>
    ${reports.length?reports.map(r=>{
      let d='';
      if(r.reportType==='MA'||r.reportType==='RSO') d=`${r.maTime} &middot; ${r.maLocation}`;
      if(r.reportType==='LEAVE') d=`${r.leaveType} (${r.leaveDateRange||''})`;
      return `<div class="pending-item">
        <div><h4>${r.personnelName} <span style="color:var(--tx-2);font-weight:400">(${r.personnelType})</span></h4>
          <p>${r.reportType} &nbsp;&middot;&nbsp; ${r.date} &nbsp;&middot;&nbsp; ${d}</p></div>
        <div style="display:flex;gap:8px;flex-shrink:0">
          <button class="btn btn-primary btn-sm" onclick="approve('${r.id}')">Approve</button>
          <button class="btn btn-danger btn-sm" onclick="reject('${r.id}')">Reject</button>
        </div>
      </div>`;
    }).join(''):`<div class="empty"><div class="empty-title">No pending reports</div><div class="empty-sub">All trooper reports have been reviewed.</div></div>`}`;
}
async function approve(id){
  try{await API.approve(id);S.pending=await API.getPending().catch(()=>[]);updateSidebar();toast('Approved','success');await loadAll();pendingPage();}
  catch(err){toast(err.message,'error');}
}
async function reject(id){
  try{await API.reject(id);S.pending=await API.getPending().catch(()=>[]);updateSidebar();toast('Rejected','info');pendingPage();}
  catch(err){toast(err.message,'error');}
}

// ══════════════════════════════════════════════════════
//  PERSONNEL PAGE
// ══════════════════════════════════════════════════════
async function personnel(){
  const el=document.getElementById('main');
  const [allP,unlinked,profilesAll]=await Promise.all([API.getPersonnel().catch(()=>[]),API.getUnlinked().catch(()=>[]),API.getProfilesAll().catch(()=>[])]);
  S.allPersonnel=allP;
  const pfMap = {};
  for(const p of profilesAll||[]) {
    if(!pfMap[p.personnelId]) pfMap[p.personnelId] = [];
    pfMap[p.personnelId].push(p);
  }
  el.innerHTML=`
    <div class="ph">
      <div class="ph-left">
        <div class="ph-title">Personnel</div>
        <div class="ph-sub">${allP.length} soldiers${unlinked.length?` &middot; ${unlinked.length} unlinked Telegram account${unlinked.length>1?'s':''}`:''}</div>
      </div>
      <div class="ph-actions">
        ${unlinked.length?`<button class="btn btn-default" onclick="showLinkModal()">Link Telegram (${unlinked.length})</button>`:''}
        <button class="btn btn-primary" onclick="showPersonnelModal()">Add Soldier</button>
      </div>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Rank</th><th>Name</th><th>Role</th><th>Shift</th><th>Statuses</th><th>Telegram</th><th></th></tr></thead>
      <tbody>${allP.length?allP.map(p=>{
        const shiftMap = { 'A': 'Team A', 'B': 'Team B', 'ALL': 'HQ' };
        const shiftText = shiftMap[p.shiftGroup] || 'HQ';
        const pfs = pfMap[p.id] || [];
        const statsHtml = pfs.length ? pfs.map(x=>`<div style="font-size:11px;color:var(--tx-1);background:var(--bg);padding:2px 6px;border-radius:4px;display:inline-block;margin:2px;cursor:pointer" onclick="showProfileModal('${p.id}','${p.rank}','${p.name}')">${x.description}</div>`).join('') : '<span class="tx-3" style="cursor:pointer" onclick="showProfileModal(\''+p.id+'\',\''+p.rank+'\',\''+p.name+'\')">—</span>';
        return `<tr>
        <td class="mono tx-2" style="font-size:12px">${p.rank}</td>
        <td class="fw-7">${p.name}</td>
        <td class="tx-3" style="font-size:11px">${p.role}</td>
        <td class="tx-2 text-sm">${shiftText}</td>
        <td>${statsHtml}</td>
        <td class="text-sm">${p.telegramUserId?'<span style="color:var(--s-present)">Linked</span>':'<span class="tx-3">—</span>'}</td>
        <td><div style="display:flex;gap:6px">
          <button class="btn btn-ghost btn-sm" onclick="showPersonnelModal('${p.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deletePerson('${p.id}','${p.name}')">Delete</button>
        </div></td>
      </tr>`;
      }).join(''):'<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--tx-3);font-size:12px">No soldiers yet.</td></tr>'}</tbody>
    </table></div>`;
}

async function showPersonnelModal(id){
  const allEx=S.trainingExs; // Only show training exercises for assignment (OPS includes everyone automatically)
  let data={};
  if(id){const all=await API.getPersonnel().catch(()=>[]);data=all.find(p=>p.id===id)||{};}
  const ranks=['PTE','LCP','CPL','3SG','2SG','SSG','MSG','1SG','SMS','WO','2WO','1WO','MWO','SWO','CWO','2LT','LT','CPT','MAJ','LTC','COL'];
  Modal.show(id?'Edit Soldier':'Add Soldier',`
    <div class="form-row">
      <div class="form-group"><label>Rank</label><select id="pr">${ranks.map(r=>`<option${data.rank===r?' selected':''}>${r}</option>`).join('')}</select></div>
      <div class="form-group"><label>Name</label><input id="pn" value="${data.name||''}" placeholder="ETHAN"/></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>Type</label><select id="pt"><option value="CBT"${data.type==='CBT'?' selected':''}>CBT</option><option value="SVC"${data.type==='SVC'?' selected':''}>SVC</option></select></div>
      <div class="form-group"><label>Role</label><select id="po"><option value="COMD"${data.role==='COMD'?' selected':''}>COMD</option><option value="ST CBT"${data.role==='ST CBT'?' selected':''}>ST CBT</option><option value="ST SVC"${data.role==='ST SVC'?' selected':''}>ST SVC</option></select></div>
      <div class="form-group"><label>Shift Group</label><select id="psg"><option value="ALL"${data.shiftGroup==='ALL'||!data.shiftGroup?' selected':''}>HQ (Mon-Fri)</option><option value="A"${data.shiftGroup==='A'?' selected':''}>Team A</option><option value="B"${data.shiftGroup==='B'?' selected':''}>Team B</option></select></div>
    </div>
    ${allEx.length?`<div class="form-group"><label>Assign to Training Exercises</label>
      <select id="pe" multiple style="height:72px">
        ${allEx.map(ex=>`<option value="${ex.id}"${(data.exerciseIds||[]).includes(ex.id)?' selected':''}>${ex.name}</option>`).join('')}
      </select>
      <div class="hint">Hold Cmd/Ctrl to select multiple &nbsp;&middot;&nbsp; OPS includes all soldiers automatically</div>
    </div>`:'<p class="text-sm tx-3 mt-2">This soldier will be included in OPS automatically.</p>'}
    
    ${id?'':`
    <hr style="margin:20px 0; border:0; border-top:1px solid var(--border)"/>
    <div style="font-size:12px;color:var(--tx-3);margin-bottom:8px;font-weight:600">Or Bulk Add (Excel paste): RANK, NAME, ROLE, TYPE, SHIFT GROUP</div>
    <textarea id="bulk-p" class="form-control" style="width:100%;height:100px;font-family:var(--font-mono);font-size:11px;padding:8px" placeholder="PTE, ETHAN, ST CBT, CBT, TEAM A\\n..."></textarea>
    `}`,
    `<button class="btn btn-default" onclick="Modal.hide()">Cancel</button>
     <button class="btn btn-primary" onclick="savePerson('${id||''}')">Save</button>`
  );
}

async function savePerson(id){
  const sel=document.getElementById('pe');
  const bulkObj = document.getElementById('bulk-p');
  const bulkStr = bulkObj ? bulkObj.value.trim() : '';

  if (bulkStr && !id) {
     const lines = bulkStr.split('\\n');
     try {
       const reqs = [];
       for (const l of lines) {
         if (!l.trim()) continue;
         const [rank, name, role, type, shiftGroup] = l.split(',').map(s=>s.trim());
         let sGroup = (shiftGroup || 'ALL').toUpperCase().replace('TEAM ','');
         if (!['A','B','ALL'].includes(sGroup)) sGroup = 'ALL';
         const data = { rank, name: name.toUpperCase(), type: type || (role.includes('SVC') ? 'SVC' : 'CBT'), role: role.toUpperCase(), shiftGroup: sGroup, exerciseIds: sel?Array.from(sel.selectedOptions).map(o=>o.value):[] };
         reqs.push(API.createPersonnel(data));
       }
       await Promise.allSettled(reqs);
       Modal.hide();toast(`Bulk added ${lines.length}`,'success');await loadAll();personnel();
     } catch (err) { toast(err.message,'error'); }
     return;
  }

  const data={rank:document.getElementById('pr').value,name:document.getElementById('pn').value.toUpperCase(),type:document.getElementById('pt').value,role:document.getElementById('po').value,shiftGroup:document.getElementById('psg').value,exerciseIds:sel?Array.from(sel.selectedOptions).map(o=>o.value):[]};
  try{
    id?await API.updatePersonnel(id,data):await API.createPersonnel(data);
    Modal.hide();toast(id?'Saved':'Added','success');await loadAll();personnel();
  }catch(err){toast(err.message,'error');}
}

async function deletePerson(id,name){
  if(!confirm(`Delete ${name}?`))return;
  try{await API.deletePersonnel(id);toast('Deleted','success');await loadAll();personnel();}
  catch(err){toast(err.message,'error');}
}

async function showProfileModal(pid,rank,name){
  const profiles=await API.getProfiles(pid).catch(()=>[]);
  const active=profiles.filter(p=>p.active);
  Modal.show(`Profiles &mdash; ${rank} ${name}`,`
    ${active.map(p=>`<div class="att-item"><span class="att-label fw-7">${p.description}</span><span class="tx-2 text-sm" style="margin-left:auto">${p.isPermanent?'Perm':'Temp'}${p.dutyType?' &middot; '+p.dutyType:''}</span><button class="btn btn-ghost btn-sm" onclick="delProfile('${pid}','${p.id}','${rank}','${name}')">Remove</button></div>`).join('')||'<p class="text-sm tx-3 mb-3">No profiles.</p>'}
    <hr/>
    <div class="form-group"><label>Description</label><input id="pd" placeholder="PERM EXCUSE UPPER LIMB"/></div>
    <div class="form-row">
      <div class="form-group"><label>Permanent</label><select id="pp"><option value="true">Yes</option><option value="false">No</option></select></div>
      <div class="form-group"><label>Duty Type</label><select id="pdt"><option value="">None</option><option value="ESI">ESI</option><option value="LoM">LoM / Sign Extra</option></select></div>
    </div>`,
    `<button class="btn btn-default" onclick="Modal.hide()">Close</button>
     <button class="btn btn-primary" onclick="addProfile('${pid}','${rank}','${name}')">Add Profile</button>`
  );
}
async function addProfile(pid,rank,name){
  const desc=document.getElementById('pd')?.value?.trim().toUpperCase();
  if(!desc){toast('Description required','error');return;}
  try{await API.addProfile(pid,{description:desc,isPermanent:document.getElementById('pp').value==='true',dutyType:document.getElementById('pdt').value||null});toast('Added','success');showProfileModal(pid,rank,name);}
  catch(err){toast(err.message,'error');}
}
async function delProfile(pid,pfid,rank,name){
  if(!confirm('Remove?'))return;
  try{await API.deleteProfile(pid,pfid);toast('Removed','success');showProfileModal(pid,rank,name);}
  catch(err){toast(err.message,'error');}
}

async function showLinkModal(){
  const [unlinked,allP]=await Promise.all([API.getUnlinked().catch(()=>[]),API.getPersonnel().catch(()=>[])]);
  if(!unlinked.length){toast('No unlinked accounts','info');return;}
  Modal.show('Link Telegram Accounts',`
    <p class="text-sm tx-2 mb-3">Match each Telegram user to the correct soldier.</p>
    ${unlinked.map(u=>`<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap">
      <div style="flex:1;min-width:100px"><div class="fw-7">@${u.telegramUsername||u.firstName}</div><div class="text-sm tx-2">ID: ${u.telegramUserId}</div></div>
      <select id="lk-${u.telegramUserId}" style="flex:2;min-width:140px">
        <option value="">-- select soldier --</option>
        ${allP.map(p=>`<option value="${p.id}">${p.rank} ${p.name}</option>`).join('')}
      </select>
      <button class="btn btn-primary btn-sm" onclick="linkAccount(${u.telegramUserId},'lk-${u.telegramUserId}')">Link</button>
    </div>`).join('')}`,
    `<button class="btn btn-default" onclick="Modal.hide()">Close</button>`
  );
}
async function linkAccount(tgId,selId){
  const pid=document.getElementById(selId)?.value;
  if(!pid){toast('Select a soldier','error');return;}
  try{await API.linkTelegram(pid,tgId);toast('Linked','success');Modal.hide();await loadAll();personnel();}
  catch(err){toast(err.message,'error');}
}

// ══════════════════════════════════════════════════════
//  SETTINGS PAGE
// ══════════════════════════════════════════════════════
async function settings(){
  const el=document.getElementById('main');
  const trn=S.trainingExs;
  el.innerHTML=`
    <div class="ph">
      <div class="ph-left"><div class="ph-title">Settings</div><div class="ph-sub">Ops configuration &amp; training exercises</div></div>
      <div class="ph-actions">
        <button class="btn btn-primary" onclick="showExerciseModal()">New Training Exercise</button>
      </div>
    </div>

    <div class="section">
      <div class="section-hd"><span class="section-title">Daily Ops Configuration</span></div>
      <div style="background:var(--card);border:1px solid var(--border-2);border-radius:var(--r-lg);padding:24px;max-width:560px">
        ${opsConfigForm(S.opsConfig)}
        <div style="display:flex;gap:8px;margin-top:4px">
          <button class="btn btn-primary" onclick="saveOpsConfig()">Save Config</button>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-hd"><span class="section-title">Training Exercises</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Abbr</th><th>Dates</th><th>Days</th><th>Personnel</th><th></th></tr></thead>
        <tbody>${trn.length?trn.map(ex=>`<tr>
          <td class="fw-7">${ex.name}</td>
          <td class="mono tx-2 text-sm">${ex.abbreviation}</td>
          <td class="tx-2 text-sm">${fmtShort(ex.startDate)} &ndash; ${fmtShort(ex.endDate)}</td>
          <td>${ex.totalDays}</td>
          <td class="text-sm tx-2">${(S.exPersonnel[ex.id]||[]).length}</td>
          <td><div style="display:flex;gap:6px">
            <button class="btn btn-primary btn-sm" onclick="activateEx('${ex.id}')">Activate</button>
            <button class="btn btn-ghost btn-sm" onclick="showExerciseModal('${ex.id}')">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="deleteEx('${ex.id}')">Delete</button>
          </div></td>
        </tr>`).join(''):'<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--tx-3);font-size:12px">No training exercises.</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

async function activateEx(id) {
  try {
    await API.activateExercise(id);
    toast('Exercise activated for Telegram Bot','success');
  } catch(err) {
    toast(err.message,'error');
  }
}

function showExerciseModal(id){
  const ex=id?S.trainingExs.find(e=>e.id===id):{};
  const r=ex?.opsRequirement||{};
  Modal.show(id?'Edit Exercise':'New Training Exercise',`
    <div class="form-group"><label>Exercise Name</label><input id="en" value="${ex?.name||''}" placeholder="FIELD CAMP 2026"/></div>
    <div class="form-group"><label>Abbreviation</label><input id="ea" value="${ex?.abbreviation||''}" placeholder="FC26"/></div>
    <div class="form-row">
      <div class="form-group"><label>Start (DDMMYY)</label><input id="es" value="${ex?.startDate||''}" placeholder="110426"/></div>
      <div class="form-group"><label>End (DDMMYY)</label><input id="ee" value="${ex?.endDate||''}" placeholder="130426"/></div>
    </div>
    <div class="form-group"><label>Total Days</label><input id="ed" type="number" value="${ex?.totalDays||3}" min="1"/></div>
    <hr/>
    <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;color:var(--tx-3);margin-bottom:10px">OPS REQUIREMENT (COMD / CBT / SVC)</div>
    <div class="form-row">
      <div class="form-group"><label>COMD</label><input id="eoc" type="number" value="${r.comd||0}" min="0"/></div>
      <div class="form-group"><label>CBT</label><input id="ecb" type="number" value="${r.cbt||0}" min="0"/></div>
    </div>
    <div class="form-group"><label>SVC</label><input id="esv" type="number" value="${r.svc||0}" min="0"/></div>`,
    `<button class="btn btn-default" onclick="Modal.hide()">Cancel</button>
     <button class="btn btn-primary" onclick="saveExercise('${id||''}')">Save</button>`
  );
}

async function saveExercise(id){
  const data={name:document.getElementById('en').value.toUpperCase(),abbreviation:document.getElementById('ea').value.toUpperCase(),exerciseType:'TRAINING',startDate:document.getElementById('es').value,endDate:document.getElementById('ee').value,totalDays:parseInt(document.getElementById('ed').value)||3,submitTime:'0800',opsRequirement:{comd:parseInt(document.getElementById('eoc').value)||0,cbt:parseInt(document.getElementById('ecb').value)||0,svc:parseInt(document.getElementById('esv').value)||0}};
  if(!data.name||!data.startDate){toast('Name and start date required','error');return;}
  try{
    id?await API.updateExercise(id,data):await API.createExercise(data);
    Modal.hide();toast(id?'Saved':'Created','success');await loadAll();settings();
  }catch(err){toast(err.message,'error');}
}
async function deleteEx(id){
  if(!confirm('Delete this exercise?'))return;
  try{
    await API.deleteExercise(id);
    S.trainingExs=S.trainingExs.filter(e=>e.id!==id);
    toast('Deleted','success');settings();
  }catch(err){toast(err.message,'error');}
}

// ── Init & Auto-Polling ───────────────────────────────────────────────────────────────
async function bgPoll() {
  if (document.querySelector('.modal-wrap.visible') || document.querySelectorAll('.row-chk:checked').length > 0) return;
  if (!S.opsConfig) return;
  
  if (S.page === 'ops' && !S.subview) {
    const days = opsDays(S.opsConfig);
    await Promise.all(days.map(d => refreshDay('OPS', d.date)));
    ops();
  } else if (S.page === 'ops' && S.subview && S.subview.mode === 'ops') {
    await refreshDay(S.subview.exId, S.subview.date);
    renderDayDetail();
  }
}

(async function init(){
  try{
    await loadAll();
    navigate('ops');
    setInterval(bgPoll, 20000);
  }catch(err){
    console.error(err);
    const d=document.getElementById('sb-status-dot');if(d)d.className='sb-status-dot off';
    const t=document.getElementById('sb-status-text');if(t)t.textContent='Connection error';
    navigate('ops');
  }
})();
