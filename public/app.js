(function(){
"use strict";

const can=k=>!!(API.me&&API.me.perms&&API.me.perms[k]);
const S={projects:[],subs:[],boq:[],entries:[],proc:[],docs:[],files:[],pid:null,tab:'dash',canWrite:null,uid:null,ready:false,parsed:[],mail:[],ipc:{sub:'',month:''}};
let db=null,user=null,sample=null,mcp=null,downloads=null;
const unsubs={};
const $=(q,r=document)=>r.querySelector(q);
function h(tag,a,...kids){const e=document.createElement(tag);if(a)for(const k in a){const v=a[k];if(v==null||v===false)continue;if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k==='class')e.className=v;else if(k==='value')e.value=v;else if(k==='checked'||k==='selected'||k==='disabled')e[k]=!!v;else if(k==='style')e.style.cssText=v;else e.setAttribute(k,v===true?'':v)}for(const c of kids.flat(9)){if(c==null||c===false)continue;e.append(c instanceof Node?c:document.createTextNode(String(c)))}return e}
const num=v=>{const n=parseFloat(v);return isFinite(n)?n:0};
const f0=n=>Math.round(n).toLocaleString('en-US');
const f2=n=>(Math.round(n*100)/100).toLocaleString('en-US');
const pct=n=>(Math.round(n*10)/10).toLocaleString('en-US')+'%';
const today=()=>new Date().toISOString().slice(0,10);
const monthOf=d=>(d||'').slice(0,7);
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),2600)}
const TYPES={qty:'كمية منفّذة',material:'توريد مواد',labor:'عمالة',equip:'معدات',delay:'تأخير / توقف',note:'ملاحظة'};
const SRC={whatsapp:'واتساب',email:'إيميل',manual:'يدوي',telegram:'تليجرام'};
const DOCK={letter_in:'خطاب وارد',letter_out:'خطاب صادر',drawing:'رسم عقد / تصميم',shop:'رسم تنفيذي (Shop Drawing)',submittal:'اعتماد مواد (Submittal)',rfi:'استفسار فني (RFI)',ncr:'عدم مطابقة (NCR)',wir:'طلب استلام أعمال (WIR)',mir:'طلب استلام مواد (MIR)',other:'مستند آخر'};
const DPRE={letter_in:'IN',letter_out:'OUT',drawing:'DWG',shop:'SD',submittal:'MS',rfi:'RFI',ncr:'NCR',wir:'WIR',mir:'MIR',other:'DOC'};
const DST={draft:'مسودة',submitted:'مُقدَّم / مُرسل',review:'تحت المراجعة / يحتاج رد',A:'معتمد (A)',B:'معتمد بملاحظات (B)',C:'يُعاد التقديم (C)',D:'مرفوض (D)',answered:'تم الرد',info:'للعلم',closed:'مغلق'};
const REVK=['drawing','shop','submittal'];
const dOpen=d=>['draft','submitted','review'].includes(d.status||'submitted');
const dLive=()=>S.docs.filter(d=>!d.superseded&&!d.archived);
const dayDiff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/864e5);
const safeUrl=u=>/^https?:\/\//i.test(String(u||'').trim())?String(u).trim():'';
const P=()=>S.projects.find(p=>p.id===S.pid);
const tol=()=>num(P()?.tolerance||3)/100;
const boqOf=id=>S.boq.find(b=>b.id===id);
const subOf=id=>S.subs.find(s=>s.id===id);
const boqLabel=b=>b?(b.code?b.code+' · ':'')+b.desc:'—';

/* ---------- computations ---------- */
function stats(b){
  const appr=S.entries.filter(e=>e.boqId===b.id&&e.status==='approved');
  const exec=appr.filter(e=>e.type==='qty').reduce((s,e)=>s+num(e.actual),0);
  const pend=S.entries.filter(e=>e.boqId===b.id&&e.status==='pending'&&e.type==='qty').reduce((s,e)=>s+num(e.actual),0);
  const siteDel=appr.filter(e=>e.type==='material').reduce((s,e)=>s+num(e.actual),0);
  const pos=S.proc.filter(p=>p.boqId===b.id);
  const delivered=pos.reduce((s,p)=>s+num(p.qtyDelivered),0)+siteDel;
  const ordered=pos.reduce((s,p)=>s+num(p.qtyOrdered),0);
  const poCost=pos.reduce((s,p)=>s+num(p.qtyOrdered)*num(p.unitPrice),0);
  const qty=num(b.qty),rate=num(b.rate);
  return{exec,pend,delivered,ordered,poCost,qty,rate,value:qty*rate,earned:Math.min(exec,qty)*rate,over:Math.max(0,exec-qty),actPct:qty?exec/qty:0,plPct:plannedPct(b,today())}
}
function plannedPct(b,d){if(!b.start||!b.finish)return null;const s=Date.parse(b.start),e=Date.parse(b.finish),t=Date.parse(d);if(!(e>s))return t>=e?1:0;return Math.max(0,Math.min(1,(t-s)/(e-s)))}
function projectTotals(){
  let value=0,earned=0,planned=0,hasPlan=0;
  for(const b of S.boq){const st=stats(b);value+=st.value;earned+=st.earned;if(st.plPct!=null){planned+=st.value*st.plPct;hasPlan+=st.value}}
  const m=monthOf(today());
  const monthVar=S.entries.filter(e=>e.status==='approved'&&e.type==='qty'&&monthOf(e.date)===m&&e.planned!=null&&e.planned!==''&&e.boqId).reduce((s,e)=>{const b=boqOf(e.boqId);return s+(num(e.planned)-num(e.actual))*num(b?.rate)},0);
  const pending=S.entries.filter(e=>e.status==='pending').length;
  return{value,earned,planned,hasPlan,monthVar,pending,spi:planned?earned/planned:null}
}
function alerts(){
  const A=[],T=tol(),now=Date.now(),m=monthOf(today());
  const add=(sev,dept,title,detail,go)=>A.push({sev,dept,title,detail,go});
  for(const b of S.boq){
    const st=stats(b),L=boqLabel(b);
    if(st.qty&&st.exec>st.qty*(1+T))add('high','المكتب الفني','تجاوز كمية العقد: '+L,`المنفّذ ${f2(st.exec)} ${b.unit||''} مقابل ${f2(st.qty)} في العقد (+${pct((st.exec/st.qty-1)*100)}). يحتاج أمر تغيير قبل إدراجه في المستخلص.`,'tech');
    if(st.exec>0&&st.delivered>st.exec*(1+T))add('high','المشتريات / التنفيذ','هالك مواد أعلى من المسموح: '+L,`المورَّد ${f2(st.delivered)} والمنفّذ ${f2(st.exec)} ← هالك ${pct((st.delivered/st.exec-1)*100)} والحد ${pct(T*100)}. قيمة الفرق ≈ ${f0((st.delivered-st.exec)*(st.poCost&&st.ordered?st.poCost/st.ordered:st.rate))} ر.ق.`,'proc');
    if(st.delivered>0&&st.exec>st.delivered*(1+T))add('med','المشتريات / التنفيذ','منفّذ أكثر من المورَّد: '+L,`المنفّذ ${f2(st.exec)} والمورَّد المسجّل ${f2(st.delivered)}. إما توريد غير مسجّل أو كمية منفّذة مبالغ فيها.`,'proc');
    if(st.ordered&&st.poCost/st.ordered>st.rate&&st.rate)add('high','المشتريات','سعر الشراء أعلى من سعر البند: '+L,`متوسط سعر الشراء ${f2(st.poCost/st.ordered)} مقابل سعر العقد ${f2(st.rate)} للوحدة. البند يخسر قبل التنفيذ.`,'proc');
    if(st.plPct!=null&&st.qty){const gap=st.plPct-st.actPct;
      if(st.plPct>=1&&st.actPct<0.999)add('high','التخطيط','بند متأخر عن موعد انتهائه: '+L,`كان مفروض ينتهي ${b.finish}، والمنفّذ ${pct(st.actPct*100)} فقط.`,'plan');
      else if(gap>0.1)add('med','التخطيط','بند متأخر عن الخطة: '+L,`المخطط حتى اليوم ${pct(st.plPct*100)} والمنفّذ ${pct(st.actPct*100)}.`,'plan')}
    if(!b.subId)add('low','الإعدادات','بند بدون مقاول باطن: '+L,'لن يظهر في أي مستخلص حتى تحدد المقاول.','tech');
    if(!b.start||!b.finish)add('low','التخطيط','بند بدون تواريخ: '+L,'أضف تاريخ البداية والنهاية ليدخل في متابعة الجدول.','plan');
  }
  for(const e of S.entries){
    const b=boqOf(e.boqId);
    if(e.status==='approved'&&e.type==='qty'&&e.planned!=null&&e.planned!==''&&num(e.planned)>0){const d=(num(e.actual)-num(e.planned))/num(e.planned);if(Math.abs(d)>T)add(d>0?'high':'med','التنفيذ',(d>0?'استهلاك أعلى من المخطط: ':'كمية أقل من المخطط: ')+boqLabel(b),`${e.date}: المخطط ${f2(num(e.planned))} والمنفّذ ${f2(num(e.actual))} (${d>0?'+':''}${pct(d*100)}).`,'exec')}
    if(e.status==='approved'&&e.type==='qty'&&!b)add('med','المكتب الفني','كمية معتمدة بدون بند BOQ',`${e.date}: ${e.note||''}`,'exec');
    if(e.status==='pending'&&now-Date.parse(e.createdAt||e.date)>2*864e5)add('med','المكتب الفني','إدخال ينتظر الاعتماد أكثر من يومين',`${e.date} · ${TYPES[e.type]||''} · ${boqLabel(b)}`,'inbox');
  }
  for(const p of S.proc){if(num(p.qtyDelivered)>num(p.qtyOrdered)*(1+T)&&num(p.qtyOrdered))add('med','المشتريات','توريد أكثر من أمر الشراء: '+(p.material||''),`المطلوب ${f2(num(p.qtyOrdered))} والمورَّد ${f2(num(p.qtyDelivered))} · ${p.supplier||''}`,'proc')}
  const delays={};for(const e of S.entries)if(e.status==='approved'&&e.type==='delay'&&monthOf(e.date)===m){const k=e.subId||'—';delays[k]=(delays[k]||0)+num(e.delayHours)}
  for(const k in delays)if(delays[k]>0)add('low','التخطيط','سجلات تأخير هذا الشهر: '+(subOf(k)?.name||'غير محدد'),`${f2(delays[k])} ساعة توقف مسجّلة بتاريخها. تُستخدم كسجلات معاصرة في مطالبات التمديد.`,'exec');
  const live=dLive(),td=today();
  for(const d of live){const L=(d.ref||'')+' · '+(d.title||'');
    if(dOpen(d)&&d.due&&d.due<td){const n=dayDiff(d.due,td);add(n>7?'high':'med','المستندات والمراسلات','متأخر الرد: '+L,`${DOCK[d.kind]||''} · المهلة ${d.due} · متأخر ${n} يوم · من ${d.from||'—'} إلى ${d.to||'—'}`,'docs')}
    if(d.needsVO&&!d.voRef&&d.status!=='closed')add('med','المكتب الفني','تعليمات لها أثر تكلفة أو مدة بدون أمر تغيير: '+L,'سجّل أمر تغيير أو إشعار مطالبة واربطه بالمستند قبل ما تفوت المهلة التعاقدية.','docs')}
  const okd=x=>x.some(d=>d.status==='A'||d.status==='B');
  for(const b of S.boq){const st=stats(b),L=boqLabel(b);
    const ms=live.filter(d=>d.kind==='submittal'&&d.boqId===b.id),sd=live.filter(d=>d.kind==='shop'&&d.boqId===b.id);
    if(st.delivered>0&&!okd(ms))add(ms.length?'high':'med','المشتريات / المكتب الفني','توريد مواد قبل اعتماد العينة: '+L,ms.length?`اعتماد المواد بحالة «${DST[ms[0].status]||''}» والمورَّد ${f2(st.delivered)} ${b.unit||''}.`:`اتورد ${f2(st.delivered)} ${b.unit||''} ولا يوجد اعتماد مواد مسجّل لهذا البند.`,'docs');
    if(st.exec>0&&sd.length&&!okd(sd))add('high','التنفيذ / المكتب الفني','تنفيذ قبل اعتماد الرسم التنفيذي: '+L,`المنفّذ ${f2(st.exec)} ${b.unit||''} والرسم ${sd[0].ref||''} بحالة «${DST[sd[0].status]||''}».`,'docs')}
  const o={high:0,med:1,low:2};return A.sort((a,b)=>o[a.sev]-o[b.sev]);
}

