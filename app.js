'use strict';

const $ = id => document.getElementById(id);
const companyTZ = 'America/Los_Angeles';
const dateFormatter = new Intl.DateTimeFormat('en-US', { timeZone: companyTZ, year:'numeric', month:'2-digit', day:'2-digit' });
const timeFormatter = new Intl.DateTimeFormat('en-US', { timeZone: companyTZ, hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
function zonedParts(formatter) { return Object.fromEntries(formatter.formatToParts(new Date()).filter(x=>x.type!=='literal').map(x=>[x.type,x.value])); }
function todayISO(){const t=zonedParts(dateFormatter);return `${t.year}-${t.month}-${t.day}`;}
function timeNow(){const t=zonedParts(timeFormatter);return `${t.hour}:${t.minute}`;}
function dateFrom(iso){return new Date(`${iso}T12:00:00Z`);}
function isoFrom(date){return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;}
function shift(iso,days){const d=dateFrom(iso);d.setUTCDate(d.getUTCDate()+days);return isoFrom(d);}
function weekStart(iso){return shift(iso,-dateFrom(iso).getUTCDay());}
function monthStart(iso){return iso.slice(0,7)+'-01';}
function monthEnd(iso){const d=dateFrom(monthStart(iso));d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);return isoFrom(d);}
function monthGridBounds(month){const start=weekStart(monthStart(month));const last=monthEnd(month);const end=shift(start,41);return {start,end: end<last?last:end};}
function displayDate(iso, options={weekday:'long',month:'long',day:'numeric'}){return new Intl.DateTimeFormat('en-US',{...options,timeZone:'UTC'}).format(dateFrom(iso));}
function displayTime(t){if(!t)return '';const [hour,minute]=t.split(':').map(Number);return `${hour%12||12}:${String(minute).padStart(2,'0')} ${hour>=12?'PM':'AM'}`;}
function h(x){return String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function plural(n,s){return `${n} ${s}${n===1?'':'s'}`;}
function categoryClass(category){return category.toLowerCase().replace(/[^a-z]/g,'');}

const state={selected:todayISO(),month:monthStart(todayISO()),view:'month',entries:[],employees:[],categories:[],csrf:'',editingId:null,isLoading:false};
let toastTimeout;
function toast(message,isError=false){const el=$('toast');el.textContent=message;el.classList.toggle('error',isError);el.hidden=false;clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>el.hidden=true,4400);}
async function api(path,options={}){
  const headers={...(options.headers||{})};
  if(options.body)headers['Content-Type']='application/json';
  if(options.method && options.method!=='GET')headers['X-CSRF-Token']=state.csrf;
  const response=await fetch(path,{credentials:'same-origin',...options,headers});
  if(response.status===401){window.location.replace('/login');throw new Error('Please sign in.');}
  const data=await response.json().catch(()=>({error:'Unable to read server response.'}));
  if(!response.ok)throw new Error(data.error||`Request failed (${response.status}).`);
  return data;
}
function boundsForView(){
  if(state.view==='week'){const start=weekStart(state.selected);return {start,end:shift(start,6)};}
  return monthGridBounds(state.month);
}
async function reload(){
  if(state.isLoading)return;
  state.isLoading=true;
  const view=boundsForView(),today=todayISO(),week=weekStart(today);
  const start=[view.start,today,week].sort()[0];
  const end=[view.end,shift(week,6),today].sort().at(-1);
  try{
    const result=await api(`/api/entries?start=${start}&end=${end}`);
    state.entries=result.entries;render();
    $('syncStatus').textContent='Shared calendar · Updated '+new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:companyTZ}).format(new Date());
  }catch(error){$('syncStatus').textContent='Unable to sync';toast(error.message,true);}
  finally{state.isLoading=false;}
}
function visibleEntries(date){
  return state.entries.filter(x=>x.startDate<=date&&x.endDate>=date&&(!$('filterEmployee').value||x.employee===$('filterEmployee').value)&&(!$('filterCategory').value||x.category===$('filterCategory').value))
    .sort((a,b)=>(a.startTime||'').localeCompare(b.startTime||'')||a.employee.localeCompare(b.employee));
}
function isNow(x){
  const day=todayISO();
  if(x.returnedAt || x.startDate>day || x.endDate<day)return false;
  if(x.allDay)return true;
  const now=timeNow();return x.startTime<=now&&x.endTime>now;
}
function renderStats(){
  const today=todayISO(),week=weekStart(today),weekEnd=shift(week,6);
  $('outNow').textContent=new Set(state.entries.filter(isNow).map(x=>x.employee)).size;
  $('todayCount').textContent=state.entries.filter(x=>x.startDate<=today&&x.endDate>=today).length;
  $('weekCount').textContent=state.entries.filter(x=>x.startDate<=weekEnd&&x.endDate>=week).length;
}
function renderGrid(){
  const bounds=boundsForView(),today=todayISO();
  let days=[];
  if(state.view==='week')for(let i=0;i<7;i++)days.push(shift(bounds.start,i));
  else for(let day=bounds.start;day<=bounds.end;day=shift(day,1))days.push(day);
  $('calendarTitle').textContent=state.view==='week'
    ? `${displayDate(bounds.start,{month:'short',day:'numeric'})} – ${displayDate(bounds.end,{month:'short',day:'numeric',year:'numeric'})}`
    : displayDate(state.month,{month:'long',year:'numeric'});
  let out=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<div class="weekday">${d}</div>`).join('');
  const maxItems=state.view==='week'?8:3;
  for(const date of days){
    const rows=visibleEntries(date);
    const inMonth=date.slice(0,7)===state.month.slice(0,7);
    const classes=['calendar-day',!inMonth&&state.view==='month'?'other-month':'',date===today?'today':'',date===state.selected?'selected':''].filter(Boolean).join(' ');
    const chips=rows.slice(0,maxItems).map(x=>`<span class="event-chip ${categoryClass(x.category)} ${x.returnedAt?'returned':''}" title="${h(x.employee+' · '+x.category)}">${h(x.employee)}</span>`).join('');
    out+=`<button type="button" class="${classes}" data-date="${date}" aria-label="${h(displayDate(date))}, ${plural(rows.length,'sign-out')}"><span class="day-number">${dateFrom(date).getUTCDate()}</span>${chips}${rows.length>maxItems?`<span class="more-events">+${rows.length-maxItems} more</span>`:''}</button>`;
  }
  $('calendarGrid').classList.toggle('week-mode',state.view==='week');
  $('calendarGrid').innerHTML=out;
}
function detailsFor(x){
  const range=x.startDate!==x.endDate?`${displayDate(x.startDate,{month:'short',day:'numeric'})} – ${displayDate(x.endDate,{month:'short',day:'numeric'})}`:'';
  const time=x.allDay?'All day':`${displayTime(x.startTime)} – ${displayTime(x.endTime)}`;
  const timeText=range?`${range} · ${time}`:time;
  return `<article class="entry-card">
    <div class="entry-top"><span class="category-badge ${categoryClass(x.category)}">${h(x.category)}</span>${x.returnedAt?'<span class="return-badge">✓ Returned</span>':''}</div>
    <div class="entry-name">${h(x.employee)}</div>
    <div class="entry-detail"><span class="glyph" aria-hidden="true">◷</span><span>${h(timeText)}</span></div>
    ${x.location?`<div class="entry-detail"><span class="glyph" aria-hidden="true">⌖</span><span>${h(x.location)}</span></div>`:''}
    ${x.notes?`<div class="entry-notes">${h(x.notes)}</div>`:''}
    <div class="entry-actions"><button type="button" data-action="edit" data-id="${x.id}">Edit</button>${x.startDate<=todayISO()?`<button type="button" data-action="return" data-id="${x.id}">${x.returnedAt?'Undo returned':'Mark returned'}</button>`:''}<button type="button" class="danger" data-action="delete" data-id="${x.id}">Delete</button></div>
  </article>`;
}
function renderDetails(){
  const date=state.selected,items=visibleEntries(date);
  $('selectedDateTitle').textContent=displayDate(date,{weekday:'long',month:'short',day:'numeric'});
  $('selectedDateSubtitle').textContent=date===todayISO()?'Today’s employee availability':'Employee availability for this date';
  $('selectedCount').textContent=plural(items.length,'sign-out');
  $('selectedYear').textContent=date.slice(0,4);
  $('dayEntries').innerHTML=items.length?items.map(detailsFor).join(''):'<div class="empty-state"><span class="empty-symbol">▢</span>No sign-outs scheduled for this day.<br>Click “New sign-out” to add one.</div>';
}
function render(){
  $('monthView').classList.toggle('active',state.view==='month');
  $('weekView').classList.toggle('active',state.view==='week');
  $('monthView').setAttribute('aria-pressed',String(state.view==='month'));
  $('weekView').setAttribute('aria-pressed',String(state.view==='week'));
  renderStats();renderGrid();renderDetails();
}
function updateTimeVisibility(){
  const allDay=$('allDay').checked;
  $('timeFields').hidden=allDay;
  $('timeFields').style.display=allDay?'none':'';
  $('startTime').required=!allDay;
  $('endTime').required=!allDay;
}
function openDialog(entry=null){
  state.editingId=entry?.id||null;
  $('entryForm').reset();
  $('dialogTitle').textContent=entry?'Edit sign-out':'New sign-out';
  $('saveBtn').textContent=entry?'Save changes':'Save sign-out';
  $('employee').value=entry?.employee||'';
  $('category').value=entry?.category||'Job';
  $('startDate').value=entry?.startDate||state.selected;
  $('endDate').value=entry?.endDate||state.selected;
  $('endDate').min=$('startDate').value;
  $('allDay').checked=entry?.allDay||false;
  $('startTime').value=entry?.startTime||'08:00';
  $('endTime').value=entry?.endTime||'17:00';
  $('location').value=entry?.location||'';
  $('notes').value=entry?.notes||'';
  updateTimeVisibility();
  $('entryDialog').showModal();
}
async function saveEntry(event){
  event.preventDefault();
  const entry={employee:$('employee').value,category:$('category').value,startDate:$('startDate').value,endDate:$('endDate').value,allDay:$('allDay').checked,startTime:$('startTime').value,endTime:$('endTime').value,location:$('location').value,notes:$('notes').value};
  if(entry.endDate<entry.startDate)return toast('End date must be on or after start date.',true);
  if(!entry.allDay&&entry.startDate===entry.endDate&&entry.endTime<=entry.startTime)return toast('Expected return must be after time out.',true);
  const button=$('saveBtn');button.disabled=true;
  try{
    const editing=Boolean(state.editingId);
    await api(editing?`/api/entries/${state.editingId}`:'/api/entries',{method:editing?'PUT':'POST',body:JSON.stringify(entry)});
    $('entryDialog').close();
    state.selected=entry.startDate;state.month=monthStart(entry.startDate);
    if(state.view==='week')state.view='month';
    await reload();toast(editing?'Sign-out updated.':'Sign-out added to shared calendar.');
  }catch(error){toast(error.message,true);}finally{button.disabled=false;}
}
async function onEntryAction(event){
  const button=event.target.closest('button[data-action]');
  if(!button)return;
  const id=Number(button.dataset.id),entry=state.entries.find(x=>x.id===id);
  if(!entry)return toast('Entry is no longer available.',true);
  const action=button.dataset.action;
  if(action==='edit')return openDialog(entry);
  if(action==='delete'&&!window.confirm(`Delete ${entry.employee}'s ${entry.category} sign-out?`))return;
  button.disabled=true;
  try{
    if(action==='return')await api(`/api/entries/${id}/return`,{method:'POST'});
    if(action==='delete')await api(`/api/entries/${id}`,{method:'DELETE'});
    await reload();toast(action==='delete'?'Sign-out deleted.':entry.returnedAt?'Marked as out again.':'Employee marked returned.');
  }catch(error){button.disabled=false;toast(error.message,true);}
}
function movePeriod(amount){
  if(state.view==='week')state.selected=shift(state.selected,amount*7);
  else{
    const current=dateFrom(state.month);current.setUTCMonth(current.getUTCMonth()+amount);
    state.month=isoFrom(current);state.selected=state.month;
  }
  reload();
}
function initEvents(){
  $('calendarGrid').addEventListener('click',event=>{
    const day=event.target.closest('.calendar-day');if(!day)return;
    state.selected=day.dataset.date;render();
  });
  $('dayEntries').addEventListener('click',onEntryAction);
  $('newEntryBtn').addEventListener('click',()=>openDialog());
  $('dayAddBtn').addEventListener('click',()=>openDialog());
  $('dialogClose').addEventListener('click',()=>$('entryDialog').close());
  $('cancelBtn').addEventListener('click',()=>$('entryDialog').close());
  $('entryForm').addEventListener('submit',saveEntry);
  $('allDay').addEventListener('change',updateTimeVisibility);
  $('category').addEventListener('change',()=>{
    $('allDay').checked=['WFH','Vacation'].includes($('category').value);updateTimeVisibility();
  });
  $('startDate').addEventListener('change',()=>{
    if($('endDate').value<$('startDate').value)$('endDate').value=$('startDate').value;
    $('endDate').min=$('startDate').value;
  });
  $('filterEmployee').addEventListener('change',render);
  $('filterCategory').addEventListener('change',render);
  $('prevBtn').addEventListener('click',()=>movePeriod(-1));
  $('nextBtn').addEventListener('click',()=>movePeriod(1));
  $('todayBtn').addEventListener('click',()=>{state.selected=todayISO();state.month=monthStart(state.selected);reload();});
  $('monthView').addEventListener('click',()=>{state.view='month';state.month=monthStart(state.selected);reload();});
  $('weekView').addEventListener('click',()=>{state.view='week';reload();});
  $('exportBtn').addEventListener('click',()=>{
    const month=monthStart(state.selected),start=month,end=monthEnd(month);
    window.location.assign(`/api/export?start=${start}&end=${end}`);
  });
  $('logoutBtn').addEventListener('click',async()=>{
    try{await api('/api/logout',{method:'POST'});window.location.replace('/login');}catch(err){toast(err.message,true);}
  });
}
async function init(){
  try{
    const data=await api('/api/bootstrap');
    state.csrf=data.csrf;state.employees=data.employees;state.categories=data.categories;
    for(const name of data.employees){
      for(const id of ['employee','filterEmployee']){
        const option=new Option(name,name);$(id).add(option);
      }
    }
    for(const category of data.categories){
      $('category').add(new Option(category,category));
      $('filterCategory').add(new Option(category,category));
    }
    initEvents();await reload();
    setInterval(()=>{if(!$('entryDialog').open)reload();},30_000);
  }catch(error){toast(error.message,true);$('calendarTitle').textContent='Unable to load calendar';}
}
init();