/* ---------- data ---------- */
async function boot(){
  try{[db,user,sample,mcp,downloads]=await Promise.all(['db','user','sample','mcp','downloads'].map(n=>claude.use(n).catch(()=>null)))}catch(e){}
  if(!db){$('#view').replaceChildren(h('div',{class:'card empty'},'لازم تفتح الصفحة وإنت مسجّل دخول في Claude عشان البيانات تتحفظ وتتشارك مع فريقك.'));$('#who').textContent='غير متصل';return}
  try{S.uid=await user?.id();const c=await user?.can?.('data.write');S.canWrite=c;}catch(e){}
  const timer=setTimeout(()=>{if(!S.ready){$('#view').replaceChildren(h('div',{class:'card empty'},'البيانات لسه ما وصلتش. تأكد من الاتصال، وهتظهر لوحدها أول ما توصل.'))}},10000);
  unsubs.p=db.collection('projects').onSnapshot(s=>{S.projects=s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.createdAt||'').localeCompare(b.createdAt||''));if(!S.pid||!P()){let saved=null;try{saved=localStorage.getItem('sl_pid')}catch(e){}S.pid=(S.projects.find(p=>p.id===saved)||S.projects[0]||{}).id||null;watchProject()}S.ready=true;clearTimeout(timer);render()},err);
  unsubs.s=db.collection('subs').onSnapshot(s=>{S.subs=s.docs.map(d=>({id:d.id,...d.data()}));render()},err);
}
function err(e){if(e&&e.code==='revoked')return;toast('تعذّر تحميل جزء من البيانات ('+(e&&e.code||'خطأ')+')')}
function watchProject(){
  for(const k of ['b','e','r','d','f'])if(unsubs[k]){unsubs[k]();unsubs[k]=null}
  S.boq=[];S.entries=[];S.proc=[];S.docs=[];S.files=[];S.parsed=[];S.docDraft=null;
  if(!S.pid||!db)return;
  unsubs.b=db.collection('boq').where('projectId','==',S.pid).onSnapshot(s=>{S.boq=s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.code||'').localeCompare(b.code||'',undefined,{numeric:true}));render()},err);
  unsubs.e=db.collection('entries').where('projectId','==',S.pid).onSnapshot(s=>{S.entries=s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.createdAt||'').localeCompare(a.createdAt||''));render()},err);
  unsubs.d=db.collection('docs').where('projectId','==',S.pid).onSnapshot(s=>{S.docs=s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.createdAt||'').localeCompare(a.createdAt||''));render()},err);
  unsubs.f=db.collection('files').where('projectId','==',S.pid).onSnapshot(s=>{S.files=s.docs.map(d=>({id:d.id,...d.data()}));render()},err);
  unsubs.r=db.collection('procurement').where('projectId','==',S.pid).onSnapshot(s=>{S.proc=s.docs.map(d=>({id:d.id,...d.data()}));render()},err);
}
async function save(fn,okMsg){try{const r=await fn();if(okMsg)toast(okMsg);return r}catch(e){toast(e&&e.code==='forbidden'?e.message:'ما اتحفظش: '+(e&&e.message||'خطأ'))}}
const add=(col,data)=>save(()=>db.collection(col).add({...data,projectId:data.projectId??S.pid,createdAt:new Date().toISOString(),by:S.uid||null}));
const upd=(col,id,data)=>save(()=>db.doc(col+'/'+id).update(data));
const del=(col,id)=>{if(!confirm('أرشفة هذا السجل؟ لن يُحذف نهائياً، ويظهر في سجل التعديلات.'))return;return save(()=>db.doc(col+'/'+id).delete(),'اتأرشف')};

/* ---------- shell ---------- */
function render(){
  const sel=$('#proj');sel.replaceChildren(...(S.projects.length?S.projects.map(p=>h('option',{value:p.id,selected:p.id===S.pid},p.name||'مشروع')):[h('option',{value:''},'لا يوجد مشروع')]));
  const t=(location.hash||'#dash').slice(1);S.tab=['dash','inbox','plan','tech','exec','proc','docs','files','alerts','setup','users','audit','account'].includes(t)&&(!['users','audit'].includes(t)||can(t==='users'?'manageUsers':'audit'))?t:'dash';
  const A=S.pid?alerts():[],pend=S.entries.filter(e=>e.status==='pending').length;
  for(const a of document.querySelectorAll('#tabs a')){a.classList.toggle('on',a.dataset.t===S.tab);const old=a.querySelector('.n');if(old)old.remove();const n=a.dataset.t==='alerts'?A.filter(x=>x.sev!=='low').length:a.dataset.t==='inbox'?pend:a.dataset.t==='docs'?dLive().filter(d=>dOpen(d)&&d.due&&d.due<today()).length:0;if(n)a.append(h('span',{class:'n'},n))}
  const v=$('#view');const keep=document.activeElement&&v.contains(document.activeElement)&&['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName);
  if(keep&&S.tab!=='dash'&&S.tab!=='alerts'){renderSoft();return}
  if(S.tab!=='users')S.usersLoaded=false;if(S.tab!=='audit')S.auditLoaded=false;
  if(!S.ready)return;
  if(!S.pid&&!['setup','users','audit','account'].includes(S.tab)){v.replaceChildren(welcome());return}
  v.replaceChildren(({dash:vDash,inbox:vInbox,plan:vPlan,tech:vTech,exec:vExec,proc:vProc,docs:vDocs,files:vFiles,alerts:vAlerts,users:vUsers,audit:vAudit,account:vAccount,setup:vSetup})[S.tab](A));
}
function renderSoft(){clearTimeout(renderSoft.t);renderSoft.t=setTimeout(()=>{const a=document.activeElement;if(a&&['INPUT','TEXTAREA','SELECT'].includes(a.tagName)&&$('#view').contains(a))return renderSoft();render()},1500)}
$('#proj').addEventListener('change',e=>{S.pid=e.target.value;try{localStorage.setItem('sl_pid',S.pid)}catch(x){}watchProject();render()});
$('#newProj').addEventListener('click',()=>{location.hash='#setup';S.newProject=true;render()});
window.addEventListener('hashchange',render);
const ro=()=>S.canWrite===false;
function welcome(){return h('div',{class:'card',style:'max-width:640px;margin:30px auto'},h('h1',null,'ابدأ أول مشروع'),h('p',{class:'sub'},'أنشئ مشروعاً، ثم أضف بنود الـ BOQ والمقاولين الباطن، وبعدها كل إدخال من الموقع يتربط بهم.'),h('div',{class:'mt'},h('button',{class:'pri',onclick:()=>{S.newProject=true;location.hash='#setup';render()}},'إنشاء مشروع')))}
function head(t,s,...right){return h('div',{class:'row',style:'margin-bottom:14px'},h('div',null,h('h1',null,t),s&&h('p',{class:'sub'},s)),h('div',{class:'sp'}),...right)}
function kpi(l,v,d,cls){return h('div',{class:'card kpi'},h('div',{class:'l'},l),h('div',{class:'v'},v),d&&h('div',{class:'d '+(cls||'')},d))}
function chipSev(s){return h('span',{class:'chip '+({high:'c-red',med:'c-amb',low:'c-blu'})[s]},({high:'عالي',med:'متوسط',low:'معلومة'})[s])}
function boqSelect(val,onch){return h('select',{onchange:onch,'aria-label':'البند'},h('option',{value:''},'— بند BOQ —'),S.boq.map(b=>h('option',{value:b.id,selected:b.id===val},boqLabel(b))))}
function subSelect(val,onch){return h('select',{onchange:onch,'aria-label':'المقاول'},h('option',{value:''},'— مقاول باطن —'),S.subs.map(s=>h('option',{value:s.id,selected:s.id===val},s.name)))}
function typeSelect(val,onch){return h('select',{onchange:onch,'aria-label':'النوع'},Object.entries(TYPES).map(([k,l])=>h('option',{value:k,selected:k===val},l)))}

/* ---------- dashboard ---------- */
function vDash(A){
  const T=projectTotals(),p=P();
  const items=S.boq.map(b=>({b,st:stats(b)}));
  const wrap=h('div');
  wrap.append(head(p.name||'المشروع',[p.client&&('المالك: '+p.client),p.consultant&&('الاستشاري: '+p.consultant),'الحد المسموح للفروقات: '+pct(tol()*100)].filter(Boolean).join(' · ')));
  wrap.append(h('div',{class:'grid g4'},
    kpi('قيمة العقد (ر.ق)',f0(T.value),S.boq.length+' بنداً'),
    kpi('المنفّذ المعتمد (ر.ق)',f0(T.earned),T.value?pct(T.earned/T.value*100)+' من العقد':''),
    kpi('المخطط حتى اليوم (ر.ق)',T.hasPlan?f0(T.planned):'—',T.spi!=null?('مؤشر الأداء الزمني SPI '+f2(T.spi)):'أضف تواريخ البنود',T.spi!=null&&T.spi<0.9?'c-red':''),
    kpi('فرق الكميات هذا الشهر (ر.ق)',(T.monthVar<0?'−':'+')+f0(Math.abs(T.monthVar)),T.monthVar<0?'استهلاك أعلى من المخطط':'ضمن المخطط أو أقل',T.monthVar<0?'c-red':''),
    kpi('بانتظار الاعتماد',String(T.pending),'إدخالات من الموقع'),
    (()=>{const op=dLive().filter(dOpen),lt=op.filter(d=>d.due&&d.due<today()).length;return kpi('مراسلات ومستندات مفتوحة',String(op.length),lt?lt+' متأخرة الرد':'لا يوجد تأخير',lt?'c-red':'')})(),
    kpi('تنبيهات مهمة',String(A.filter(a=>a.sev==='high').length),A.filter(a=>a.sev==='med').length+' متوسطة')
  ));
  const top=A.filter(a=>a.sev!=='low').slice(0,5);
  wrap.append(h('div',{class:'grid g2 mt'},
    h('div',{class:'card'},h('h2',null,'المخطط مقابل المنفّذ لكل بند'),items.length?h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,h('th',null,'البند'),h('th',{class:'n'},'العقد'),h('th',{class:'n'},'المنفّذ'),h('th',null,'التقدّم'),h('th',null,''))),h('tbody',null,items.map(({b,st})=>h('tr',null,h('td',null,boqLabel(b)),h('td',{class:'n'},f2(st.qty)+' '+(b.unit||'')),h('td',{class:'n'},f2(st.exec)),h('td',{style:'min-width:110px'},h('div',{class:'bar',title:'الخط الأحمر = المخطط حتى اليوم'},h('i',{style:'width:'+Math.min(100,st.actPct*100)+'%'}),st.plPct!=null&&h('b',{style:'inset-inline-start:'+Math.min(100,st.plPct*100)+'%'})),h('div',{class:'sub'},pct(st.actPct*100)+(st.plPct!=null?' / مخطط '+pct(st.plPct*100):''))),h('td',null,st.over>0?h('span',{class:'chip c-red'},'تجاوز'):st.plPct!=null&&st.plPct-st.actPct>0.1?h('span',{class:'chip c-amb'},'متأخر'):h('span',{class:'chip c-grn'},'سليم'))))))):h('div',{class:'empty'},'لا توجد بنود. أضفها من المكتب الفني.')),
    h('div',{class:'card'},h('div',{class:'row'},h('h2',null,'أهم التنبيهات'),h('div',{class:'sp'}),h('a',{href:'#alerts'},'كل التنبيهات')),top.length?h('div',{class:'grid'},top.map(alertRow)):h('div',{class:'empty'},'لا توجد أخطاء أو تجاوزات حالياً.'),
      h('h3',{class:'mt2'},'آخر الإدخالات'),S.entries.slice(0,5).map(e=>h('div',{class:'row',style:'padding:6px 0;border-bottom:1px solid var(--line)'},h('span',{class:'chip c-gry'},SRC[e.source]||'يدوي'),h('span',null,(TYPES[e.type]||'')+' · '+boqLabel(boqOf(e.boqId))),h('div',{class:'sp'}),h('span',{class:'sub'},e.date),statusChip(e.status))),!S.entries.length&&h('p',{class:'sub'},'لا توجد إدخالات بعد.'))
  ));
  return wrap;
}
function statusChip(s){return h('span',{class:'chip '+({approved:'c-grn',pending:'c-amb',rejected:'c-red'})[s||'pending']},({approved:'معتمد',pending:'بانتظار الاعتماد',rejected:'مرفوض'})[s||'pending'])}
function alertRow(a){return h('div',{class:'alert '+a.sev},chipSev(a.sev),h('div',null,h('strong',null,a.title),h('div',{class:'sub'},a.detail),h('div',{class:'sub'},'القسم: '+a.dept)),h('a',{href:'#'+a.go},'افتح'))}

/* ---------- inbox ---------- */
function vInbox(){
  const w=h('div');
  w.append(head('الإدخال والاعتماد','أي رسالة من الموقع أو إيميل أو إدخال يدوي يتحول لأرقام، وما يدخلش الحسابات غير بعد اعتماد المكتب الفني.'));
  if(ro())w.append(h('div',{class:'note'},'صلاحيتك عرض فقط. اطلب صلاحية Contributor عشان تقدر تسجّل.'));
  if(!S.boq.length)w.append(h('div',{class:'note mt'},'أضف بنود الـ BOQ أولاً من المكتب الفني، عشان الذكاء الاصطناعي يربط الرسائل بالبنود الصحيحة.'));
  const txt=h('textarea',{id:'aiText',placeholder:'الصق هنا رسالة الواتساب أو نص الإيميل، مثلاً:\nصبينا سقف الدور الأول 98 م³ والمخطط 100، 12 عامل، المضخة اتأخرت ساعتين'});
  const sender=h('input',{id:'aiSender',placeholder:'المرسل (مثلاً م. أحمد – الموقع)'});
  const src=h('select',{id:'aiSrc'},Object.entries(SRC).map(([k,l])=>h('option',{value:k},l)));
  const img=h('input',{type:'file',accept:'image/*',id:'aiImg','aria-label':'صورة شاشة'});
  const btn=h('button',{class:'pri',onclick:()=>analyze(txt.value,sender.value,src.value,img.files[0])},'حلّل بالذكاء الاصطناعي');
  w.append(h('div',{class:'grid g2 mt'},
    h('div',{class:'card'},h('h2',null,'1 · الصق رسالة (واتساب أو غيرها)'),txt,h('div',{class:'form mt'},h('label',null,'المرسل',sender),h('label',null,'المصدر',src),h('label',null,'صورة شاشة (اختياري)',img)),h('div',{class:'row mt'},btn,h('span',{class:'sub',id:'aiStatus'},sample?'':'الذكاء الاصطناعي غير متاح في هذا العرض؛ استخدم الإدخال اليدوي.'))),
    h('div',{class:'card'},h('h2',null,'2 · من جروب تليجرام (تلقائي)'),tgBox())
  ));
  if(S.parsed.length)w.append(parsedBox());
  w.append(h('div',{class:'card mt'},h('h2',null,'3 · إدخال يدوي'),manualForm()));
  const pend=S.entries.filter(e=>e.status==='pending');
  w.append(h('div',{class:'card mt'},h('h2',null,'بانتظار الاعتماد ('+pend.length+')'),pend.length?h('div',{class:'scroll'},entryTable(pend,true)):h('div',{class:'empty'},'لا يوجد شيء بانتظار الاعتماد.')));
  return w;
}
function mailBox(){
  const q=h('input',{id:'mailQ',dir:'ltr',value:S.mailQ||'newer_than:7d (subject:daily OR subject:يومية OR subject:report OR subject:تقرير)','aria-label':'بحث Gmail'});
  const list=h('div',{class:'grid mt'},S.mail.map(t=>h('div',{class:'row',style:'border-bottom:1px solid var(--line);padding:6px 0'},h('div',{style:'flex:1'},h('strong',null,t.subject||'(بدون عنوان)'),h('div',{class:'sub'},(t.sender||'')+' · '+(t.date||''))),h('button',{onclick:()=>pullMail(t)},'كميات'),h('button',{onclick:()=>pullMail(t,'doc')},'سجّل كمراسلة'))));
  return h('div',null,h('p',{class:'sub'},'ابحث في إيميلك عن التقارير اليومية، واختار الإيميل، والنظام يحوّله لإدخالات.'),h('div',{class:'row mt'},h('div',{style:'flex:1'},q),h('button',{onclick:()=>searchMail(q.value)},'بحث')),h('div',{class:'sub',id:'mailStatus'},mcp?'':'ربط Gmail غير متاح في هذا العرض.'),list);
}
async function searchMail(q){
  S.mailQ=q;const st=$('#mailStatus');
  if(!mcp){st.textContent='ربط Gmail غير متاح هنا. افتح الصفحة من Claude وإنت رابط Gmail.';return}
  st.textContent='جارٍ البحث…';
  try{const r=await mcp.callTool('Gmail','search_threads',{query:q,pageSize:10,view:'THREAD_VIEW_MINIMAL'});const th=(r.payload&&r.payload.threads)||[];S.mail=th.map(t=>{const m=(t.messages||[])[0]||{};return{id:t.id,subject:m.subject,sender:m.sender,date:m.date}});st.textContent=S.mail.length?'':'ما فيش إيميلات مطابقة.';render()}
  catch(e){st.textContent=mailErr(e)}
}
function mailErr(e){const c=e&&e.code;return c==='server_not_connected'?'Gmail غير مربوط. أضفه من إعدادات Claude ← Connectors.':c==='needs_reauth'?'لازم تعيد ربط Gmail من إعدادات Claude ← Connectors.':c==='not_in_manifest'||c==='approval_required'?'محتاج توافق على وصول الصفحة لـ Gmail.':'تعذّر الوصول للإيميل ('+(c||'خطأ')+')'}
async function pullMail(t,mode){
  const st=$('#mailStatus');st.textContent='جارٍ قراءة الإيميل…';
  try{const r=await mcp.callTool('Gmail','get_thread',{threadId:t.id,messageFormat:'PLAIN_TEXT'});const ms=(r.payload&&r.payload.messages)||[];const body=ms.map(m=>(m.subject?('الموضوع: '+m.subject+'\n'):'')+(m.plaintextBody||m.snippet||'')).join('\n---\n').slice(0,8000);st.textContent='';if(mode==='doc'){location.hash='#docs';analyzeDoc(body,null,t.sender||'')}else analyze(body,t.sender||'',"email",null)}
  catch(e){st.textContent=mailErr(e)}
}
async function analyze(text,sender,source,file){
  const st=$('#aiStatus');
  if(!sample){st&&(st.textContent='الذكاء الاصطناعي غير متاح هنا.');return}
  if(!text.trim()&&!file){st.textContent='الصق الرسالة الأول.';return}
  st.textContent='جارٍ التحليل…';
  const cat={boq:S.boq.slice(0,250).map(b=>({id:b.id,code:b.code,desc:b.desc,unit:b.unit})),subs:S.subs.map(s=>({id:s.id,name:s.name,trade:s.trade}))};
  const prompt=`أنت مساعد مكتب فني في مشروع إنشاءات. حوّل الرسالة التالية من الموقع إلى إدخالات منظمة.
القواعد: استخدم فقط ما ورد في الرسالة ولا تخترع أرقاماً. اربط كل إدخال ببند BOQ ومقاول من القوائم إن أمكن (استخدم id)، وإلا null. التاريخ بصيغة YYYY-MM-DD (اليوم ${today()} إذا لم يُذكر). الأنواع: qty (كمية منفّذة)، material (توريد مواد للموقع)، labor (عمالة: عدد في labor)، equip (معدات)، delay (تأخير أو توقف: الساعات في delayHours)، note.
planned = الكمية المخططة إذا ذُكرت، actual = الكمية الفعلية.
القوائم: ${JSON.stringify(cat)}
أرجع JSON فقط بالشكل: {"entries":[{"type":"qty","date":"YYYY-MM-DD","boqId":null,"subId":null,"planned":null,"actual":null,"unit":"","labor":null,"delayHours":null,"note":"وصف قصير بالعربي"}]}
الرسالة:
"""${text.slice(0,8000)}"""`;
  try{
    const opts={modelTier:'default'};
    if(file){const lim=await sample.limits?.().catch(()=>null);if(lim&&lim.images)opts.images=[file]}
    const out=await sample.json(prompt,opts);
    const list=(out&&out.entries)||[];
    S.parsed=list.map(x=>({type:TYPES[x.type]?x.type:'note',date:/^\d{4}-\d{2}-\d{2}$/.test(x.date||'')?x.date:today(),boqId:boqOf(x.boqId)?x.boqId:'',subId:subOf(x.subId)?x.subId:'',planned:x.planned??'',actual:x.actual??'',unit:x.unit||'',labor:x.labor??'',delayHours:x.delayHours??'',note:x.note||'',source,sender,raw:text.slice(0,2000)}));
    st.textContent=S.parsed.length?('اتطلع '+S.parsed.length+' إدخال. راجعهم واحفظ.'):'ما لقيتش أرقام واضحة في الرسالة.';
    render();
  }catch(e){st.textContent=e&&e.code==='not_granted'?'الذكاء الاصطناعي غير مفعّل على الخادم بعد.':e&&e.code==='rate_limited'?'حاول بعد دقيقة.':'تعذّر التحليل ('+(e&&e.code||'خطأ')+')'}
}
function parsedBox(){
  const rows=S.parsed.map((x,i)=>h('tr',null,
    h('td',null,typeSelect(x.type,e=>x.type=e.target.value)),
    h('td',null,h('input',{type:'date',value:x.date,onchange:e=>x.date=e.target.value})),
    h('td',{style:'min-width:180px'},boqSelect(x.boqId,e=>x.boqId=e.target.value)),
    h('td',{style:'min-width:140px'},subSelect(x.subId,e=>x.subId=e.target.value)),
    h('td',null,h('input',{inputmode:'decimal',value:x.planned,oninput:e=>x.planned=e.target.value,style:'width:80px','aria-label':'المخطط'})),
    h('td',null,h('input',{inputmode:'decimal',value:x.actual,oninput:e=>x.actual=e.target.value,style:'width:80px','aria-label':'الفعلي'})),
    h('td',null,h('input',{inputmode:'decimal',value:x.labor,oninput:e=>x.labor=e.target.value,style:'width:60px','aria-label':'عمالة'})),
    h('td',null,h('input',{inputmode:'decimal',value:x.delayHours,oninput:e=>x.delayHours=e.target.value,style:'width:60px','aria-label':'ساعات تأخير'})),
    h('td',{style:'min-width:160px'},h('input',{value:x.note,oninput:e=>x.note=e.target.value,'aria-label':'ملاحظة'})),
    h('td',null,h('button',{class:'no',onclick:()=>{S.parsed.splice(i,1);render()},'aria-label':'حذف'},'×'))));
  return h('div',{class:'card mt',style:'border-color:var(--blue)'},h('div',{class:'row'},h('h2',null,'نتيجة التحليل — راجع قبل الحفظ'),h('div',{class:'sp'}),h('button',{onclick:()=>{S.parsed=[];render()}},'إلغاء'),h('button',{class:'pri',onclick:saveParsed},'إرسال للاعتماد')),
    h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['النوع','التاريخ','البند','المقاول','المخطط','الفعلي','عمالة','تأخير (س)','ملاحظة',''].map(t=>h('th',null,t)))),h('tbody',null,rows))),
    S.parsed[0]?.raw&&h('div',{class:'raw mt'},S.parsed[0].raw));
}
async function saveParsed(){if(ro())return toast('صلاحيتك عرض فقط.');const L=S.parsed.slice();S.parsed=[];for(const x of L)await add('entries',clean({...x,status:'pending'}));toast('اتبعت '+L.length+' إدخال للاعتماد');const t=$('#aiText');if(t)t.value='';render()}
function clean(x){return{type:x.type,date:x.date||today(),boqId:x.boqId||null,subId:x.subId||(boqOf(x.boqId)?.subId)||null,planned:x.planned===''||x.planned==null?null:num(x.planned),actual:x.actual===''||x.actual==null?null:num(x.actual),unit:x.unit||boqOf(x.boqId)?.unit||'',labor:x.labor===''||x.labor==null?null:num(x.labor),delayHours:x.delayHours===''||x.delayHours==null?null:num(x.delayHours),note:x.note||'',source:x.source||'manual',sender:x.sender||'',raw:x.raw||'',status:x.status||'pending'}}
function manualForm(){
  const x={type:'qty',date:today(),boqId:'',subId:'',planned:'',actual:'',labor:'',delayHours:'',note:'',source:'manual'};
  return h('form',{class:'form',onsubmit:async e=>{e.preventDefault();if(ro())return toast('صلاحيتك عرض فقط.');await add('entries',clean(x));toast('اتسجل وبانتظار الاعتماد');e.target.reset();x.boqId='';x.planned='';x.actual='';x.note=''}},
    h('label',null,'النوع',typeSelect(x.type,e=>x.type=e.target.value)),
    h('label',null,'التاريخ',h('input',{type:'date',value:x.date,onchange:e=>x.date=e.target.value})),
    h('label',null,'البند',boqSelect('',e=>{x.boqId=e.target.value;const b=boqOf(x.boqId);if(b&&!x.subId)x.subId=b.subId||''})),
    h('label',null,'المقاول الباطن',subSelect('',e=>x.subId=e.target.value)),
    h('label',null,'الكمية المخططة',h('input',{inputmode:'decimal',oninput:e=>x.planned=e.target.value})),
    h('label',null,'الكمية الفعلية',h('input',{inputmode:'decimal',oninput:e=>x.actual=e.target.value})),
    h('label',null,'عمالة',h('input',{inputmode:'decimal',oninput:e=>x.labor=e.target.value})),
    h('label',null,'ساعات تأخير',h('input',{inputmode:'decimal',oninput:e=>x.delayHours=e.target.value})),
    h('label',{style:'grid-column:1/-1'},'ملاحظة',h('input',{oninput:e=>x.note=e.target.value})),
    h('div',null,h('button',{class:'pri',type:'submit'},'تسجيل')));
}
function entryTable(list,approve){
  return h('table',null,h('thead',null,h('tr',null,['التاريخ','النوع','البند','المقاول','مخطط','فعلي','عمالة','تأخير','المصدر','الحالة',''].map(t=>h('th',null,t)))),
    h('tbody',null,list.map(e=>h('tr',null,h('td',{class:'n'},e.date),h('td',null,TYPES[e.type]||''),h('td',null,boqLabel(boqOf(e.boqId)),e.note&&h('div',{class:'sub'},e.note),e.raw&&approve&&h('details',null,h('summary',{class:'sub'},'النص الأصلي'),h('div',{class:'raw'},e.raw)),S.files.filter(f=>f.refCol==='entries'&&f.refId===e.id).map(f=>h('div',null,h('a',{href:f.url},'📷 '+f.name)))),h('td',null,subOf(e.subId)?.name||'—'),h('td',{class:'n'},e.planned!=null?f2(e.planned):''),h('td',{class:'n'},e.actual!=null?f2(e.actual)+' '+(e.unit||''):''),h('td',{class:'n'},e.labor!=null?f0(e.labor):''),h('td',{class:'n'},e.delayHours!=null?f2(e.delayHours)+' س':''),h('td',null,(SRC[e.source]||'يدوي')+(e.sender?' · '+e.sender:'')),h('td',null,statusChip(e.status)),
      h('td',{style:'white-space:nowrap'},approve?(can('approve')&&e.by!==S.uid?[h('button',{class:'ok',onclick:()=>upd('entries',e.id,{status:'approved',approvedBy:S.uid||null,approvedAt:new Date().toISOString()})},'اعتماد'),' ',h('button',{class:'no',onclick:()=>upd('entries',e.id,{status:'rejected',approvedBy:S.uid||null,approvedAt:new Date().toISOString()})},'رفض')]:h('span',{class:'sub'},e.by===S.uid?'إدخالك؛ يعتمده شخص آخر':'بانتظار المكتب الفني')):(can('archive')?h('button',{class:'no',onclick:()=>del('entries',e.id)},'أرشفة'):''))))));
}

/* ---------- planning ---------- */
function vPlan(){
  const w=h('div');const p=P();
  w.append(head('التخطيط','تواريخ كل بند هي خط الأساس. النظام يقارن المنفّذ المعتمد بالمخطط حتى اليوم، ويطلّع البنود المتأخرة وسجلات التأخير.'));
  w.append(h('div',{class:'card'},h('h2',null,'المنحنى التراكمي: المخطط مقابل المنفّذ (ر.ق)'),h('div',{class:'fig',id:'scurve'}),h('p',{class:'sub'},'الخط الرفيع = المخطط من تواريخ البنود · الخط السميك = المنفّذ المعتمد')));
  setTimeout(drawCurve,0);
  w.append(h('div',{class:'card mt'},h('h2',null,'جدول البنود'),S.boq.length?h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['البند','البداية','النهاية','مخطط اليوم','منفّذ','الفرق','الحالة'].map(t=>h('th',null,t)))),h('tbody',null,S.boq.map(b=>{const st=stats(b);const gap=st.plPct==null?null:st.actPct-st.plPct;return h('tr',null,h('td',null,boqLabel(b)),h('td',null,h('input',{type:'date',value:b.start||'',disabled:!can('planDates'),onchange:e=>upd('boq',b.id,{start:e.target.value})})),h('td',null,h('input',{type:'date',value:b.finish||'',disabled:!can('planDates'),onchange:e=>upd('boq',b.id,{finish:e.target.value})})),h('td',{class:'n'},st.plPct==null?'—':pct(st.plPct*100)),h('td',{class:'n'},pct(st.actPct*100)),h('td',{class:'n'},gap==null?'—':(gap>=0?'+':'')+pct(gap*100)),h('td',null,st.plPct==null?h('span',{class:'chip c-gry'},'بلا تواريخ'):st.plPct>=1&&st.actPct<0.999?h('span',{class:'chip c-red'},'متأخر عن النهاية'):gap<-0.1?h('span',{class:'chip c-amb'},'متأخر'):h('span',{class:'chip c-grn'},'في الموعد')))})))):h('div',{class:'empty'},'لا توجد بنود.')));
  const del_=S.entries.filter(e=>e.type==='delay'&&e.status==='approved');
  w.append(h('div',{class:'card mt'},h('h2',null,'سجل التأخير والتوقفات (للمطالبات)'),del_.length?h('div',{class:'scroll'},entryTable(del_,false)):h('div',{class:'empty'},'لا توجد سجلات تأخير معتمدة.'),del_.length&&h('div',{class:'row mt'},h('button',{onclick:()=>exportDelays(del_)},'تنزيل سجل التأخير (CSV)'))));
  return w;
}
function drawCurve(){
  const box=$('#scurve');if(!box)return;const W=box.clientWidth||600,H=box.clientHeight||260;
  const dated=S.boq.filter(b=>b.start&&b.finish);const p=P()||{};
  const starts=dated.map(b=>Date.parse(b.start)).concat(S.entries.map(e=>Date.parse(e.date)).filter(isFinite));const ends=dated.map(b=>Date.parse(b.finish)).concat([Date.now()]);
  if(!starts.length){box.replaceChildren(h('div',{class:'empty'},'أضف تواريخ للبنود لرسم المنحنى.'));return}
  const t0=Math.min(...starts),t1=Math.max(...ends);const N=40,pts=[];
  for(let i=0;i<=N;i++){const t=t0+(t1-t0)*i/N,d=new Date(t).toISOString().slice(0,10);let pl=0,ac=0;for(const b of S.boq){const v=num(b.qty)*num(b.rate);const pp=plannedPct(b,d);if(pp!=null)pl+=v*pp}for(const e of S.entries)if(e.status==='approved'&&e.type==='qty'&&e.date<=d){const b=boqOf(e.boqId);if(b)ac+=num(e.actual)*num(b.rate)}pts.push({t,pl,ac:t<=Date.now()?ac:null})}
  const max=Math.max(1,...pts.map(q=>Math.max(q.pl,q.ac||0)));const L=56,R=12,Tp=12,B=28;
  const X=t=>L+(W-L-R)*(t-t0)/Math.max(1,t1-t0),Y=v=>Tp+(H-Tp-B)*(1-v/max);
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.style.direction='ltr';svg.setAttribute('aria-label','المنحنى التراكمي المخطط مقابل المنفّذ');
  const mk=(n,a,txt)=>{const e=document.createElementNS(ns,n);for(const k in a)e.setAttribute(k,a[k]);if(txt!=null)e.textContent=txt;svg.append(e);return e};
  for(let k=0;k<=4;k++){const v=max*k/4;mk('line',{x1:L,x2:W-R,y1:Y(v),y2:Y(v),stroke:'currentColor','stroke-opacity':.12});if(W>420)mk('text',{x:L-6,y:Y(v)+4,'text-anchor':'end','font-size':11,fill:'currentColor','fill-opacity':.6,style:'direction:ltr'},v>=1e6?(v/1e6).toFixed(1)+'M':Math.round(v/1e3)+'K')}
  mk('line',{x1:X(Date.now()),x2:X(Date.now()),y1:Tp,y2:H-B,stroke:'#e8251a','stroke-dasharray':'4 4'});mk('text',{x:X(Date.now())+4,y:Tp+10,'font-size':11,fill:'#e8251a'},'اليوم');
  mk('path',{d:pts.map((q,i)=>(i?'L':'M')+X(q.t)+' '+Y(q.pl)).join(''),fill:'none',stroke:'currentColor','stroke-opacity':.5,'stroke-width':1.5});
  const ac=pts.filter(q=>q.ac!=null);if(ac.length)mk('path',{d:ac.map((q,i)=>(i?'L':'M')+X(q.t)+' '+Y(q.ac)).join(''),fill:'none',stroke:'currentColor','stroke-width':3});
  mk('text',{x:L,y:H-8,'font-size':11,fill:'currentColor','fill-opacity':.6},new Date(t0).toISOString().slice(0,10));mk('text',{x:W-R,y:H-8,'font-size':11,'text-anchor':'end',fill:'currentColor','fill-opacity':.6},new Date(t1).toISOString().slice(0,10));
  box.replaceChildren(svg);
}
window.addEventListener('resize',()=>{clearTimeout(drawCurve.t);drawCurve.t=setTimeout(drawCurve,150)});

/* ---------- technical office ---------- */
function vTech(){
  const w=h('div');
  w.append(head('المكتب الفني','بنود الـ BOQ هي العمود الفقري: كل إدخال وكل أمر شراء وكل مستخلص مربوط بيها.'));
  w.append(ipcBox());
  const nb={code:'',desc:'',unit:'',qty:'',rate:'',subId:'',start:'',finish:''};
  if(can('boq'))w.append(h('div',{class:'card mt'},h('h2',null,'إضافة بند'),h('form',{class:'form',onsubmit:async e=>{e.preventDefault();if(ro())return toast('صلاحيتك عرض فقط.');if(!nb.desc)return toast('اكتب وصف البند');await add('boq',{...nb,qty:num(nb.qty),rate:num(nb.rate)});toast('اتضاف البند');e.target.reset();for(const k in nb)nb[k]=''}},
    h('label',null,'الكود',h('input',{oninput:e=>nb.code=e.target.value})),h('label',{style:'grid-column:span 2'},'الوصف',h('input',{oninput:e=>nb.desc=e.target.value})),h('label',null,'الوحدة',h('input',{oninput:e=>nb.unit=e.target.value,placeholder:'م³'})),h('label',null,'الكمية',h('input',{inputmode:'decimal',oninput:e=>nb.qty=e.target.value})),h('label',null,'سعر الوحدة',h('input',{inputmode:'decimal',oninput:e=>nb.rate=e.target.value})),h('label',null,'المقاول الباطن',subSelect('',e=>nb.subId=e.target.value)),h('label',null,'البداية',h('input',{type:'date',onchange:e=>nb.start=e.target.value})),h('label',null,'النهاية',h('input',{type:'date',onchange:e=>nb.finish=e.target.value})),h('div',null,h('button',{class:'pri',type:'submit'},'إضافة')))));
  const bulk=h('textarea',{placeholder:'كل سطر بند: الكود | الوصف | الوحدة | الكمية | السعر\nمثال:\nC-01 | خرسانة مسلحة للأسقف C40 | م³ | 420 | 520'});
  if(can('boq'))w.append(h('details',{class:'card mt'},h('summary',null,h('strong',null,'لصق بنود كثيرة من Excel')),h('p',{class:'sub'},'انسخ الأعمدة من Excel والصقها (تقبل الفاصل | أو Tab).'),bulk,h('div',{class:'row mt'},h('button',{onclick:async()=>{if(ro())return toast('صلاحيتك عرض فقط.');const lines=bulk.value.split('\n').map(l=>l.split(/\t|\|/).map(c=>c.trim())).filter(c=>c.length>=2&&c[1]);for(const c of lines)await add('boq',{code:c[0]||'',desc:c[1],unit:c[2]||'',qty:num(c[3]),rate:num(c[4]),subId:'',start:'',finish:''});toast('اتضاف '+lines.length+' بند');bulk.value=''}},'إضافة البنود'))));
  w.append(h('div',{class:'card mt'},h('h2',null,'بنود الـ BOQ'),S.boq.length?h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['الكود','الوصف','الوحدة','الكمية','السعر','القيمة','المنفّذ','المقاول',''].map(t=>h('th',null,t)))),h('tbody',null,S.boq.map(b=>{const st=stats(b);return h('tr',null,h('td',null,b.code),h('td',null,b.desc),h('td',null,b.unit),h('td',null,h('input',{inputmode:'decimal',value:b.qty,disabled:!can('boq'),style:'width:90px',onchange:e=>upd('boq',b.id,{qty:num(e.target.value)})})),h('td',null,h('input',{inputmode:'decimal',value:b.rate,disabled:!can('boq'),style:'width:90px',onchange:e=>upd('boq',b.id,{rate:num(e.target.value)})})),h('td',{class:'n'},f0(st.value)),h('td',{class:'n'},f2(st.exec)+(st.over?' ⚠':'')),h('td',{style:'min-width:140px'},subSelect(b.subId,e=>upd('boq',b.id,{subId:e.target.value}))),h('td',null,can('archive')&&h('button',{class:'no',onclick:()=>del('boq',b.id)},'أرشفة')))})))):h('div',{class:'empty'},'لا توجد بنود بعد.')));
  return w;
}
function ipcData(subId,month){
  const ms=month+'-01';const items=S.boq.filter(b=>b.subId===subId);const s=subOf(subId)||{};const ret=num(s.retention??10)/100;
  const rows=items.map(b=>{const appr=S.entries.filter(e=>e.boqId===b.id&&e.status==='approved'&&e.type==='qty');const prev=appr.filter(e=>e.date<ms).reduce((a,e)=>a+num(e.actual),0);const cur=appr.filter(e=>monthOf(e.date)===month).reduce((a,e)=>a+num(e.actual),0);const r=num(b.rate);return{b,prev,cur,cum:prev+cur,rate:r,prevV:prev*r,curV:cur*r,cumV:(prev+cur)*r,over:prev+cur>num(b.qty)*(1+tol())}}).filter(r=>r.cum>0);
  const cumV=rows.reduce((a,r)=>a+r.cumV,0),prevV=rows.reduce((a,r)=>a+r.prevV,0),curV=cumV-prevV;
  const pend=S.entries.filter(e=>e.status==='pending'&&e.subId===subId&&monthOf(e.date)===month).length;
  return{rows,cumV,prevV,curV,ret,retCum:cumV*ret,retPrev:prevV*ret,net:curV*(1-ret),sub:s,pend}
}
function ipcBox(){
  if(!S.ipc.month)S.ipc.month=monthOf(today());
  const subs=S.subs;if(!S.ipc.sub&&subs[0])S.ipc.sub=subs[0].id;
  const d=S.ipc.sub?ipcData(S.ipc.sub,S.ipc.month):null;
  return h('div',{class:'card',style:'border-color:var(--ink)'},h('div',{class:'row'},h('h2',null,'مستخلص المقاول الباطن'),h('div',{class:'sp'}),h('label',null,'المقاول',subSelect(S.ipc.sub,e=>{S.ipc.sub=e.target.value;render()})),h('label',null,'الشهر',h('input',{type:'month',value:S.ipc.month,onchange:e=>{S.ipc.month=e.target.value;render()}}))),
    !d?h('div',{class:'empty'},'أضف مقاولاً باطناً من الإعدادات.'):h('div',null,
      d.pend?h('div',{class:'note mt'},'فيه '+d.pend+' إدخال لنفس المقاول والشهر لسه بانتظار الاعتماد، ومش داخلين في المستخلص.'):null,
      d.rows.length?h('div',{class:'scroll mt'},h('table',null,h('thead',null,h('tr',null,['البند','الوحدة','السابق','الحالي','التراكمي','السعر','قيمة الحالي','قيمة التراكمي'].map(t=>h('th',null,t)))),h('tbody',null,d.rows.map(r=>h('tr',null,h('td',null,boqLabel(r.b),r.over&&h('span',{class:'chip c-red',style:'margin-inline-start:6px'},'تجاوز العقد')),h('td',null,r.b.unit),h('td',{class:'n'},f2(r.prev)),h('td',{class:'n'},f2(r.cur)),h('td',{class:'n'},f2(r.cum)),h('td',{class:'n'},f2(r.rate)),h('td',{class:'n'},f0(r.curV)),h('td',{class:'n'},f0(r.cumV))))))):h('div',{class:'empty'},'لا توجد كميات معتمدة لهذا المقاول.'),
      h('div',{class:'grid g4 mt'},kpi('إجمالي التراكمي',f0(d.cumV)),kpi('ناقص السابق',f0(d.prevV)),kpi('محتجزات '+pct(d.ret*100),f0(d.curV*d.ret)),kpi('صافي المستحق هذا الشهر',f0(d.net))),
      h('div',{class:'row mt'},h('button',{class:'pri',onclick:()=>exportIPC(d,'html')},'تنزيل المستخلص'),h('button',{onclick:()=>exportIPC(d,'csv')},'تنزيل CSV'),!downloads&&h('span',{class:'sub'},'التنزيل غير متاح في هذا العرض.'))));
}
async function dl(name,content,type){if(!downloads)return toast('التنزيل غير متاح هنا.');try{await downloads.save({filename:name,data:new Blob([content],{type})});}catch(e){toast('ما اتنزلش الملف')}}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const csvq=s=>'"'+String(s??'').replace(/"/g,'""')+'"';
function exportIPC(d,kind){
  const p=P()||{},nm=(d.sub.name||'sub').replace(/[^\w؀-ۿ-]+/g,'_');
  if(kind==='csv'){const L=[['البند','الوحدة','السابق','الحالي','التراكمي','السعر','قيمة الحالي','قيمة التراكمي'].map(csvq).join(',')].concat(d.rows.map(r=>[boqLabel(r.b),r.b.unit,r.prev,r.cur,r.cum,r.rate,Math.round(r.curV),Math.round(r.cumV)].map(csvq).join(',')));L.push('',['إجمالي التراكمي',Math.round(d.cumV)].map(csvq).join(','),['السابق',Math.round(d.prevV)].map(csvq).join(','),['المحتجزات',Math.round(d.curV*d.ret)].map(csvq).join(','),['الصافي',Math.round(d.net)].map(csvq).join(','));return dl(`IPC_${nm}_${S.ipc.month}.csv`,'﻿'+L.join('\n'),'text/csv')}
  const html=`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>مستخلص ${esc(d.sub.name)} ${esc(S.ipc.month)}</title><style>body{font-family:Tahoma,Arial,sans-serif;margin:32px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #999;padding:6px 8px;text-align:right}td.n{text-align:left;direction:ltr}.tot td{font-weight:bold;background:#f1f3f5}.sig{display:flex;justify-content:space-between;margin-top:60px}</style></head><body><h1>مستخلص أعمال مقاول باطن — ${esc(S.ipc.month)}</h1><p>المشروع: ${esc(p.name)} · المقاول: ${esc(d.sub.name)} (${esc(d.sub.trade||'')})</p><table><tr><th>البند</th><th>الوحدة</th><th>السابق</th><th>الحالي</th><th>التراكمي</th><th>السعر</th><th>قيمة الحالي</th><th>قيمة التراكمي</th></tr>${d.rows.map(r=>`<tr><td>${esc(boqLabel(r.b))}</td><td>${esc(r.b.unit)}</td><td class="n">${f2(r.prev)}</td><td class="n">${f2(r.cur)}</td><td class="n">${f2(r.cum)}</td><td class="n">${f2(r.rate)}</td><td class="n">${f0(r.curV)}</td><td class="n">${f0(r.cumV)}</td></tr>`).join('')}<tr class="tot"><td colspan="7">إجمالي الأعمال التراكمية</td><td class="n">${f0(d.cumV)}</td></tr><tr class="tot"><td colspan="7">ناقص: المستخلصات السابقة</td><td class="n">${f0(d.prevV)}</td></tr><tr class="tot"><td colspan="7">قيمة أعمال هذا المستخلص</td><td class="n">${f0(d.curV)}</td></tr><tr class="tot"><td colspan="7">ناقص: المحتجزات ${pct(d.ret*100)}</td><td class="n">${f0(d.curV*d.ret)}</td></tr><tr class="tot"><td colspan="7">صافي المستحق</td><td class="n">${f0(d.net)}</td></tr></table><div class="sig"><span>المكتب الفني</span><span>مدير المشروع</span><span>المقاول الباطن</span></div><p style="font-size:11px;color:#666">صادر من سجل الموقع بتاريخ ${today()} — الكميات من الإدخالات المعتمدة فقط.</p></body></html>`;
  return dl(`IPC_${nm}_${S.ipc.month}.html`,html,'text/html');
}
function exportDelays(list){const L=[['التاريخ','المقاول','البند','ساعات التأخير','الوصف','المصدر','المرسل'].map(csvq).join(',')].concat(list.map(e=>[e.date,subOf(e.subId)?.name||'',boqLabel(boqOf(e.boqId)),e.delayHours??'',e.note,SRC[e.source]||'',e.sender].map(csvq).join(',')));dl(`Delay_Records_${today()}.csv`,'﻿'+L.join('\n'),'text/csv')}

/* ---------- execution ---------- */
function vExec(){
  const w=h('div');S.fx=S.fx||{type:'',status:'',month:''};
  w.append(head('التنفيذ','سجل يومي لكل ما يحدث في الموقع: كميات، عمالة، معدات، توريدات، توقفات.'));
  const m=monthOf(today());const appr=S.entries.filter(e=>e.status==='approved'&&monthOf(e.date)===m);
  w.append(h('div',{class:'grid g4'},kpi('إدخالات هذا الشهر',String(appr.length)),kpi('متوسط العمالة اليومية',(()=>{const L=appr.filter(e=>e.type==='labor');const days=new Set(L.map(e=>e.date)).size;return days?f0(L.reduce((a,e)=>a+num(e.labor),0)/days):'—'})()),kpi('ساعات توقف',f2(appr.filter(e=>e.type==='delay').reduce((a,e)=>a+num(e.delayHours),0))),kpi('مرفوض هذا الشهر',String(S.entries.filter(e=>e.status==='rejected'&&monthOf(e.date)===m).length))));
  const F=S.fx;const list=S.entries.filter(e=>(!F.type||e.type===F.type)&&(!F.status||e.status===F.status)&&(!F.month||monthOf(e.date)===F.month));
  w.append(h('div',{class:'card mt'},h('div',{class:'row'},h('h2',null,'السجل اليومي'),h('div',{class:'sp'}),h('select',{'aria-label':'النوع',onchange:e=>{F.type=e.target.value;render()}},h('option',{value:''},'كل الأنواع'),Object.entries(TYPES).map(([k,l])=>h('option',{value:k,selected:F.type===k},l))),h('select',{'aria-label':'الحالة',onchange:e=>{F.status=e.target.value;render()}},h('option',{value:''},'كل الحالات'),[['approved','معتمد'],['pending','بانتظار'],['rejected','مرفوض']].map(([k,l])=>h('option',{value:k,selected:F.status===k},l))),h('input',{type:'month',value:F.month,'aria-label':'الشهر',style:'width:auto',onchange:e=>{F.month=e.target.value;render()}})),
    list.length?h('div',{class:'scroll mt'},entryTable(list.slice(0,300),false)):h('div',{class:'empty'},'لا توجد إدخالات مطابقة.')));
  return w;
}

/* ---------- procurement ---------- */
function vProc(){
  const w=h('div');
  w.append(head('المشتريات','كل أمر شراء مربوط ببند. النظام يقارن المورَّد بالمنفّذ (الهالك)، وسعر الشراء بسعر البند.'));
  const np={material:'',boqId:'',supplier:'',unit:'',qtyOrdered:'',unitPrice:'',poNo:'',status:'ordered'};
  if(can('procurement'))w.append(h('div',{class:'card'},h('h2',null,'أمر شراء جديد'),h('form',{class:'form',onsubmit:async e=>{e.preventDefault();if(ro())return toast('صلاحيتك عرض فقط.');if(!np.material)return toast('اكتب اسم المادة');await add('procurement',{...np,qtyOrdered:num(np.qtyOrdered),unitPrice:num(np.unitPrice),qtyDelivered:0,date:today()});toast('اتسجل أمر الشراء');e.target.reset();for(const k in np)np[k]=k==='status'?'ordered':''}},
    h('label',{style:'grid-column:span 2'},'المادة',h('input',{oninput:e=>np.material=e.target.value,placeholder:'خرسانة جاهزة C40'})),h('label',{style:'grid-column:span 2'},'البند المرتبط',boqSelect('',e=>{np.boqId=e.target.value;np.unit=boqOf(np.boqId)?.unit||np.unit})),h('label',null,'المورد',h('input',{oninput:e=>np.supplier=e.target.value})),h('label',null,'رقم أمر الشراء',h('input',{oninput:e=>np.poNo=e.target.value})),h('label',null,'الكمية المطلوبة',h('input',{inputmode:'decimal',oninput:e=>np.qtyOrdered=e.target.value})),h('label',null,'سعر الوحدة',h('input',{inputmode:'decimal',oninput:e=>np.unitPrice=e.target.value})),h('div',null,h('button',{class:'pri',type:'submit'},'تسجيل')))));
  w.append(h('div',{class:'card mt'},h('h2',null,'أوامر الشراء والتوريد'),S.proc.length?h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['رقم','المادة','البند','المورد','مطلوب','مورَّد','سعر الوحدة','القيمة','الحالة',''].map(t=>h('th',null,t)))),h('tbody',null,S.proc.map(p=>h('tr',null,h('td',null,p.poNo||'—'),h('td',null,p.material),h('td',null,boqLabel(boqOf(p.boqId))),h('td',null,p.supplier),h('td',{class:'n'},f2(num(p.qtyOrdered))),h('td',null,h('input',{inputmode:'decimal',value:p.qtyDelivered??0,disabled:!can('procurement'),style:'width:90px','aria-label':'المورَّد',onchange:e=>upd('procurement',p.id,{qtyDelivered:num(e.target.value),status:num(e.target.value)>=num(p.qtyOrdered)?'delivered':'partial'})})),h('td',{class:'n'},f2(num(p.unitPrice))),h('td',{class:'n'},f0(num(p.qtyOrdered)*num(p.unitPrice))),h('td',null,h('span',{class:'chip '+(p.status==='delivered'?'c-grn':p.status==='partial'?'c-amb':'c-blu')},({ordered:'مطلوب',partial:'توريد جزئي',delivered:'تم التوريد'})[p.status]||p.status)),h('td',null,can('archive')&&h('button',{class:'no',onclick:()=>del('procurement',p.id)},'أرشفة'))))))):h('div',{class:'empty'},'لا توجد أوامر شراء.')));
  const rows=S.boq.map(b=>({b,st:stats(b)})).filter(x=>x.st.delivered||x.st.ordered);
  w.append(h('div',{class:'card mt'},h('h2',null,'مطابقة المشتريات بالتنفيذ'),rows.length?h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['البند','العقد','مطلوب','مورَّد','منفّذ','الهالك','سعر الشراء / سعر البند'].map(t=>h('th',null,t)))),h('tbody',null,rows.map(({b,st})=>{const w_=st.exec?st.delivered/st.exec-1:null;const pr=st.ordered?st.poCost/st.ordered:null;return h('tr',null,h('td',null,boqLabel(b)),h('td',{class:'n'},f2(st.qty)),h('td',{class:'n'},f2(st.ordered)),h('td',{class:'n'},f2(st.delivered)),h('td',{class:'n'},f2(st.exec)),h('td',null,w_==null?'—':h('span',{class:'chip '+(w_>tol()?'c-red':w_<-tol()?'c-amb':'c-grn')},pct(w_*100))),h('td',{class:'n'},pr==null?'—':f2(pr)+' / '+f2(st.rate)))})))):h('div',{class:'empty'},'لا توجد بيانات توريد بعد.')));
  return w;
}

/* ---------- documents & correspondence ---------- */
function nextRef(kind){const n=new Set(S.docs.filter(d=>d.kind===kind).map(d=>d.ref)).size+1;return (DPRE[kind]||'DOC')+'-'+String(n).padStart(3,'0')}
function blankDoc(){const k='letter_in';return{kind:k,ref:nextRef(k),autoRef:true,title:'',rev:0,discipline:'',from:'',to:'',date:today(),due:'',status:'review',boqId:'',link:'',needsVO:false,note:'',raw:''}}
function vDocs(){
  const w=h('div'),live=dLive(),td=today();S.dfx=S.dfx||{kind:'',view:'open',q:''};
  w.append(head('المستندات والمراسلات','سجل واحد للرسومات والاعتمادات والخطابات والاستفسارات: كل مستند برقم ومراجعة وحالة ومهلة رد، ومربوط بالبند.'));
  const open=live.filter(dOpen),late=open.filter(d=>d.due&&d.due<td),done=live.filter(d=>d.repliedAt&&d.date);
  const avg=done.length?done.reduce((a,d)=>a+Math.max(0,dayDiff(d.date,d.repliedAt)),0)/done.length:null;
  w.append(h('div',{class:'grid g4'},kpi('مفتوحة',String(open.length)),kpi('متأخرة الرد',String(late.length),late.length?'تجاوزت المهلة':'لا يوجد',late.length?'c-red':''),kpi('متوسط مدة الرد (يوم)',avg==null?'—':f2(avg)),kpi('رسومات ومواد معتمدة',String(live.filter(d=>d.status==='A'||d.status==='B').length))));
  const txt=h('textarea',{placeholder:'الصق نص الخطاب أو الإيميل أو بيانات الرسم، مثلاً:\nRef: CONS/LTR/045 — Instruction to change lobby tiles to 60x120, reply within 7 days'});
  const img=h('input',{type:'file',accept:'image/*','aria-label':'صورة الخطاب أو الرسم'});
  w.append(h('div',{class:'card mt'},h('h2',null,'تسجيل سريع بالذكاء الاصطناعي'),h('p',{class:'sub'},'الصق نص خطاب أو إيميل، أو ارفع صورة الخطاب أو ختم الاستشاري على الرسم، والنظام يطلّع الرقم والتاريخ والمرسل والمهلة والحالة. والملفات اللي بتتبعت في جروب تليجرام بتتحفظ في أرشيف المشروع تلقائياً.'),txt,h('div',{class:'row mt'},h('div',{style:'max-width:320px'},img),h('button',{class:'pri',onclick:()=>analyzeDoc(txt.value,img.files[0],'')},'استخراج البيانات'),h('span',{class:'sub',id:'docStatus'},S.docMsg||(sample?'':'الذكاء الاصطناعي غير متاح في هذا العرض.')))));
  if(can('docs'))w.append(docForm());
  const F=S.dfx;const q=(F.q||'').toLowerCase();
  const list=live.filter(d=>(!F.kind||d.kind===F.kind)&&(F.view==='all'||(F.view==='open'?dOpen(d):dOpen(d)&&d.due&&d.due<td))&&(!q||[d.ref,d.title,d.from,d.to,d.note].join(' ').toLowerCase().includes(q)));
  w.append(h('div',{class:'card mt'},h('div',{class:'row'},h('h2',null,'السجل ('+list.length+')'),h('div',{class:'sp'}),
    h('select',{'aria-label':'النوع',style:'width:auto',onchange:e=>{F.kind=e.target.value;render()}},h('option',{value:''},'كل الأنواع'),Object.entries(DOCK).map(([k,l])=>h('option',{value:k,selected:F.kind===k},l))),
    h('select',{'aria-label':'العرض',style:'width:auto',onchange:e=>{F.view=e.target.value;render()}},[['open','المفتوحة'],['late','المتأخرة الرد'],['all','الكل']].map(([k,l])=>h('option',{value:k,selected:F.view===k},l))),
    h('input',{placeholder:'بحث بالرقم أو العنوان',value:F.q,style:'width:200px','aria-label':'بحث',onchange:e=>{F.q=e.target.value;render()}}),
    h('button',{onclick:()=>exportDocs(list)},'تنزيل السجل (CSV)')),
    list.length?h('div',{class:'scroll mt'},docTable(list)):h('div',{class:'empty'},'لا توجد مستندات مطابقة.')));
  return w;
}
function docTable(list){
  const td=today();
  return h('table',null,h('thead',null,h('tr',null,['الرقم','النوع','العنوان والبند','من ← إلى','التاريخ','مهلة الرد','الحالة','الملف','أمر تغيير',''].map(t=>h('th',null,t)))),
    h('tbody',null,list.map(d=>{const lateN=dOpen(d)&&d.due&&d.due<td?dayDiff(d.due,td):0;const url=safeUrl(d.link);
      return h('tr',null,
        h('td',{class:'n'},d.ref||'—',REVK.includes(d.kind)&&h('div',{class:'sub'},'Rev '+(d.rev??0))),
        h('td',null,h('span',{class:'chip c-gry'},DOCK[d.kind]||d.kind)),
        h('td',{style:'min-width:200px'},h('strong',null,d.title||''),d.discipline&&h('div',{class:'sub'},d.discipline),d.boqId&&h('div',{class:'sub'},'البند: '+boqLabel(boqOf(d.boqId))),d.note&&h('div',{class:'sub'},d.note)),
        h('td',null,(d.from||'—')+' ← '+(d.to||'—')),
        h('td',{class:'n'},d.date||''),
        h('td',{class:'n'},d.due||'—',lateN?h('div',null,h('span',{class:'chip c-red'},'متأخر '+lateN+' يوم')):null),
        h('td',{style:'min-width:150px'},h('select',{disabled:ro(),'aria-label':'الحالة',onchange:e=>{const v=e.target.value,op=['draft','submitted','review'].includes(v);upd('docs',d.id,{status:v,repliedAt:op?null:(d.repliedAt||today())})}},Object.entries(DST).map(([k,l])=>h('option',{value:k,selected:(d.status||'submitted')===k},l)))),
        h('td',null,docFiles(d,url)),
        h('td',null,d.needsVO?h('input',{value:d.voRef||'',placeholder:'رقم أمر التغيير',disabled:ro(),style:'width:120px','aria-label':'رقم أمر التغيير',onchange:e=>upd('docs',d.id,{voRef:e.target.value})}):'—'),
        h('td',{style:'white-space:nowrap'},!ro()&&[REVK.includes(d.kind)&&h('button',{onclick:()=>newRev(d)},'مراجعة جديدة'),' ',
          can('archive')&&h('button',{class:'no',onclick:()=>del('docs',d.id)},'أرشفة')]))})));
}
async function newRev(d){if(ro())return toast('صلاحيتك عرض فقط.');const {id,createdAt,by,...rest}=d;await add('docs',{...rest,rev:num(d.rev)+1,status:'submitted',date:today(),due:'',repliedAt:null,superseded:false,archived:false,link:''});await upd('docs',d.id,{superseded:true});toast('اتعملت المراجعة '+(num(d.rev)+1)+' والقديمة محفوظة')}
function docForm(){
  const x=S.docDraft||(S.docDraft=blankDoc());
  const inp=(k,a)=>h('input',{value:x[k]??'',oninput:e=>{x[k]=e.target.value;if(k==='ref')x.autoRef=false},...(a||{})});
  return h('div',{class:'card mt',style:x.fromAI?'border-color:var(--blue)':''},h('div',{class:'row'},h('h2',null,x.fromAI?'راجع البيانات المستخرجة واحفظ':'تسجيل مستند أو خطاب'),h('div',{class:'sp'}),x.fromAI&&h('button',{onclick:()=>{S.docDraft=null;S.docMsg='';render()}},'إلغاء')),
    h('form',{class:'form',onsubmit:async e=>{e.preventDefault();if(ro())return toast('صلاحيتك عرض فقط.');if(!x.title)return toast('اكتب عنوان أو موضوع المستند');
      const op=['draft','submitted','review'].includes(x.status);
      const ref=await add('docs',{kind:x.kind,ref:x.ref||nextRef(x.kind),title:x.title,rev:num(x.rev),discipline:x.discipline||'',from:x.from||'',to:x.to||'',date:x.date||today(),due:x.due||'',status:x.status||'submitted',boqId:x.boqId||null,link:safeUrl(x.link),needsVO:!!x.needsVO,voRef:'',note:x.note||'',raw:(x.raw||'').slice(0,2000),repliedAt:op?null:today(),superseded:false,archived:false});
      if(ref&&x._file)await uploadFiles([x._file],{category:docCat(x.kind),refCol:'docs',refId:ref.id});
      toast('اتسجل '+(x.ref||''));S.docDraft=null;S.docMsg='';render()}},
      h('label',null,'النوع',h('select',{onchange:e=>{x.kind=e.target.value;if(x.autoRef)x.ref=nextRef(x.kind);if(x.kind==='letter_out'||x.kind==='rfi'||REVK.includes(x.kind))x.status='submitted';render()}},Object.entries(DOCK).map(([k,l])=>h('option',{value:k,selected:x.kind===k},l)))),
      h('label',null,'الرقم المرجعي',inp('ref',{dir:'ltr'})),
      h('label',{style:'grid-column:span 2'},'العنوان / الموضوع',inp('title')),
      REVK.includes(x.kind)&&h('label',null,'رقم المراجعة',inp('rev',{inputmode:'decimal'})),
      h('label',null,'التخصص',inp('discipline',{placeholder:'معماري، إنشائي، كهرباء…'})),
      h('label',null,'من',inp('from')),h('label',null,'إلى',inp('to')),
      h('label',null,'التاريخ',h('input',{type:'date',value:x.date||'',onchange:e=>x.date=e.target.value})),
      h('label',null,'مهلة الرد',h('input',{type:'date',value:x.due||'',onchange:e=>x.due=e.target.value})),
      h('label',null,'الحالة',h('select',{onchange:e=>x.status=e.target.value},Object.entries(DST).map(([k,l])=>h('option',{value:k,selected:x.status===k},l)))),
      h('label',{style:'grid-column:span 2'},'البند المرتبط',boqSelect(x.boqId,e=>x.boqId=e.target.value)),
      h('label',{style:'grid-column:span 2'},'رابط خارجي (اختياري)',inp('link',{dir:'ltr',placeholder:'https://'})),
      h('label',{style:'flex-direction:row;align-items:center;gap:8px;grid-column:span 2'},h('input',{type:'checkbox',checked:!!x.needsVO,style:'width:20px;min-height:20px',onchange:e=>x.needsVO=e.target.checked}),'له أثر على التكلفة أو المدة (يحتاج أمر تغيير أو إشعار مطالبة)'),
      h('label',{style:'grid-column:1/-1'},'ملاحظات / المطلوب',inp('note')),
      h('label',{style:'grid-column:span 2'},'إرفاق الملف (PDF، رسم، صورة)',h('input',{type:'file',onchange:e=>x._file=e.target.files[0]})),
      h('div',null,h('button',{class:'pri',type:'submit'},'تسجيل'))),
    x.raw&&h('details',{class:'mt'},h('summary',{class:'sub'},'النص الأصلي'),h('div',{class:'raw'},x.raw)));
}
async function analyzeDoc(text,file,sender){
  const msg=t=>{S.docMsg=t;const st=$('#docStatus');if(st)st.textContent=t};
  if(!sample)return msg('الذكاء الاصطناعي غير متاح هنا.');
  if(!String(text||'').trim()&&!file)return msg('الصق النص أو ارفع صورة الأول.');
  msg('جارٍ استخراج البيانات…');
  const p=P()||{};
  const prompt=`أنت مسؤول التحكم في المستندات (Document Controller) لدى المقاول في مشروع "${p.name||''}" (المالك: ${p.client||'غير محدد'}، الاستشاري: ${p.consultant||'غير محدد'}). استخرج بيانات المستند التالي.
القواعد: لا تخترع معلومات غير موجودة. التواريخ YYYY-MM-DD (اليوم ${today()}). إذا طُلب الرد خلال عدد أيام احسب due من تاريخ المستند.
kind واحد من: ${Object.keys(DOCK).join(', ')} (letter_in = خطاب وارد إلينا من المالك أو الاستشاري أو غيرهم، letter_out = صادر منا).
status واحد من: ${Object.keys(DST).join(', ')} (أكواد الاستشاري: A معتمد، B معتمد بملاحظات، C يعاد التقديم، D مرفوض؛ خطاب وارد يحتاج رداً = review).
needsVO = true إذا كان المستند تعليمات أو تغيير قد يرتب تكلفة أو مدة إضافية.
boqId من القائمة إن أمكن وإلا null: ${JSON.stringify(S.boq.slice(0,250).map(b=>({id:b.id,code:b.code,desc:b.desc})))}
أرجع JSON فقط: {"kind":"","ref":"","title":"","rev":0,"discipline":"","from":"","to":"","date":"","due":"","status":"","boqId":null,"needsVO":false,"note":"المطلوب باختصار بالعربي"}
المستند بين العلامتين:
<<<${String(text||'').slice(0,8000)}>>>`;
  try{
    const opts={modelTier:'default'};if(file){const lim=await sample.limits?.().catch(()=>null);if(lim&&lim.images)opts.images=[file]}
    const o=(await sample.json(prompt,opts))||{};const iso=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v:'';
    const kind=DOCK[o.kind]?o.kind:'letter_in';
    S.docDraft={kind,ref:String(o.ref||'')||nextRef(kind),autoRef:!o.ref,title:String(o.title||''),rev:num(o.rev),discipline:String(o.discipline||''),from:String(o.from||sender||''),to:String(o.to||''),date:iso(o.date)||today(),due:iso(o.due),status:DST[o.status]?o.status:'review',boqId:boqOf(o.boqId)?o.boqId:'',link:'',needsVO:!!o.needsVO,note:String(o.note||''),raw:String(text||'').slice(0,2000),fromAI:true};
    S.docMsg='اتطلعت البيانات. راجعها في النموذج واحفظ.';render();
  }catch(e){msg(e&&e.code==='not_granted'?'الذكاء الاصطناعي غير مفعّل على الخادم بعد.':e&&e.code==='rate_limited'?'حاول بعد دقيقة.':'تعذّر الاستخراج ('+(e&&e.code||'خطأ')+')')}
}
function exportDocs(list){const L=[['الرقم','النوع','المراجعة','العنوان','التخصص','من','إلى','التاريخ','مهلة الرد','الحالة','تاريخ الرد','البند','أمر التغيير','الرابط','ملاحظات'].map(csvq).join(',')].concat(list.map(d=>[d.ref,DOCK[d.kind]||d.kind,d.rev??'',d.title,d.discipline,d.from,d.to,d.date,d.due,DST[d.status]||d.status,d.repliedAt||'',boqLabel(boqOf(d.boqId)),d.voRef||'',d.link,d.note].map(csvq).join(',')));dl(`Document_Register_${today()}.csv`,'\ufeff'+L.join('\n'),'text/csv')}


/* ---------- standalone additions: files, users, audit, account, telegram ---------- */
const FCATS=['عقود','رسومات','خطابات','اعتمادات مواد','استفسارات فنية','مستخلصات','فواتير وأوامر شراء','محاضر اجتماعات','جودة واستلامات','صور الموقع','جداول زمنية','من تليجرام','أخرى'];
const docCat=k=>({letter_in:'خطابات',letter_out:'خطابات',drawing:'رسومات',shop:'رسومات',submittal:'اعتمادات مواد',rfi:'استفسارات فنية',ncr:'جودة واستلامات',wir:'جودة واستلامات',mir:'جودة واستلامات'})[k]||'أخرى';
const fmtDT=x=>{if(!x)return '—';const d=new Date(x);return isNaN(d)?String(x):d.toLocaleDateString('en-CA')+' '+d.toTimeString().slice(0,5)};
const fmtSize=n=>n>1048576?f2(n/1048576)+' MB':Math.max(1,Math.round(n/1024))+' KB';
async function uploadFiles(files,o){
  if(!files||!files.length)return;if(!S.pid)return toast('اختر مشروعاً أولاً.');
  const fd=new FormData();fd.append('projectId',S.pid);fd.append('category',o.category||'أخرى');if(o.note)fd.append('note',o.note);if(o.refCol){fd.append('refCol',o.refCol);fd.append('refId',o.refId)}
  for(const f of files)fd.append('file',f);
  try{const r=await API.req('POST','/api/files',fd);toast('اترفع '+r.ids.length+' ملف');API.refresh()}catch(e){toast(e.message)}
}
function docFiles(d,url){
  const list=S.files.filter(f=>f.refCol==='docs'&&f.refId===d.id);
  return h('div',null,url&&h('div',null,h('a',{href:url,target:'_blank',rel:'noopener noreferrer'},'رابط خارجي')),
    list.map(f=>h('div',null,h('a',{href:f.url},'📎 '+f.name))),
    can('files')&&h('label',{class:'mini'},'+ إرفاق',h('input',{type:'file',hidden:true,onchange:e=>uploadFiles([...e.target.files],{category:docCat(d.kind),refCol:'docs',refId:d.id})})));
}
function tgBox(){
  if(S.tgFor!==S.pid){S.tgFor=S.pid;S.tg=null;S.tgCode=null;API.req('GET','/api/tg/info?projectId='+encodeURIComponent(S.pid)).then(r=>{S.tg=r;render()}).catch(()=>{})}
  const t=S.tg;
  if(!t)return h('p',{class:'sub'},'جارٍ التحميل…');
  if(!t.enabled)return h('p',{class:'sub'},'بوت تليجرام غير مفعّل على الخادم بعد. يتفعّل من إعدادات التشغيل (TELEGRAM_BOT_TOKEN).');
  return h('div',null,
    h('p',{class:'sub'},'مهندسو الموقع يكتبون في جروب المشروع كالمعتاد، والبوت يحوّل الرسائل والصور إلى إدخالات تنتظر الاعتماد هنا، ويحفظ الملفات في الأرشيف.'),
    h('ol',{class:'sub'},h('li',null,'أضف البوت ',h('strong',{dir:'ltr'},'@'+t.bot),' إلى جروب المشروع واجعله مشرفاً (Admin).'),h('li',null,'أنشئ كود ربط من هنا وأرسله في الجروب.'),h('li',null,'من بعدها أي رسالة فيها أرقام أو صورة تتسجل تلقائياً.')),
    can('manageProjects')&&h('div',{class:'row'},h('button',{onclick:async()=>{try{const r=await API.req('POST','/api/tg/code',{projectId:S.pid});S.tgCode=r.code;render()}catch(e){toast(e.message)}}},'إنشاء كود الربط'),S.tgCode&&h('span',{class:'code'},'/link '+S.tgCode),S.tgCode&&h('span',{class:'sub'},'صالح 24 ساعة ولمرة واحدة')),
    h('div',{class:'mt'},t.links.length?t.links.map(l=>h('div',null,h('span',{class:'chip c-grn'},'مربوط'),' ',l.title,h('span',{class:'sub'},' · '+String(l.at).slice(0,10)))):h('span',{class:'sub'},'لا يوجد جروب مربوط بهذا المشروع بعد.')));
}
function vFiles(){
  const w=h('div');S.ffx=S.ffx||{cat:'',q:''};
  w.append(head('الملفات والأرشيف','كل أوراق المشروع في مكان واحد: عقود، رسومات، خطابات، اعتمادات، مستخلصات، صور. كل ملف محفوظ باسم من رفعه وتاريخه.'));
  const total=S.files.reduce((a,f)=>a+(f.size||0),0);
  w.append(h('div',{class:'grid g4'},kpi('عدد الملفات',String(S.files.length)),kpi('الحجم',fmtSize(total||0)),kpi('مرفقات المستندات',String(S.files.filter(f=>f.refCol==='docs').length)),kpi('من تليجرام',String(S.files.filter(f=>f.category==='من تليجرام'||f.category==='صور الموقع').length))));
  if(can('files')){const inp=h('input',{type:'file',multiple:true,'aria-label':'الملفات'}),cat=h('select',{'aria-label':'التصنيف'},FCATS.map(c=>h('option',{value:c},c))),note=h('input',{placeholder:'ملاحظة (اختياري)','aria-label':'ملاحظة'});
    w.append(h('div',{class:'card mt'},h('h2',null,'رفع ملفات'),h('div',{class:'form'},h('label',{style:'grid-column:span 2'},'الملفات (حتى 10 مرة واحدة)',inp),h('label',null,'التصنيف',cat),h('label',{style:'grid-column:span 2'},'ملاحظة',note),h('div',null,h('button',{class:'pri',onclick:async()=>{await uploadFiles([...inp.files],{category:cat.value,note:note.value});inp.value='';note.value=''}},'رفع'))),h('p',{class:'sub'},'المسموح: PDF، DWG، DXF، صور، Excel، Word، XER، ZIP وغيرها. الملفات التنفيذية مرفوضة لحماية النظام.')))}
  const F=S.ffx,q=F.q.toLowerCase();const list=S.files.filter(f=>(!F.cat||f.category===F.cat)&&(!q||(f.name+' '+(f.note||'')).toLowerCase().includes(q)));
  const refLabel=f=>f.refCol==='docs'?((S.docs.find(d=>d.id===f.refId)||{}).ref||'مستند'):f.refCol==='entries'?'إدخال من الموقع':'—';
  w.append(h('div',{class:'card mt'},h('div',{class:'row'},h('h2',null,'الأرشيف ('+list.length+')'),h('div',{class:'sp'}),h('select',{style:'width:auto','aria-label':'التصنيف',onchange:e=>{F.cat=e.target.value;render()}},h('option',{value:''},'كل التصنيفات'),FCATS.map(c=>h('option',{value:c,selected:F.cat===c},c))),h('input',{style:'width:200px',placeholder:'بحث باسم الملف',value:F.q,'aria-label':'بحث',onchange:e=>{F.q=e.target.value;render()}})),
    list.length?h('div',{class:'scroll mt'},h('table',null,h('thead',null,h('tr',null,['الملف','التصنيف','مرتبط بـ','الحجم','رفعه','التاريخ',''].map(t=>h('th',null,t)))),h('tbody',null,list.map(f=>h('tr',null,h('td',null,h('a',{href:f.url},f.name),f.note&&h('div',{class:'sub'},f.note)),h('td',null,h('span',{class:'chip c-gry'},f.category||'')),h('td',null,refLabel(f)),h('td',{class:'n'},fmtSize(f.size||0)),h('td',null,f.byName||''),h('td',{class:'n'},String(f.createdAt||'').slice(0,10)),h('td',null,can('archiveFiles')&&h('button',{class:'no',onclick:()=>del('files',f.id)},'أرشفة'))))))):h('div',{class:'empty'},'لا توجد ملفات.')));
  return w;
}
function vUsers(){
  const w=h('div');
  if(!S.usersLoaded){S.usersLoaded=true;Promise.all([API.req('GET','/api/users'),API.req('GET','/api/roles')]).then(([u,r])=>{S.users=u;S.roles=r;render()}).catch(e=>toast(e.message))}
  w.append(head('المستخدمون والصلاحيات','كل قسم له حساب. الدور يحدد ماذا يرى وماذا يعدّل، ويمكن قصر المستخدم على مشاريع معينة.'));
  if(!S.users)return w.append(h('div',{class:'empty'},'جارٍ التحميل…')),w;
  const reload=()=>{S.usersLoaded=false;render()};
  if(S.lastTemp)w.append(h('div',{class:'card',style:'border-color:var(--red)'},h('h2',null,'كلمة مرور مؤقتة — تظهر مرة واحدة'),h('p',null,'سلّم هذه البيانات للموظف بنفسك، وسيُطلب منه تغييرها عند أول دخول:'),h('div',{class:'row'},h('span',{class:'code'},S.lastTemp.email),h('span',{class:'code'},S.lastTemp.temp)),h('div',{class:'row mt'},h('button',{onclick:()=>{S.lastTemp=null;render()}},'تم، إخفاء'))));
  const nu={name:'',email:'',role:'site',projects:[]};
  w.append(h('div',{class:'card mt'},h('h2',null,'إضافة مستخدم'),h('form',{class:'form',onsubmit:async e=>{e.preventDefault();try{const r=await API.req('POST','/api/users',nu);S.lastTemp={email:nu.email,temp:r.tempPassword};reload()}catch(x){toast(x.message)}}},
    h('label',null,'الاسم',h('input',{required:true,oninput:e=>nu.name=e.target.value})),h('label',null,'البريد الإلكتروني (اسم الدخول)',h('input',{type:'email',dir:'ltr',required:true,oninput:e=>nu.email=e.target.value})),
    h('label',null,'الدور / القسم',h('select',{onchange:e=>nu.role=e.target.value},S.roles.map(r=>h('option',{value:r.key,selected:r.key==='site'},r.label)))),
    h('fieldset',{style:'grid-column:1/-1'},h('legend',{class:'sub'},'المشاريع المسموحة (بدون اختيار = كل المشاريع)'),S.projects.map(p=>h('label',{class:'chk'},h('input',{type:'checkbox',onchange:e=>{if(e.target.checked)nu.projects.push(p.id);else nu.projects=nu.projects.filter(x=>x!==p.id)}}),p.name))),
    h('div',null,h('button',{class:'pri',type:'submit'},'إضافة')))));
  const pname=ids=>!ids?'كل المشاريع':ids.map(id=>(S.projects.find(p=>p.id===id)||{}).name||'—').join('، ');
  const act=async(u,body,msg)=>{try{const r=await API.req('PATCH','/api/users/'+u.id,body);if(r.tempPassword)S.lastTemp={email:u.email,temp:r.tempPassword};toast(msg);reload()}catch(x){toast(x.message)}};
  w.append(h('div',{class:'card mt'},h('h2',null,'المستخدمون ('+S.users.length+')'),h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['الاسم','الدور','المشاريع','الحالة','آخر دخول',''].map(t=>h('th',null,t)))),h('tbody',null,S.users.map(u=>h('tr',null,
    h('td',null,h('strong',null,u.name||''),h('div',{class:'sub',dir:'ltr'},u.email)),
    h('td',null,h('select',{disabled:u.id===S.uid,onchange:e=>act(u,{role:e.target.value},'اتغير الدور')},S.roles.map(r=>h('option',{value:r.key,selected:r.key===u.role},r.label)))),
    h('td',null,pname(u.projects)),
    h('td',null,h('span',{class:'chip '+(u.active?'c-grn':'c-red')},u.active?'نشط':'موقوف'),' ',u.totp&&h('span',{class:'chip c-blu'},'تحقق بخطوتين'),' ',u.mustChange&&h('span',{class:'chip c-amb'},'لم يغيّر المؤقتة')),
    h('td',{class:'n'},fmtDT(u.lastLogin)),
    h('td',{style:'white-space:nowrap'},u.id!==S.uid&&[h('button',{onclick:()=>{if(confirm('إصدار كلمة مرور مؤقتة جديدة لـ '+u.email+'؟ سيخرج من كل الأجهزة.'))act(u,{resetPassword:true},'اتعملت كلمة مرور مؤقتة')}},'كلمة مرور جديدة'),' ',
      h('button',{class:u.active?'no':'',onclick:()=>{if(confirm((u.active?'إيقاف':'تفعيل')+' حساب '+u.email+'؟'))act(u,{active:!u.active},u.active?'اتوقف الحساب':'اتفعل الحساب')}},u.active?'إيقاف':'تفعيل'),' ',
      u.totp&&h('button',{onclick:()=>{if(confirm('إلغاء التحقق بخطوتين لهذا المستخدم (لو فقد جواله)؟'))act(u,{reset2fa:true},'اتلغى التحقق بخطوتين')}},'إلغاء 2FA')]))))))));
  const P=[['approve','اعتماد الإدخالات'],['boq','BOQ'],['procurement','المشتريات'],['docs','المستندات'],['planDates','تواريخ الجدول'],['archive','الأرشفة'],['lockPeriod','قفل الفترات'],['audit','سجل التعديلات'],['manageUsers','المستخدمون']];
  w.append(h('details',{class:'card mt'},h('summary',null,h('strong',null,'جدول الصلاحيات لكل دور')),h('div',{class:'scroll mt'},h('table',null,h('thead',null,h('tr',null,h('th',null,'الدور'),P.map(p=>h('th',null,p[1])))),h('tbody',null,S.roles.map(r=>h('tr',null,h('td',null,r.label),P.map(p=>h('td',null,r.perms[p[0]]?'✓':'—'))))))),h('p',{class:'sub'},'قاعدة ثابتة: لا أحد يعتمد إدخالاً سجّله بنفسه، والإدخال بعد اعتماده لا يُعدَّل إلا من الإدارة، وكل تعديل يُسجَّل.')));
  return w;
}
const ACT={create:'إضافة',update:'تعديل',archive:'أرشفة',login:'دخول',login_failed:'محاولة دخول فاشلة',logout:'خروج',file_upload:'رفع ملف',file_archive:'أرشفة ملف',user_created:'إضافة مستخدم',user_updated:'تعديل مستخدم',password_changed:'تغيير كلمة المرور','2fa_enabled':'تفعيل التحقق بخطوتين','2fa_disabled':'إلغاء التحقق بخطوتين',export:'تنزيل نسخة البيانات',telegram_linked:'ربط جروب تليجرام',cancel_by_sender:'إلغاء من تليجرام',company_created:'إنشاء حساب الشركة',company_updated:'تعديل الباقة',admin_reset_by_platform:'إعادة تعيين من المنصة'};
const COLL={projects:'مشروع',boq:'بند',entries:'إدخال',procurement:'أمر شراء',docs:'مستند',subs:'مقاول باطن',users:'مستخدم',files:'ملف'};
function vAudit(){
  const w=h('div');
  if(!S.auditLoaded){S.auditLoaded=true;API.req('GET','/api/audit?limit=300').then(r=>{S.audit=r;render()}).catch(e=>toast(e.message))}
  w.append(head('سجل التعديلات','كل إضافة وتعديل واعتماد وأرشفة ودخول، باسم من قام به ووقته. لا يمكن تعديل هذا السجل.',h('button',{onclick:()=>{S.auditLoaded=false;render()}},'تحديث')));
  if(!S.audit)return w.append(h('div',{class:'empty'},'جارٍ التحميل…')),w;
  const sum=a=>{let af={},bf={};try{af=JSON.parse(a.after||'{}')||{};bf=JSON.parse(a.before||'{}')||{}}catch(e){}
    if(a.action==='update')return Object.keys(af).filter(k=>!['approvedBy','approvedAt','approvedByName'].includes(k)).map(k=>k+': '+(bf[k]??'—')+' → '+(af[k]??'—')).join(' · ');
    const d=a.action==='archive'?bf:af;return [d.ref,d.code,d.desc,d.name,d.title,d.material,d.note,d.email].filter(Boolean).slice(0,2).join(' · ')};
  w.append(h('div',{class:'card'},h('div',{class:'scroll'},h('table',null,h('thead',null,h('tr',null,['الوقت','المستخدم','الإجراء','النوع','التفاصيل'].map(t=>h('th',null,t)))),h('tbody',null,S.audit.map(a=>h('tr',null,h('td',{class:'n'},fmtDT(a.at)),h('td',null,a.user_name||''),h('td',null,h('span',{class:'chip '+(a.action==='login_failed'||a.action==='archive'?'c-red':a.action==='update'?'c-amb':'c-gry')},ACT[a.action]||a.action)),h('td',null,COLL[a.col]||''),h('td',{class:'sub'},sum(a)))))))));
  return w;
}
function vAccount(){
  const me=API.me,w=h('div');
  w.append(head('حسابي',(me.name||'')+' · '+me.email+' · '+me.roleLabel));
  if(me.mustChange)w.append(h('div',{class:'note'},'لازم تغيّر كلمة المرور المؤقتة قبل ما تبدأ.'));
  const cur=h('input',{type:'password',autocomplete:'current-password',required:true}),nw=h('input',{type:'password',autocomplete:'new-password',required:true}),nw2=h('input',{type:'password',autocomplete:'new-password',required:true}),msg=h('div',{class:'sub',role:'alert'});
  w.append(h('div',{class:'card mt'},h('h2',null,'تغيير كلمة المرور'),h('form',{class:'form',onsubmit:async e=>{e.preventDefault();msg.textContent='';if(nw.value!==nw2.value)return msg.textContent='كلمتا المرور غير متطابقتين.';try{await API.req('POST','/api/me/password',{current:cur.value,next:nw.value});if(me.mustChange)return location.href='/';toast('اتغيرت كلمة المرور، وخرجت من الأجهزة الأخرى.');cur.value=nw.value=nw2.value=''}catch(x){msg.textContent=x.message}}},
    h('label',null,'كلمة المرور الحالية',cur),h('label',null,'الجديدة (10 حروف على الأقل، حروف وأرقام)',nw),h('label',null,'تأكيد الجديدة',nw2),h('div',null,h('button',{class:'pri',type:'submit'},'حفظ'))),msg));
  if(me.mustChange)return w;
  const code=h('input',{inputmode:'numeric',autocomplete:'one-time-code',maxlength:6,dir:'ltr',placeholder:'123456'}),pw=h('input',{type:'password',autocomplete:'current-password'});
  w.append(h('div',{class:'card mt'},h('h2',null,'التحقق بخطوتين (موصى به للإدارة والمكتب الفني)'),
    me.totp?h('div',null,h('p',null,h('span',{class:'chip c-grn'},'مفعّل'),' عند الدخول يُطلب رمز من تطبيق المصادقة على جوالك.'),h('div',{class:'form'},h('label',null,'كلمة المرور لإلغائه',pw),h('div',null,h('button',{class:'no',onclick:async()=>{try{await API.req('POST','/api/me/totp/disable',{password:pw.value});API.me.totp=false;toast('اتلغى التحقق بخطوتين');render()}catch(x){toast(x.message)}}},'إلغاء التفعيل')))):
    S.totp?h('div',null,h('ol',null,h('li',null,'افتح تطبيق Google Authenticator أو Microsoft Authenticator.'),h('li',null,'اختر إضافة حساب ← إدخال مفتاح يدوياً، واكتب المفتاح:'),h('li',null,'اكتب الرمز المكوّن من 6 أرقام اللي ظهر في التطبيق.')),h('div',{class:'code'},S.totp.secret.replace(/(.{4})/g,'$1 ').trim()),h('div',{class:'form mt'},h('label',null,'الرمز',code),h('div',null,h('button',{class:'pri',onclick:async()=>{try{await API.req('POST','/api/me/totp/enable',{code:code.value});API.me.totp=true;S.totp=null;toast('اتفعّل التحقق بخطوتين');render()}catch(x){toast(x.message)}}},'تفعيل')))):
    h('div',null,h('p',{class:'sub'},'حتى لو حد عرف كلمة المرور، مش هيقدر يدخل من غير جوالك.'),h('button',{class:'pri',onclick:async()=>{try{S.totp=await API.req('POST','/api/me/totp/setup');render()}catch(x){toast(x.message)}}},'ابدأ التفعيل'))));
  w.append(h('div',{class:'card mt'},h('h2',null,'الأجهزة'),h('p',{class:'sub'},'لو نسيت حسابك مفتوح على جهاز تاني، اخرج من كل الأجهزة مرة واحدة.'),h('button',{class:'no',onclick:async()=>{if(!confirm('الخروج من كل الأجهزة بما فيها هذا الجهاز؟'))return;await API.req('POST','/api/me/logout-all');location.href='/login.html'}},'الخروج من كل الأجهزة')));
  return w;
}
async function start(){
  try{API.me=await API.req('GET','/api/me')}catch(e){return}
  const me=API.me;S.uid=me.id;
  $('#company').textContent=me.company?me.company.name:'';
  $('#who').textContent=(me.name||me.email)+' · '+me.roleLabel;
  if(!can('manageProjects'))$('#newProj').hidden=true;
  for(const a of document.querySelectorAll('#tabs a[data-perm]'))if(!can(a.dataset.perm))a.hidden=true;
  $('#logout').addEventListener('click',async()=>{try{await API.req('POST','/api/logout')}catch(e){}location.href='/login.html'});
  if(me.mustChange){$('#tabs').hidden=true;$('#proj').hidden=true;$('#newProj').hidden=true;$('#view').replaceChildren(vAccount());return}
  boot();
}

/* ---------- alerts ---------- */
function vAlerts(A){
  const w=h('div');
  w.append(head('الأخطاء والتنبيهات','النظام يراجع الأقسام على بعض: التخطيط مع التنفيذ، والتنفيذ مع المشتريات، والكل مع العقد.'));
  const by={};for(const a of A)(by[a.dept]=by[a.dept]||[]).push(a);
  w.append(h('div',{class:'grid g4'},kpi('عالي الخطورة',String(A.filter(a=>a.sev==='high').length),null,'c-red'),kpi('متوسط',String(A.filter(a=>a.sev==='med').length)),kpi('معلومات',String(A.filter(a=>a.sev==='low').length))));
  if(!A.length)w.append(h('div',{class:'card mt empty'},'لا توجد أخطاء. كل الأقسام متطابقة ضمن الحد المسموح.'));
  for(const d in by)w.append(h('div',{class:'card mt'},h('h2',null,d+' ('+by[d].length+')'),h('div',{class:'grid'},by[d].map(alertRow))));
  w.append(h('details',{class:'card mt'},h('summary',null,h('strong',null,'إيه اللي النظام بيراجعه؟')),h('ul',{class:'sub'},['المنفّذ أكبر من كمية العقد ← يحتاج أمر تغيير.','الفرق بين المخطط والفعلي في أي إدخال أكبر من الحد المسموح.','المورَّد أكبر من المنفّذ (هالك) أو أقل منه (توريد غير مسجّل).','سعر الشراء أعلى من سعر البند في العقد.','بند متأخر عن الخطة أو عدّى تاريخ نهايته.','إدخالات متأخرة في الاعتماد، أو كميات بلا بند، أو بنود بلا مقاول أو تواريخ.','توريد أكثر من أمر الشراء.','ساعات التوقف المسجّلة لكل مقاول (للمطالبات).','خطابات واستفسارات واعتمادات عدّت مهلة الرد.','توريد مواد قبل اعتماد العينة، أو تنفيذ قبل اعتماد الرسم التنفيذي.','تعليمات لها أثر تكلفة أو مدة من غير أمر تغيير.'].map(t=>h('li',null,t)))));
  return w;
}

/* ---------- setup ---------- */
function vSetup(){
  const w=h('div');const p=P();
  w.append(head('الإعدادات','المشروع، والمقاولين الباطن، والحد المسموح للفروقات.'));
  const np={name:'',client:'',consultant:'',start:'',finish:'',tolerance:3};
  if(can('manageProjects'))w.append(h('div',{class:'card',style:S.newProject?'border-color:var(--red)':''},h('h2',null,'مشروع جديد'),h('form',{class:'form',onsubmit:async e=>{e.preventDefault();if(ro())return toast('صلاحيتك عرض فقط.');if(!np.name)return toast('اكتب اسم المشروع');try{const ref=await db.collection('projects').add({...np,tolerance:num(np.tolerance)||3,createdAt:new Date().toISOString(),by:S.uid||null});S.pid=ref.id;try{localStorage.setItem('sl_pid',S.pid)}catch(x){}S.newProject=false;watchProject();toast('اتعمل المشروع');location.hash='#tech'}catch(x){toast('ما اتحفظش المشروع')}}},
    h('label',{style:'grid-column:span 2'},'اسم المشروع',h('input',{oninput:e=>np.name=e.target.value})),h('label',null,'المالك',h('input',{oninput:e=>np.client=e.target.value})),h('label',null,'الاستشاري',h('input',{oninput:e=>np.consultant=e.target.value})),h('label',null,'البداية',h('input',{type:'date',onchange:e=>np.start=e.target.value})),h('label',null,'النهاية',h('input',{type:'date',onchange:e=>np.finish=e.target.value})),h('label',null,'الحد المسموح %',h('input',{inputmode:'decimal',value:3,oninput:e=>np.tolerance=e.target.value})),h('div',null,h('button',{class:'pri',type:'submit'},'إنشاء')))));
  if(p)w.append(h('div',{class:'card mt'},h('h2',null,'بيانات المشروع الحالي'),h('div',{class:'form'},
    ...[['name','اسم المشروع'],['client','المالك'],['consultant','الاستشاري']].map(([k,l])=>h('label',null,l,h('input',{value:p[k]||'',disabled:!can('manageProjects'),onchange:e=>upd('projects',p.id,{[k]:e.target.value})}))),
    h('label',null,'الحد المسموح للفروقات %',h('input',{inputmode:'decimal',value:p.tolerance??3,disabled:!can('manageProjects'),onchange:e=>upd('projects',p.id,{tolerance:num(e.target.value)})})))));
  if(p&&can('lockPeriod'))w.append(h('div',{class:'card mt'},h('h2',null,'قفل الفترات بعد إصدار المستخلص'),h('p',{class:'sub'},'أي إدخال بتاريخ في الشهر المقفول أو قبله لا يمكن إضافته أو تعديله، حتى لا يتغير مستخلص صدر.'),h('div',{class:'row'},h('label',null,'مقفول حتى شهر',h('input',{type:'month',value:p.lockedThrough||'',style:'width:auto',onchange:e=>upd('projects',p.id,{lockedThrough:e.target.value||null})})),p.lockedThrough?h('span',{class:'chip c-amb'},'مقفول حتى '+p.lockedThrough):h('span',{class:'chip c-gry'},'لا يوجد قفل'))));
  if(can('export'))w.append(h('div',{class:'card mt'},h('h2',null,'نسخة من بيانات الشركة'),h('p',{class:'sub'},'تنزيل كل سجلات الشركة (كل المشاريع) في ملف واحد للاحتفاظ به.'),h('a',{href:'/api/export',class:'btnlink'},'تنزيل النسخة')));
  const ns={name:'',trade:'',retention:10};
  w.append(h('div',{class:'card mt'},h('h2',null,'المقاولون الباطن'),can('subs')&&h('form',{class:'form',onsubmit:async e=>{e.preventDefault();if(ro())return toast('صلاحيتك عرض فقط.');if(!ns.name)return toast('اكتب الاسم');await add('subs',{...ns,retention:num(ns.retention),projectId:null});toast('اتضاف المقاول');e.target.reset();ns.name='';ns.trade=''}},h('label',null,'الاسم',h('input',{oninput:e=>ns.name=e.target.value})),h('label',null,'التخصص',h('input',{oninput:e=>ns.trade=e.target.value,placeholder:'خرسانة، حدادة، تشطيبات'})),h('label',null,'المحتجزات %',h('input',{inputmode:'decimal',value:10,oninput:e=>ns.retention=e.target.value})),h('div',null,h('button',{class:'pri',type:'submit'},'إضافة'))),
    S.subs.length?h('div',{class:'scroll mt'},h('table',null,h('thead',null,h('tr',null,['الاسم','التخصص','المحتجزات %',''].map(t=>h('th',null,t)))),h('tbody',null,S.subs.map(s=>h('tr',null,h('td',null,s.name),h('td',null,s.trade),h('td',null,h('input',{inputmode:'decimal',value:s.retention??10,disabled:ro(),style:'width:80px',onchange:e=>upd('subs',s.id,{retention:num(e.target.value)})})),h('td',null,can('archive')&&h('button',{class:'no',onclick:()=>del('subs',s.id)},'أرشفة'))))))):h('p',{class:'sub mt'},'لا يوجد مقاولون بعد.')));
  w.append(h('div',{class:'card mt'},h('h2',null,'الصلاحيات والفريق'),h('p',{class:'sub'},'كل قسم له حساب ودور يحدد صلاحياته، وكل إدخال بيتسجل باسم صاحبه ومصدره.'),can('manageUsers')&&h('a',{href:'#users',class:'btnlink'},'إدارة المستخدمين')));
  return w;
}

start();
})();
