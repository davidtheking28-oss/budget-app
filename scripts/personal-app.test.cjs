const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function storage(values={}) {
  const data={...values};
  return new Proxy({}, {
    ownKeys:()=>Object.keys(data),
    getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true}),
    get:(_,key)=>({getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=String(v);},removeItem:k=>{delete data[k];}})[key],
  });
}
function functions(names,extra={}) {
  const ctx=vm.createContext({localStorage:storage(),Date,JSON,Map,Set,_keepSides:()=>false,_shareAvatar:()=>false,_keepSide:()=>false,_pushOtherSide:()=>{},_hasUnsyncedBudget:()=>false,_businessFlag:(c,v)=>v,updateModeSwitcher:()=>{},_fxApply:()=>false,_emptyMeta:()=>({del:{tx:{}},bu:{}}),_syncMeta:null,_modeSwitching:false,_cloudSaveInFlight:false,...extra});
  for(const name of names){
    const match=html.match(new RegExp('(?:async )?function '+name+'\\([^]*?\\n\\}'));
    assert.ok(match,'missing '+name);
    vm.runInContext(match[0],ctx);
  }
  return ctx;
}
test('switching accounts preserves both copies and isolates automatic backups',()=>{
  const localStorage=storage({budget_local_owner:'alice',budget_tx:'[1]',budget_autobackup:'alice-backup',budget_theme:'dark','sb-auth-token':'token'});
  const ctx=functions(['_accountKeys','_switchLocalAccount'],{localStorage});
  assert.equal(ctx._switchLocalAccount('bob'),true);
  assert.equal(localStorage.getItem('budget_tx'),null);
  assert.equal(localStorage.getItem('budget_autobackup'),null);
  assert.equal(localStorage.getItem('budget_theme'),'dark');
  assert.equal(localStorage.getItem('sb-auth-token'),'token');
  localStorage.setItem('budget_tx','[2]');
  ctx._switchLocalAccount('alice');
  assert.equal(localStorage.getItem('budget_tx'),'[1]');
  assert.equal(localStorage.getItem('budget_autobackup'),'alice-backup');
  ctx._switchLocalAccount('bob');
  assert.equal(localStorage.getItem('budget_tx'),'[2]');
});
test('unknown legacy data is archived as guest rather than uploaded into a new account',()=>{
  const localStorage=storage({budget_tx:'[1]'});
  const ctx=functions(['_accountKeys','_switchLocalAccount'],{localStorage});
  ctx._switchLocalAccount('bob');
  assert.equal(localStorage.getItem('budget_tx'),null);
  ctx._switchLocalAccount('guest');
  assert.equal(localStorage.getItem('budget_tx'),'[1]');
});
test('corrupt local data recovers from a valid backup and retains the damaged value',()=>{
  const localStorage=storage({budget_tx:'{broken',budget_autobackup:JSON.stringify({data:{budget_tx:'[{"id":1}]'}})});
  const ctx=functions(['_readStored'],{localStorage});
  assert.equal(JSON.stringify(ctx._readStored('budget_tx',[])),'[{"id":1}]');
  assert.equal(localStorage.getItem('budget_corrupt:budget_tx'),'{broken');
});
test('valid JSON with the wrong collection shape does not crash startup',()=>{
  const ctx=functions(['_readStored'],{localStorage:storage({budget_tx:'null',budget_limits:'[]'})});
  assert.equal(JSON.stringify(ctx._readStored('budget_tx',[])),'[]');
  assert.equal(JSON.stringify(ctx._readStored('budget_limits',{})),'{}');
});
test('offline CDN libraries are served from cache but Supabase requests are untouched',async()=>{
  const listeners={};let result;
  vm.runInNewContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),{
    self:{location:{origin:'https://example.test'},addEventListener:(event,fn)=>{listeners[event]=fn;}},URL,
    caches:{match:async()=>({cached:true})},fetch:()=>{throw Error('offline');},Response,
  });
  listeners.fetch({request:{method:'GET',url:'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js',headers:{get:()=>''}},respondWith:p=>{result=p;}});
  assert.ok(result,'CDN cache must be intercepted');
  assert.equal((await result).cached,true);
  result=null;
  listeners.fetch({request:{method:'GET',url:'https://project.supabase.co/rest/v1/budget_data'},respondWith:p=>{result=p;}});
  assert.equal(result,null);
});
test('a changed cloud version is treated as a conflict instead of a successful save',async()=>{
  const filters=[];
  const query={eq:(...args)=>{filters.push(args);return query;},select:()=>query,maybeSingle:async()=>({data:null,error:null})};
  const db={from:()=>({update:()=>query})};
  const ctx=functions(['_writeBudgetVersion'],{_sb:db});
  const result=await ctx._writeBudgetVersion({user_id:'alice',updated_at:'new'}, {updated_at:'old'});
  assert.equal(result.conflict,true);
  assert.deepEqual(filters,[['user_id','alice'],['updated_at','old']]);
});
test('new rows use insert and a duplicate identity is retried as a conflict',async()=>{
  const ctx=functions(['_writeBudgetVersion'],{_sb:{from:()=>({insert:()=>({select:()=>({maybeSingle:async()=>({error:{code:'23505'}})})})})}});
  const result=await ctx._writeBudgetVersion({user_id:'alice'},null);
  assert.equal(result.conflict,true);
});
test('closing the page flushes pending local edits',()=>{
  assert.match(html,/addEventListener\('pagehide',\s*_flushLocalSave\)/);
  assert.match(html,/document\.hidden\)\s*_flushLocalSave\(\)/);
});

test('all inline scripts remain valid JavaScript',()=>{
  const blocks=html.match(/<script(?![^>]*src=)[^>]*>[^]*?<\/script>/g)||[];
  assert.ok(blocks.length>0);
  for(const block of blocks)new vm.Script(block.replace(/^<script[^>]*>/,'').replace(/<\/script>$/,''));
});
test('an interrupted account switch resumes from the saved transition',()=>{
  const localStorage=storage({budget_local_owner:'alice',budget_tx:'partial',budget_account_transition:JSON.stringify({next:'bob',data:{budget_tx:'[2]'}})});
  const ctx=functions(['_accountKeys','_switchLocalAccount'],{localStorage});
  ctx._switchLocalAccount('bob');
  assert.equal(localStorage.getItem('budget_tx'),'[2]');
  assert.equal(localStorage.getItem('budget_account_transition'),null);
  assert.equal(localStorage.getItem('budget_local_owner'),'bob');
});
function cloudContext(onWrite=()=>{}) {
  let reads=0,writes=0,local=[{id:'a',u:1}],scheduled=0;
  const payloads=[];
  const row=()=>({user_id:'alice',updated_at:'2026-01-01T00:00:00Z',transactions:reads===1?[{id:'a',u:1}]:[{id:'a',u:1},{id:'b',u:2}]});
  const query={eq:()=>query,select:()=>query,maybeSingle:async()=>{writes++;onWrite(ctx);return {data:writes===1?null:{user_id:'alice'},error:null};}};
  const db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>{reads++;return {data:row(),error:null};}})}),update:payload=>{payloads.push(payload);return query;}})};
  const ctx=functions(['_mergeArrays','_settingsBase','_saveSettingsBase','_mergePlanHistory','_mergeList3','_mergeSettings3','_writeBudgetVersion','_doCloudSave'],{
    _sb:db,_cloudUser:{id:'alice'},_activeMode:'personal',_localAccountReady:true,_canWriteLocalData:()=>true,
    localStorage:storage({budget_local_owner:'alice'}),_modeKey:k=>k,_getDataUserId:()=> 'alice',
    _cloudSaveInFlight:false,_cloudSaveQueued:false,_syncPending:true,_localSaveVersion:0,_syncFailedNotified:false,
    _syncMeta:{bu:{}},userSettings:{},_renderSyncStatus:()=>{},_syncRetryTimer:null,_missingCols:new Set(),_OPTIONAL_COLS:[],_setSyncState:()=>{},
    _buildMerged:bundle=>({transactions:ctx._mergeArrays(local,bundle.transactions,{})}),
    _applyMerged:merged=>{local=merged.transactions;return false;},
    scheduleCloudSave:()=>{scheduled++;},showToast:()=>{},refreshAll:()=>{},
    _DEBUG:false,clearTimeout:()=>{},setTimeout:()=>0,
  });
  return {ctx,payloads,reads:()=>reads,scheduled:()=>scheduled};
}
test('personal cloud save retries a conflicting write and preserves concurrent additions',async()=>{
  const {ctx,payloads,reads}=cloudContext();
  await ctx._doCloudSave();
  assert.equal(reads(),2);
  assert.equal(payloads.length,2);
  assert.equal(JSON.stringify(payloads[1].transactions.map(t=>t.id)),'["a","b"]');
  assert.equal(ctx._syncPending,false);
});
test('edits arriving during a cloud write remain queued for the next save',async()=>{
  const {ctx,scheduled}=cloudContext(ctx=>{ctx._localSaveVersion++;});
  await ctx._doCloudSave();
  assert.equal(ctx._syncPending,true);
  assert.equal(scheduled(),1);
  assert.equal(ctx.localStorage.getItem('budget_sync_pending'),'1');
});
test('a tab from the previous account cannot flush edits into the newly selected account',()=>{
  let saves=0;
  const ctx=functions(['_canWriteLocalData','_flushLocalSave'],{
    localStorage:storage({budget_local_owner:'bob'}),_localStorageOwner:'alice',_localAccountReady:true,
    _saveDataDebounceTimer:1,clearTimeout:()=>{},saveData:()=>{saves++;},
  });
  ctx._flushLocalSave();
  assert.equal(saves,0);
});

function viewportContext(){
  const sheets=new Map();
  const vv={height:500,offsetTop:0,listeners:{},addEventListener:(name,fn)=>{vv.listeners[name]=fn;}};
  function overlay(wizard,open=true){
    const sheet={style:{},classList:{contains:cls=>wizard&&cls==='wiz-sheet'}};
    return {open,style:{},querySelector:()=>sheet,sheet,contains:el=>el.overlay===sheet};
  }
  const main=overlay(true),child=overlay(false);
  sheets.set('main',main);sheets.set('child',child);
  const window={visualViewport:vv,innerHeight:844,openSheet:id=>{sheets.get(id).open=true;},closeSheet:id=>{sheets.get(id).open=false;}};
  const document={listeners:{},addEventListener:(name,fn)=>{document.listeners[name]=fn;},querySelectorAll:selector=>[...sheets.values()].filter(ov=>selector.includes(':not(.open)')?!ov.open:selector.includes('.open')?ov.open:true)};
  const source=html.match(/\(function\(\)\{\s*var vv=window\.visualViewport;[^]*?\}\)\(\);/);
  assert.ok(source);
  vm.runInNewContext(source[0],{window,document,setTimeout:fn=>fn(),requestAnimationFrame:fn=>fn()});
  vv.listeners.resize();
  return {window,vv,main,child,document};
}
test('closing a nested dialog keeps the remaining wizard sized to the keyboard viewport',()=>{
  const {window,main}=viewportContext();
  window.closeSheet('child');
  assert.equal(main.sheet.style.height,'500px');
  assert.equal(main.sheet.style.maxHeight,'500px');
});
test('viewport panning updates the keyboard offset without requiring a resize',()=>{
  const {vv,child}=viewportContext();
  vv.offsetTop=120;
  assert.equal(typeof vv.listeners.scroll,'function');
  vv.listeners.scroll();
  assert.equal(child.style.paddingBottom,'224px');
});
test('fullscreen input wizard follows the visible top after keyboard panning',()=>{
  const {vv,main}=viewportContext();
  vv.offsetTop=120;
  vv.listeners.scroll();
  assert.equal(main.style.paddingTop,'120px');
  assert.equal(main.sheet.style.height,'500px');
});

function syncStatusContext(extra={}){
  return functions(['_syncStatus'],{_cloudUser:{id:'alice'},_localSaveFailed:false,_cloudSyncVerified:true,_cloudSaveFailed:false,_cloudSaveInFlight:false,_syncPending:false,navigator:{onLine:true},...extra});
}
test('pending edits are never described as synchronized',()=>{
  const ctx=syncStatusContext({_syncPending:true});
  assert.equal(ctx._syncStatus().state,'pending');
  assert.match(ctx._syncStatus().text,/ממתין לסנכרון/);
});
test('offline edits distinguish local storage from cloud backup',()=>{
  const ctx=syncStatusContext({_syncPending:true,navigator:{onLine:false}});
  assert.equal(ctx._syncStatus().state,'offline');
  assert.match(ctx._syncStatus().text,/נשמר במכשיר/);
});
test('cloud backup is not claimed before the first successful cloud read',()=>{
  const ctx=syncStatusContext({_cloudSyncVerified:false});
  assert.equal(ctx._syncStatus().state,'checking');
});
test('a failed local write takes precedence over an earlier successful cloud sync',()=>{
  const ctx=syncStatusContext({_localSaveFailed:true});
  assert.equal(ctx._syncStatus().state,'error');
  assert.match(ctx._syncStatus().text,/השמירה במכשיר נכשלה/);
});
test('users without an account see local storage rather than a pending cloud operation',()=>{
  const ctx=syncStatusContext({_cloudUser:null,_syncPending:true});
  assert.equal(ctx._syncStatus().state,'local');
});

test('a successful cloud write leaves the displayed status synchronized rather than still syncing',async()=>{
  const {ctx}=cloudContext();
  const status={style:{},dataset:{}};
  ctx.navigator={onLine:true};ctx._localSaveFailed=false;ctx._cloudSyncVerified=false;ctx._cloudSaveFailed=false;
  ctx.document={querySelectorAll:()=>[status]};
  for(const name of ['_syncStatus','_renderSyncStatus','_setSyncState']){
    const source=html.match(new RegExp('function '+name+'\\([^]*?\\n\\}'));
    vm.runInContext(source[0],ctx);
  }
  await ctx._doCloudSave();
  assert.equal(status.dataset.state,'synced');
});

function insuranceContext(){
 const ctx=functions(['_fxUpsert','_fxPushMonth','_expAddInsurance','_expEditInsurance','_expDeleteInsurance','_mergeFixedCatInto','_migrateInsuranceCats'],{transactions:[],insurances:[],fixedExpenses:[],budgets:{},_isSavingCat:()=>false,_fundPostsTx:()=>true,userSettings:{},_syncMeta:{del:{tx:{}}},_curMonthKey:()=> '2026-10',_fxTxId:(m,c)=>'fx|'+m+'|'+c,renderTxPage:()=>{},showToast:()=>{},promptSheet:async()=>['Health','120']});
 ctx._fxMonthly=()=>ctx.insurances.reduce((s,i)=>s+i.monthly,0);ctx.saveData=()=>{ctx.saved=ctx.transactions.reduce((s,t)=>s+t.amount,0);};ctx.showUndoToast=(_,undo)=>{ctx.undo=undo;};return ctx;
}
test('insurance add, edit, delete and undo persist the current cash flow immediately',async()=>{
 const ctx=insuranceContext();await ctx._expAddInsurance();assert.equal(ctx.saved,120);
 ctx.promptSheet=async()=>['Health','200'];await ctx._expEditInsurance(ctx.insurances[0].id);assert.equal(ctx.saved,200);
 ctx._expDeleteInsurance(ctx.insurances[0].id);assert.equal(ctx.saved,0);ctx.undo();assert.equal(ctx.saved,200);assert.equal(ctx.transactions.length,1);
});
test('insurance edits preserve historical monthly expenses',async()=>{
 const ctx=insuranceContext();ctx.transactions=[{id:'fx|2026-09|ביטוחים',amount:80}];await ctx._expAddInsurance();assert.equal(ctx.transactions.find(t=>t.id.includes('2026-09')).amount,80);
});
test('repeated legacy insurance migration preserves a single editable policy',()=>{
 const ctx=insuranceContext();ctx.fixedExpenses=[{id:'ביטוח בריאות',amount:120}];ctx._migrateInsuranceCats();ctx.insurances[0].monthly=200;
 ctx.fixedExpenses=[{id:'ביטוח בריאות',amount:120}];ctx._migrateInsuranceCats();assert.equal(ctx.insurances.length,1);assert.equal(ctx.insurances[0].monthly,200);
});
test('a manually added insurance fixed row is not deleted by the legacy migration',()=>{
 const ctx=insuranceContext();ctx.fixedExpenses=[{id:'ביטוחים',amount:300}];
 assert.equal(ctx._migrateInsuranceCats(),false);
 assert.equal(ctx.fixedExpenses.length,1);assert.equal(ctx.insurances.length,0);
});
test('legacy and current insurance expenses consolidate to a single monthly row',()=>{
 const ctx=insuranceContext();ctx.transactions=[{id:'fx|2026-09|ביטוחים',type:'expense',cat:'ביטוחים',desc:'ביטוחים',fx:true,amount:100},{id:'fx|2026-09|ביטוח בריאות',type:'expense',cat:'ביטוח בריאות',desc:'ביטוח בריאות',fx:true,amount:50}];
 ctx._migrateInsuranceCats();assert.equal(ctx.transactions.length,1);assert.equal(ctx.transactions[0].amount,150);assert.equal(ctx.transactions[0].desc,'ביטוחים');
});

test('cloud normalization stamps legacy deletions and writes the normalized payload',()=>{
 const ctx=insuranceContext();Object.assign(ctx,{goals:[],subscriptions:[],loans:[],payments:[],_syncShadow:{},_modeKey:k=>k,_fixRefinedCats:()=>false,scheduleCloudSave:()=>{ctx.queued=true;}});
 ctx._syncMeta={del:Object.fromEntries(['tx','goals','subs','loans','payments','fixed','insurances','budgets'].map(k=>[k,{}])),bu:{}};
 const start=html.indexOf('function _itemSig('),end=html.indexOf('_rebuildShadow();',start)+'_rebuildShadow();'.length;vm.runInContext(html.slice(start,end),ctx);
 ctx._migrateCats=()=>ctx._migrateInsuranceCats();vm.runInContext(html.match(/function _sanitizeIds\([^]*?\n\}/)[0],ctx);vm.runInContext(html.match(/function _applyMerged\([^]*?\n\}/)[0],ctx);
 const m={transactions:[],goals:[],subscriptions:[],loans:[],payments:[],fixed_expenses:[{id:'ביטוח בריאות',amount:120}],insurances:[],budgets:{}};
 assert.equal(ctx._applyMerged(m),true);assert.equal(m.fixed_expenses.length,0);assert.equal(m.insurances.length,1);assert.ok(m.insurances[0].u);assert.ok(ctx._syncMeta.del.fixed['ביטוח בריאות']);assert.equal(ctx.queued,true);
 assert.equal(JSON.parse(ctx.localStorage.getItem('budget_insurances'))[0].monthly,120);
 ctx.queued=false;assert.equal(ctx._applyMerged(m),false);assert.equal(ctx.queued,false);
});

function backupContext(data){
 const ctx=functions(['importBackup','_sanitizeIds'],{transactions:[{id:'keep',amount:10}],goals:[],subscriptions:[],budgets:{},loans:[],payments:[],fixedExpenses:[],insurances:[],userSettings:{name:'keep'},confirmSheet:async()=>true,saveData:()=>{},saveSettingsData:()=>{},refreshAll:()=>{},showPage:()=>{},document:{getElementById:()=>null},showToast:t=>{ctx.toast=t;},FileReader:class{readAsText(){this.done=this.onload({target:{result:JSON.stringify(data)}});ctx.done=this.done;}}});return ctx;
}
test('malformed imported collections leave existing data untouched',async()=>{
 const ctx=backupContext({transactions:{bad:true},goals:[]});ctx.importBackup({files:[{}]});await ctx.done;assert.equal(ctx.transactions[0].id,'keep');assert.match(ctx.toast,/❌/);
});
test('invalid optional backup fields are rejected before replacing transactions',async()=>{
 const ctx=backupContext({transactions:[],insurances:'bad'});ctx.importBackup({files:[{}]});await ctx.done;assert.equal(ctx.transactions[0].id,'keep');
});
test('valid exported data restores all collections and settings',async()=>{
 const ctx=backupContext({transactions:[{id:1,amount:20}],insurances:[{id:2,monthly:100}],budgets:{Food:200},userSettings:{name:'restored'}});ctx.importBackup({files:[{}]});await ctx.done;assert.equal(ctx.transactions[0].amount,20);assert.equal(ctx.insurances[0].monthly,100);assert.equal(ctx.userSettings.name,'restored');
});
test('restoring from settings leaves the old form before applying the restored settings',async()=>{
 const ctx=backupContext({transactions:[{id:1}],userSettings:{name:'restored',savingsGoal:350}});
 ctx.showPage=()=>{ctx.userSettings.name='old form';ctx.userSettings.savingsGoal=10;};
 ctx.importBackup({files:[{}]});await ctx.done;
 assert.equal(ctx.userSettings.name,'restored');assert.equal(ctx.userSettings.savingsGoal,350);
});

test('payments finish across a year boundary and do not remain in cash flow',()=>{
 const ctx=functions(['_monthsElapsed','_payCalc'],{_curMonthKey:()=> '2027-01'});assert.equal(ctx._payCalc({total:12,current:11,currentAnchor:'2026-12',amount:100}).left,0);assert.equal(ctx._payCalc({total:12,current:10,currentAnchor:'2026-12',amount:100}).sum,100);
});

test('an installment deal is split by the number of payments and drops out of the cashflow when finished',()=>{
 const ctx=functions(['_monthsElapsed','_payCalc','_payMonthly','_payTxTotal'],{_curMonthKey:()=> '2027-01'});
 assert.equal(ctx._payMonthly(1000,4),250);assert.equal(ctx._payMonthly('1000',3),333.33);assert.equal(ctx._payMonthly(0,3),0);assert.equal(ctx._payMonthly(900,0),0);
 const p={total:3,current:0,txTotal:900,amount:ctx._payMonthly(900,3),currentAnchor:'2026-11'};
 assert.equal(ctx._payCalc(p).left,1);assert.equal(ctx._payCalc(p).sum,300);
 assert.equal(ctx._payTxTotal(p),900);assert.equal(ctx._payTxTotal({total:6,amount:50}),300);
 assert.equal(ctx._payCalc({...p,currentAnchor:'2026-10'}).left,0);
});

test('editing an income source also updates the income it already posted this month',async()=>{
 const src={name:'משכורת שלי',amount:'10000',day:'1'};let saved=0,committed=null;
 const ctx=functions(['_isBusinessSalary','_incomeFromPrompt','_incomeDailyError','_expEditIncome'],{_incomeWorkList:()=>[src],promptSheet:async()=>['משכורת שלי','8055','1'],mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0'),currentYear:2026,currentMonth:10,saveData:()=>{saved++;},_incomeCommit:l=>{committed=l;},_incomeFields:()=>[],
  transactions:[{type:'income',recurring:true,desc:'משכורת שלי',amount:10000,date:'2026-11-01'},{type:'income',recurring:true,desc:'משכורת שלי',amount:10000,date:'2026-10-01'},{type:'income',desc:'בונוס',amount:500,date:'2026-11-05'}]});
 await ctx._expEditIncome(0);
 assert.equal(ctx.transactions[0].amount,8055);assert.equal(ctx.transactions[1].amount,10000);assert.equal(ctx.transactions[2].amount,500);assert.equal(saved,1);assert.ok(committed);
});

function autoRestoreContext(snapshot,localStorage=storage({budget_autobackup:JSON.stringify(snapshot),budget_tx:'[{"id":"keep"}]'})){
 const ctx=vm.createContext({JSON,Date,localStorage,window:{},BK_KEYS:['budget_tx','budget_insurances'],confirmSheet:async()=>true,location:{reload:()=>{ctx.reloaded=true;}},showToast:t=>{ctx.toast=t;}});
 const start=html.indexOf('window.restoreAutoBackup=async function()'),end=html.indexOf('  var _sd=',start);vm.runInContext(html.slice(start,end),ctx);return ctx;
}
test('automatic restore rejects corrupt collection shapes without writes',async()=>{
 const ctx=autoRestoreContext({ts:Date.now(),data:{budget_tx:'{}'}});await ctx.window.restoreAutoBackup();assert.equal(ctx.reloaded,undefined);assert.match(ctx.localStorage.getItem('budget_tx'),/keep/);
});
test('automatic restore only accepts budget keys and removes absent snapshot collections',async()=>{
 const ctx=autoRestoreContext({ts:Date.now(),data:{budget_tx:'[]','sb-auth-token':'intruder'}});ctx.localStorage.setItem('budget_insurances','[{"id":2}]');await ctx.window.restoreAutoBackup();assert.equal(ctx.localStorage.getItem('sb-auth-token'),null);assert.equal(ctx.localStorage.getItem('budget_insurances'),null);assert.equal(ctx.reloaded,true);
});
test('failed automatic restore rolls back completed writes and never reloads',async()=>{
 const backing=storage({budget_autobackup:JSON.stringify({ts:Date.now(),data:{budget_tx:'[]',budget_insurances:'[]'}}),budget_tx:'[{"id":"keep"}]',budget_insurances:'[{"id":2}]'});
 let failed=false;const localStorage={getItem:k=>backing.getItem(k),removeItem:k=>backing.removeItem(k),setItem:(k,v)=>{if(k==='budget_insurances'&&!failed){failed=true;throw Error('quota');}backing.setItem(k,v);}};
 const ctx=autoRestoreContext(null,localStorage);await ctx.window.restoreAutoBackup();assert.equal(ctx.reloaded,undefined);assert.match(backing.getItem('budget_tx'),/keep/);assert.match(ctx.toast,/❌/);
});

test('dialog Enter on the cancel button leaves native cancellation intact',()=>{
 let submitted=false;const ctx=functions(['_dialogKeydown'],{document:{activeElement:{tagName:'BUTTON'}}});ctx._dialogKeydown({key:'Enter'},null,()=>{},()=>{submitted=true;});assert.equal(submitted,false);
});
test('dialog Escape cannot close its parent sheet',()=>{
 let stopped=false,canceled=false;const ctx=functions(['_dialogKeydown']);ctx._dialogKeydown({key:'Escape',preventDefault:()=>{},stopImmediatePropagation:()=>{stopped=true;}},null,()=>{canceled=true;},()=>{});assert.ok(stopped&&canceled);
});

test('sheet keyboard wrap skips controls in hidden wizard steps',()=>{
 let focused='',prevented=false;const first={getClientRects:()=>[1],closest:()=>null,focus:()=>{focused='first';}},last={getClientRects:()=>[1],closest:()=>null,focus:()=>{focused='last';}},hidden={getClientRects:()=>[],closest:()=>null,focus:()=>{focused='hidden';}};
 const ctx=functions(['_sheetKeydown'],{_openSheets:new Set(['wizard']),getComputedStyle:()=>({visibility:'visible'}),document:{activeElement:last,getElementById:()=>({querySelectorAll:()=>[first,last,hidden]})}});
 ctx._sheetKeydown({key:'Tab',shiftKey:false,preventDefault:()=>{prevented=true;}});assert.equal(focused,'first');assert.equal(prevented,true);
});
test('sheet backwards keyboard wrap skips visually hidden header buttons',()=>{
 let focused='';const hidden={getClientRects:()=>[1],closest:()=>null,focus:()=>{focused='hidden';}},first={getClientRects:()=>[1],closest:()=>null,focus:()=>{focused='first';}},last={getClientRects:()=>[1],closest:()=>null,focus:()=>{focused='last';}};
 const ctx=functions(['_sheetKeydown'],{_openSheets:new Set(['wizard']),getComputedStyle:el=>({visibility:el===hidden?'hidden':'visible'}),document:{activeElement:first,getElementById:()=>({querySelectorAll:()=>[hidden,first,last]})}});
 ctx._sheetKeydown({key:'Tab',shiftKey:true,preventDefault:()=>{}});assert.equal(focused,'last');
});

function workerBootContext(controlled=false,extra={}){
 const events={};let reloads=0,catches=0;const reg={update:()=>({catch:()=>{catches++;}})};
 const ctx=vm.createContext({navigator:{serviceWorker:{controller:controlled?{}:null,addEventListener:(event,fn)=>{events[event]=fn;},register:async()=>reg,getRegistration:async()=>reg}},location:{protocol:'https:',hostname:'example.test',reload:()=>{reloads++;}},window:{addEventListener:(event,fn)=>{events[event]=fn;}},document:{getElementById:()=>null,addEventListener:(event,fn)=>{events[event]=fn;}},setInterval:()=>{},clearInterval:()=>{},...extra});
 const start=html.indexOf("  if('serviceWorker' in navigator"),end=html.indexOf('  var deferred=',start);vm.runInContext(html.slice(start,end),ctx);return {ctx,events,reloads:()=>reloads,catches:()=>catches};
}
test('first install stays quiet and later updates require an explicit choice',()=>{
 const banner={hidden:true},button={hidden:true};
 const document={getElementById:id=>id==='appUpdateBanner'?banner:id==='settingsUpdateBtn'?button:null,addEventListener:()=>{}};
 const t=workerBootContext(false,{document});t.events.controllerchange();assert.equal(banner.hidden,true);assert.equal(t.reloads(),0);
 t.events.controllerchange();assert.equal(banner.hidden,false);assert.equal(button.hidden,false);assert.equal(t.reloads(),0);
 t.ctx.window.applyAppUpdate();t.ctx.window.applyAppUpdate();assert.equal(t.reloads(),1);
});

test('service worker update checks attach a rejection handler',async()=>{
 const t=workerBootContext();t.events.load();await new Promise(r=>setImmediate(r));assert.equal(t.catches(),1);
});

test('quick amount fills the input without saving an expense',()=>{
 let inputEvent;const input={value:'',dispatchEvent:e=>{inputEvent=e;}};const ctx=functions(['_setQuickAmount'],{Event,document:{getElementById:()=>input},haptic:()=>{}});ctx._setQuickAmount(50);assert.equal(input.value,'50');assert.equal(inputEvent.type,'input');assert.equal(inputEvent.bubbles,true);
});
test('navigation highlight follows the icon vertically when labels are visible',()=>{
 const indicator={style:{},dataset:{}};const nav={clientLeft:0,clientTop:0,getBoundingClientRect:()=>({left:10,top:200})};const icon={getBoundingClientRect:()=>({left:30,top:204,width:42,height:42})};const active={querySelector:()=>icon};const ctx=functions(['_positionNavIndicator'],{document:{querySelector:s=>s==='.bottom-nav'?nav:s==='.nav-indicator'?indicator:active}});ctx._positionNavIndicator();assert.equal(indicator.style.top,'4px');assert.equal(indicator.style.transform,'translateX(20px)');
});

test('navigation highlight remains centered while the icon is pressed and accounts for the border',()=>{
  const indicator={style:{},dataset:{}};
  const nav={clientLeft:1,clientTop:1,getBoundingClientRect:()=>({left:10,top:200})};
  const icon={getBoundingClientRect:()=>({left:33,top:207,width:36,height:36})};
  const active={querySelector:()=>icon};
  const ctx=functions(['_positionNavIndicator'],{document:{querySelector:s=>s==='.bottom-nav'?nav:s==='.nav-indicator'?indicator:active}});
  ctx._positionNavIndicator();
  assert.equal(indicator.style.top,'3px');
  assert.equal(indicator.style.transform,'translateX(19px)');
});

test('failed advisor task updates restore the task for response and network errors',async()=>{
 for(const rpc of [async()=>({error:{message:'denied'},data:null}),async()=>{throw new Error('offline');},async()=>({data:false,error:null})]){
  const task={id:'task',done:false};let notices=0;
  const ctx=functions(['toggleAdvisorTask'],{_advisorTaskPending:new Set(),_advisorTaskRequest:0,_cloudUser:{id:'client'},_advisorLink:{status:'active',advisor_id:'advisor'},_advisorTasks:[task],_sb:{rpc},renderTasksPage:()=>{},showToast:()=>{notices++;}});
  await ctx.toggleAdvisorTask('task',true);assert.equal(task.done,false);assert.equal(notices,1);
 }
 const task={id:'task',done:false};const ctx=functions(['toggleAdvisorTask'],{_advisorTaskPending:new Set(),_advisorTaskRequest:0,_cloudUser:{id:'client'},_advisorLink:{status:'active',advisor_id:'advisor'},_advisorTasks:[task],_sb:{rpc:async()=>({data:true,error:null})},renderTasksPage:()=>{},showToast:()=>{throw new Error('unexpected failure');}});
 await ctx.toggleAdvisorTask('task',true);assert.equal(task.done,true);
});
test('failed advisor reads preserve the last task and meeting lists',async()=>{
 for(const thrown of [false,true]){
  const tasks=[{id:'cached-task'}],meetings=[{id:'cached-meeting'}];
  const query={select(){return this;},eq(){return this;},order:async()=>({error:{message:'offline'},data:null})};
  const ctx=functions(['_loadAdvisorTasks'],{_advisorTaskRequest:0,_advisorTaskPending:new Set(),_advisorTasks:tasks,_advisorMeetings:meetings,_advisorTasksError:false,_cloudUser:{id:'client'},_advisorLink:{status:'active'},_sb:{rpc:async()=>({error:{message:'offline'},data:null}),from:()=>{if(thrown)throw new Error('offline');return query;}}});
  await ctx._loadAdvisorTasks();assert.equal(ctx._advisorTasks,tasks);assert.equal(ctx._advisorMeetings,meetings);assert.equal(ctx._advisorTasksError,true);
 }
});

test('update later remains deferred after closing a form and can be applied from settings',()=>{
 let open=true,tick,flushes=0,settingsSaves=0;
 const banner={hidden:true},button={hidden:true};
 const t=workerBootContext(true,{document:{activeElement:{matches:()=>open},querySelector:()=>open?{}:null,getElementById:id=>id==='appUpdateBanner'?banner:id==='settingsUpdateBtn'?button:{classList:{contains:()=>true}},addEventListener:()=>{}},setInterval:fn=>{tick=fn;return 1;},_flushLocalSave:()=>{flushes++;},saveSettings:()=>{settingsSaves++;},showToast:()=>{}});
 t.events.controllerchange();assert.equal(banner.hidden,true);assert.equal(t.reloads(),0);
 t.ctx.window.applyAppUpdate();assert.equal(flushes,0);
 open=false;tick();assert.equal(banner.hidden,false);assert.equal(t.reloads(),0);
 t.ctx.window.deferAppUpdate();tick();assert.equal(banner.hidden,true);assert.equal(button.hidden,false);assert.equal(t.reloads(),0);
 t.events.controllerchange();tick();assert.equal(banner.hidden,true);
 t.ctx.window.applyAppUpdate();assert.equal(t.reloads(),1);assert.equal(flushes,1);assert.equal(settingsSaves,1);
});

test('failed local save prevents an update reload',()=>{
 const t=workerBootContext(true,{_localSaveFailed:true,showToast:()=>{}});
 t.events.controllerchange();t.ctx.window.applyAppUpdate();assert.equal(t.reloads(),0);
});
function offlineWorkerContext(previous=false){
 const events={},items=new Map(),deleted=[];let waiting=0;
 const cache={add:async()=>{throw new Error('network failed');},match:async key=>items.get(key),put:async(key,value)=>items.set(key,value)};
 const ctx=vm.createContext({URL,Response,Promise,self:{location:{origin:'https://app.test'},addEventListener:(key,fn)=>{events[key]=fn;},skipWaiting:async()=>{waiting++;}},caches:{open:async()=>cache,match:async()=>previous?new Response('cached'):undefined,keys:async()=>['budget-app-old','another-app',fs.readFileSync(path.join(root,'sw.js'),'utf8').match(/const CACHE = '([^']+)'/)[1]],delete:async key=>{deleted.push(key);}},fetch:()=>new Promise(()=>{}),setTimeout:fn=>{ctx.fireTimeout=fn;return 1;},clearTimeout:()=>{}});
 vm.runInContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),ctx);return {ctx,events,deleted,waiting:()=>waiting};
}
test('an incomplete offline shell cannot replace the installed worker',async()=>{
 const t=offlineWorkerContext();let install;t.events.install({waitUntil:p=>{install=p;}});await assert.rejects(install,/Required offline/);assert.equal(t.waiting(),0);
});
test('worker upgrade recovers cached assets and preserves unrelated app caches',async()=>{
 const t=offlineWorkerContext(true);let install;t.events.install({waitUntil:p=>{install=p;}});await install;assert.equal(t.waiting(),1);
 let activation;t.events.activate({waitUntil:p=>{activation=p;}});t.ctx.self.clients={claim:async()=>{}};await activation;assert.deepEqual(t.deleted,['budget-app-old']);
});
test('a slow connection opens the cached app after the fallback timeout',async()=>{
 const t=offlineWorkerContext(true);let response;
 t.events.fetch({request:{url:'https://app.test/index.html',method:'GET',mode:'navigate',headers:{get:()=>''}},respondWith:p=>{response=p;},waitUntil:()=>{}});
 t.ctx.fireTimeout();assert.equal(await (await response).text(),'cached');
});

test('expense search coalesces rapid input and clearing applies immediately',()=>{
  let scheduled=null,calls=0,clears=0;
  const input={value:'ק'};
  const ctx=functions(['queueTxSearch'],{document:{getElementById:()=>input},clearTimeout:()=>{scheduled=null;clears++;},setTimeout:(fn,delay)=>{assert.equal(delay,120);scheduled=fn;return 1;},renderTxPage:()=>{calls++;}});
  vm.runInContext('let _txSearchTimer=null;',ctx);
  ctx.queueTxSearch({});input.value='קניות';ctx.queueTxSearch({});
  assert.equal(calls,0);assert.equal(clears,2);scheduled();assert.equal(calls,1);
  input.value='';ctx.queueTxSearch({});assert.equal(calls,2);assert.equal(scheduled,null);
});

test('expense search waits until text composition completes',()=>{
  let scheduled=null;
  const ctx=functions(['queueTxSearch'],{document:{getElementById:()=>({value:'בדיקה'})},clearTimeout:()=>{scheduled=null;},setTimeout:fn=>{scheduled=fn;return 1;},renderTxPage:()=>{}});
  vm.runInContext('let _txSearchTimer=null;',ctx);
  ctx.queueTxSearch({isComposing:true});assert.equal(scheduled,null);
  ctx.queueTxSearch({isComposing:false});assert.equal(typeof scheduled,'function');
});


test('refreshing another page skips hidden dashboard rendering but maintains automatic entries',()=>{
  for(const id of ['page-transactions','page-budget','page-settings']){
    const calls=[];
    const label={};
    const extra={document:{querySelector:()=>({id}),getElementById:()=>label},_fxApply:()=>true,saveData:()=>calls.push('save'),currentYear:2026,currentMonth:9,heMonth:()=> 'אוקטובר 2026'};
    for(const name of ['renderDashboard','renderDailyWidget','checkRecurring','checkSubscriptions','checkRecurringIncome','renderTxPage','renderBudget','renderMonthGrid'])extra[name]=()=>calls.push(name);
    const ctx=functions(['refreshAll'],extra);ctx.refreshAll();
    assert.ok(!calls.includes('renderDashboard'));assert.ok(!calls.includes('renderDailyWidget'));
    assert.deepEqual(calls.slice(0,4),['save','checkRecurring','checkSubscriptions','checkRecurringIncome']);
    assert.equal(calls.includes('renderTxPage'),id==='page-transactions');assert.equal(calls.includes('renderBudget'),id==='page-budget');
    assert.equal(label.textContent,'אוקטובר 2026');
  }
});

test('dashboard refresh and initial refresh still update daily budget',()=>{
  for(const id of ['page-dashboard','']){
    const calls=[];
    const extra={document:{querySelector:()=>id?{id}:null,getElementById:()=>({})},_fxApply:()=>false,currentYear:2026,currentMonth:9,heMonth:()=>''};
    for(const name of ['renderDashboard','renderDailyWidget','renderMonthGrid'])extra[name]=()=>calls.push(name);
    const ctx=functions(['refreshAll'],extra);ctx.refreshAll();
    assert.deepEqual(calls,['renderDashboard','renderDailyWidget','renderMonthGrid']);
  }
});


test('unchanged expense list preserves nodes while changes replace content',()=>{
  let writes=0,queries=0;
  const toggles=[];
  const el={querySelector:()=>{queries++;return {};},set innerHTML(value){writes++;this.value=value;},classList:{toggle:(...args)=>toggles.push(args)}};
  const ctx=functions(['_setTxListHtml']);
  ctx._setTxListHtml(el,'first');ctx._setTxListHtml(el,'first');
  assert.equal(writes,1);assert.equal(queries,1);assert.equal(el.value,'first');
  ctx._setTxListHtml(el,'updated');assert.equal(writes,2);assert.equal(el.value,'updated');
  ctx._setTxListHtml(el,'');ctx._setTxListHtml(el,'');assert.equal(writes,3);assert.equal(el.value,'');
  ctx._setTxListHtml(null,'unused');assert.equal(toggles.length,3);
});


test('keyboard resize reveals obscured focused fields without scrolling visible ones',()=>{
  const {vv,main,document}=viewportContext();
  let scrolls=0;
  let rect={top:450,bottom:550};
  document.activeElement={overlay:main.sheet,matches:()=>true,getBoundingClientRect:()=>rect,scrollIntoView:options=>{assert.equal(options.block,'nearest');scrolls++;}};
  vv.listeners.resize();assert.equal(scrolls,1);
  rect={top:200,bottom:250};vv.listeners.resize();assert.equal(scrolls,1);
  rect={top:0,bottom:40};document.listeners.focusin();assert.equal(scrolls,2);
});


test('reduced motion cancels running number animation and displays the exact value',()=>{
  const cancelled=[];
  const el={_cuVal:500,_cuRAF:7,_cuTO:8,textContent:'old'};
  const ctx=functions(['countUp'],{window:{matchMedia:()=>({matches:true})},fmt:n=>'₪'+Math.abs(n),cancelAnimationFrame:id=>cancelled.push(id),clearTimeout:id=>cancelled.push(id)});
  ctx.countUp(el,500);assert.equal(el.textContent,'₪500');assert.equal(el._cuRAF,0);assert.equal(el._cuTO,0);assert.deepEqual(cancelled,[7,8]);
  ctx.countUp(el,-123);assert.equal(el.textContent,'-₪123');
});


test('rapid sheet reopening cancels the previous close and focus callbacks',()=>{
  const timers=new Map();let timerId=0;
  const classes=new Set();const sheet={style:{}};
  const opener={focus:()=>{document.activeElement=opener;}};
  const field={getClientRects:()=>[{}],closest:()=>null,focus:()=>{document.activeElement=field;},blur:()=>{document.activeElement=opener;}};
  const overlay={style:{},classList:{add:c=>classes.add(c),remove:(...cs)=>cs.forEach(c=>classes.delete(c))},setAttribute:()=>{},querySelector:()=>sheet,querySelectorAll:()=>[field],contains:el=>el===field};
  const document={activeElement:opener,getElementById:id=>id==='fixture'?overlay:null,contains:()=>true,addEventListener:()=>{},removeEventListener:()=>{}};
  const ctx=functions(['openSheet','closeSheet'],{document,_openSheets:new Set(),_sheetOpenerEl:null,_lockBodyScroll:()=>{},_unlockBodyScroll:()=>{},_sheetSetBackgroundInert:()=>{},_sheetKeydown:()=>{},getComputedStyle:()=>({visibility:'visible'}),setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id)});
  ctx.openSheet('fixture');ctx.closeSheet('fixture');ctx.openSheet('fixture');
  assert.equal(timers.size,1);for(const callback of timers.values())callback();
  assert.ok(classes.has('open'));assert.equal(document.activeElement,field);assert.equal(sheet.style.animation,'');
  ctx.closeSheet('fixture');assert.equal(document.activeElement,opener);
});

test('tab swipe leaves transaction gestures alone and cancels interrupted gestures',()=>{
  const listeners={};let clicks=0;
  const main={addEventListener:(name,fn)=>{listeners[name]=fn;}};
  const nav=[{classList:{contains:()=>true}},{classList:{contains:()=>false},click:()=>{clicks++;}}];
  const ctx=functions(['initTabSwipe'],{document:{getElementById:()=>main,querySelectorAll:()=>nav},window:{getComputedStyle:()=>({overflowX:'visible'})},_openSheets:new Set()});
  ctx.initTabSwipe();
  const target={parentElement:main,closest:()=>({})};
  const start={touches:[{clientX:200,clientY:100}],target};const end={changedTouches:[{clientX:50,clientY:100}]};
  listeners.touchstart(start);listeners.touchend(end);assert.equal(clicks,0);
  target.closest=()=>null;listeners.touchstart(start);listeners.touchcancel();listeners.touchend(end);assert.equal(clicks,0);
  listeners.touchstart(start);listeners.touchend(end);assert.equal(clicks,1);
});

test('opening the app does not restamp unchanged settings with an empty name',()=>{
  let saves=0;
  const ctx=functions(['updatePartnerFromHousehold'],{userSettings:{name:'',partnerName:''},_partnerName:'',_cloudHousehold:null,saveSettingsData:()=>{saves++;},updateHeaderTitle:()=>{},document:{getElementById:()=>null}});
  ctx.updatePartnerFromHousehold();
  assert.equal(saves,0);
  ctx._cloudHousehold={role:'owner',member_email:'dana@example.com'};
  ctx.updatePartnerFromHousehold();
  assert.equal(saves,0);
  assert.equal(ctx._partnerName,'dana');
  assert.equal(ctx.userSettings.partnerName,'');
});
test('a new shared expense remembers who recorded it and old ones stay unmarked',()=>{
  const old={id:1,u:5},fresh={id:2},auto={id:'fx|2026-12|rent',fx:true};
  const ctx=functions(['_stampChanges'],{_collections:()=>[['tx',[old,fresh,auto]]],_syncShadow:{},_syncMeta:{bu:{},del:{tx:{},budgets:{}}},_itemSig:t=>String(t.id),budgets:{},_cloudHousehold:{role:'owner'},_householdOwner:null,_cloudUser:{id:'me'}});
  ctx._stampChanges();
  assert.equal(fresh.by,'me');
  assert.equal(old.by,undefined);
  assert.equal(auto.by,undefined);
});
test('cloud name fills an empty local name even when local settings look newer',async()=>{
  const cloudRow={updated_at:'2026-10-15T07:00:00.000Z',sync_meta:{},settings:{name:'David',partnerName:'',incomeSources:[]}};
  const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:cloudRow,error:null})};
  const localStorage=storage({budget_local_owner:'u1',budget_settings_ts:String(Date.parse('2026-10-15T08:00:00.000Z'))});
  const ctx=functions(['_settingsBase','_saveSettingsBase','_mergeList3','_mergeSettings3','_loadFromCloud'],{_cloudLoadFailed(){},_advisorAssets:[],_advisorOverdraft:{balance:0},_advisorMortgage:null,localStorage,_cloudUser:{id:'u1'},_sb:{from:()=>query},_localAccountReady:true,_getDataUserId:()=>'u1',_activeMode:'personal',_modeKey:k=>k,_syncMeta:{},_mergeMeta:a=>a,_buildMerged:()=>({}),_applyMerged:()=>false,_advisorAssets:[],_advisorOverdraft:{},userSettings:{name:'',partnerName:'',incomeSources:[]},_seedIncomeHistory:()=>{},_syncCurrentIncome:()=>{},refreshAll:()=>{},_decideOnboarding:()=>{},_syncPlan:()=>false,_mergePlanHistory:()=>undefined,_syncPending:false,_setSyncState:()=>{},renderCloudSection:()=>{},scheduleCloudSave:()=>{},_householdOwner:null,_doCloudSave:async()=>{},_DEBUG:false});
  await ctx._loadFromCloud(true);
  assert.equal(ctx.userSettings.name,'David');
  assert.equal(JSON.parse(localStorage.getItem('budget_settings')).name,'David');
});
test('launch theme and every theme-color tag follow the resolved theme',()=>{
  const match=html.match(/<script>\(function\(\)\{try\{var m=localStorage\.getItem\('budget_theme'\)[^]*?<\/script>/);
  assert.ok(match);
  const src=match[0].replace(/^<script>/,'').replace(/<\/script>$/,'');
  function launch(values,systemDark){
    const metas=[{content:''},{content:''}];const scheme={content:''};const bar={content:''};const state={dark:null};
    const win={matchMedia:()=>({matches:systemDark})};
    const doc={body:{classList:{toggle:(name,on)=>{state.dark=on;}}},documentElement:{style:{}},querySelector:sel=>sel.includes('color-scheme')?{setAttribute:(k,v)=>{scheme.content=v;}}:sel.includes('status-bar-style')?{setAttribute:(k,v)=>{bar.content=v;}}:null,querySelectorAll:()=>metas.map(m=>({setAttribute:(k,v)=>{m.content=v;}}))};
    vm.runInNewContext(src,{localStorage:storage(values),window:win,document:doc});
    return {state,metas,scheme,bar,doc,win};
  }
  const dark=launch({},true);
  assert.equal(dark.state.dark,true);
  assert.equal(dark.doc.documentElement.style.background,'#100f0d');
  assert.deepEqual(dark.metas.map(m=>m.content),['#221e19','#221e19']);assert.equal(dark.bar.content,'black-translucent');
  dark.win._themeChrome(false);
  assert.equal(dark.doc.documentElement.style.background,'#eef3f1');
  assert.deepEqual(dark.metas.map(m=>m.content),['#e8eef6','#e8eef6']);assert.equal(dark.bar.content,'default');
  assert.equal(dark.scheme.content,'light');
  const manual=launch({budget_theme:'light'},true);
  assert.equal(manual.state.dark,false);
  assert.deepEqual(manual.metas.map(m=>m.content),['#e8eef6','#e8eef6']);assert.equal(manual.bar.content,'default');
});

test('category suggestions ignore a response for an older description',async()=>{
  const desc={value:'טקסט חדש'};
  const shown=[];
  const ctx=functions(['callAiCategorize'],{
    _activeMode:'personal',txTypeFilter:'expense',_sb:{auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}},
    SUPA_URL:'https://example.invalid',SUPA_ANON:'test',userSettings:{},
    getEffectiveCats:()=>['מזון לבית'],document:{getElementById:()=>desc},
    fetch:async()=>({ok:true,json:async()=>({category:'מזון לבית'})}),
    showWizSuggestion:cat=>shown.push(cat)
  });
  await ctx.callAiCategorize('תיאור קודם');
  assert.deepEqual(shown,[]);
});

test('category suggestions still accept a response for the current description',async()=>{
  const shown=[];
  const ctx=functions(['callAiCategorize'],{
    _activeMode:'personal',txTypeFilter:'expense',_sb:{auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}},
    SUPA_URL:'https://example.invalid',SUPA_ANON:'test',userSettings:{},
    wizCats:()=>['מזון לבית'],document:{getElementById:()=>({value:'סופר'})},
    fetch:async()=>({ok:true,json:async()=>({category:'מזון לבית'})}),
    showWizSuggestion:cat=>shown.push(cat)
  });
  await ctx.callAiCategorize('סופר');
  assert.deepEqual(shown,['מזון לבית']);
});

test('push-daily pace warning needs a week, real spend, and a clear overshoot',()=>{
  const src=fs.readFileSync(path.join(root,'supabase/functions/budget-push/index.ts'),'utf8');
  const m=src.match(/function paceProjection[\s\S]*?\r?\n}\r?\n/);
  assert.ok(m,'paceProjection missing');
  const pace=vm.runInNewContext('('+m[0].replace(/: number/g,'').replace(/^function paceProjection/,'function')+')');
  assert.equal(pace(400,1000,10,30),1200);
  assert.equal(pace(400,1000,6,30),null);
  assert.equal(pace(200,1000,7,30),null);
  assert.equal(pace(950,1000,10,30),null);
  assert.equal(pace(300,1000,10,30),null);
  assert.equal(pace(0,1000,10,30),null);
  assert.equal(pace(320,1000,10,30),null);
  assert.equal(pace(380,1000,10,30),1140);
});

test('user category rules beat learned categories, longest match wins, and apply retroactively',()=>{
  const transactions=[
    {type:'expense',cat:'שונות',desc:'שופרסל דיל תל אביב',amount:100},
    {type:'expense',cat:'מזון לבית',desc:'שופרסל',amount:50},
    {type:'income',cat:'אחר',desc:'שופרסל החזר',amount:20},
    {type:'expense',cat:'שונות',desc:'שופרסל אונליין',amount:70,fx:true},
  ];
  const userSettings={catRules:[
    {id:1,match:'שופרסל',cat:'מזון לבית',type:'expense'},
    {id:2,match:'שופרסל דיל',cat:'אוכל בחוץ ובילויים',type:'expense'},
  ]};
  const ctx=functions(['normDesc','ruleCategory','applyCatRule'],{userSettings,transactions});
  const valid=['מזון לבית','אוכל בחוץ ובילויים','שונות'];
  assert.equal(ctx.ruleCategory('שופרסל דיל תל אביב','expense',valid),'אוכל בחוץ ובילויים');
  assert.equal(ctx.ruleCategory('שופרסל סניף 12','expense',valid),'מזון לבית');
  assert.equal(ctx.ruleCategory('שופרסל','income',valid),null);
  assert.equal(ctx.ruleCategory('שופרסל','expense',['שונות']),null);
  assert.equal(ctx.ruleCategory('סופר אחר','expense',valid),null);
  assert.equal(ctx.applyCatRule(userSettings.catRules[0]),1);
  assert.equal(transactions[0].cat,'מזון לבית');
  assert.equal(transactions[2].cat,'אחר');
  assert.equal(transactions[3].cat,'שונות');
});

test('a pending advisor invite survives the guest-to-user account switch',()=>{
  const localStorage=storage({budget_local_owner:'guest',budget_pending_advisor:'11111111-1111-1111-1111-111111111111',budget_tx:'[1]'});
  const ctx=functions(['_accountKeys','_switchLocalAccount'],{localStorage});
  assert.equal(ctx._switchLocalAccount('new-user'),true);
  assert.equal(localStorage.getItem('budget_pending_advisor'),'11111111-1111-1111-1111-111111111111');
  assert.equal(localStorage.getItem('budget_tx'),null);
});

test('a pending advisor invite sends the request straight away without asking the client',async()=>{
  const localStorage=storage({budget_pending_advisor:'11111111-1111-1111-1111-111111111111'});
  const calls=[],notified=[];let toast='';
  const ctx=functions(['_pendingAdvisorRef','_pendingInvite','_doRequestPendingAdvisor'],{localStorage,_INVITE_RE:/^x$/,_cloudUser:{id:'u'},_sb:{rpc:async(n,a)=>{calls.push([n,a]);return {data:'ok',error:null};}},_notifyAdvisorPush:a=>notified.push(a),showToast:m=>{toast=m;},confirmSheet:()=>{throw new Error('must not ask');}});
  await ctx._doRequestPendingAdvisor();
  assert.deepEqual(notified,['notify-client-request']);
  assert.equal(JSON.stringify(calls),JSON.stringify([['request_advisor_link',{p_advisor:'11111111-1111-1111-1111-111111111111'}]]));
  assert.equal(localStorage.getItem('budget_pending_advisor'),null);
  assert.match(toast,/הבקשה נשלחה/);
});

test('the app is locked only while the client\'s own advisor request is pending',()=>{
  const ctx=functions(['_approvalLocked']);
  assert.equal(ctx._approvalLocked({status:'pending',requested_by_client:true}),true);
  assert.equal(ctx._approvalLocked({status:'pending',requested_by_client:false}),false);
  assert.equal(ctx._approvalLocked({status:'active',requested_by_client:true}),false);
  assert.equal(ctx._approvalLocked(null),false);
});

test('statement upload is required only from an active self-signup client created after the cutoff',()=>{
  const ctx=functions(['_docsRequired'],{DOCS_CUTOFF:'2026-11-16'});
  assert.equal(ctx._docsRequired({status:'active',requested_by_client:true,created_at:'2026-11-20T10:00:00Z'}),true);
  assert.equal(ctx._docsRequired({status:'active',requested_by_client:true,created_at:'2026-05-01T10:00:00Z'}),false);
  assert.equal(ctx._docsRequired({status:'active',requested_by_client:false,created_at:'2026-11-20T10:00:00Z'}),false);
  assert.equal(ctx._docsRequired({status:'pending',requested_by_client:true,created_at:'2026-11-20T10:00:00Z'}),false);
  assert.equal(ctx._docsRequired(null),false);
});

test('the required statement months are the three full months before the start month',()=>{
  const ctx=functions(['_docsMonths','_docsMissing'],{DOCS_KINDS:[['bank','x'],['credit','y']]});
  assert.equal(JSON.stringify(ctx._docsMonths('2026-07-15T10:00:00')),JSON.stringify(['2026-04-01','2026-05-01','2026-06-01']));
  assert.equal(JSON.stringify(ctx._docsMonths('2026-01-10T10:00:00')),JSON.stringify(['2025-10-01','2025-11-01','2025-12-01']));
  assert.equal(JSON.stringify(ctx._docsMonths('2026-11-27T10:00:00')),JSON.stringify(['2026-08-01','2026-09-01','2026-10-01']));
  assert.equal(JSON.stringify(ctx._docsMonths('2026-11-28T10:00:00')),JSON.stringify(['2026-09-01','2026-10-01','2026-11-01']));
  assert.equal(JSON.stringify(ctx._docsMonths('2027-02-26T10:00:00')),JSON.stringify(['2026-12-01','2027-01-01','2027-02-01']));
  const months=['2026-04-01','2026-05-01','2026-06-01'];
  const bankOnly=months.map(period_month=>({kind:'bank',period_month}));
  assert.equal(ctx._docsMissing(bankOnly,months).length,3);
  assert.equal(ctx._docsMissing(bankOnly.concat(months.map(period_month=>({kind:'credit',period_month}))),months).length,0);
});

test('iPhone haptic overlays go on every button once, never on buttons holding inputs, and stop the forwarded click',()=>{
  const el=(extra={})=>({className:'',kids:[],attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v;},appendChild(c){this.kids.push(c);},addEventListener(n,f){this.listeners[n]=f;},closest:()=>null,querySelector(sel){return sel===':scope > .hx-ov'?(this.kids.find(c=>c.className==='hx-ov')||null):(this.holdsInput?{}:null);},...extra});
  const plain=el(),withInput=el({holdsInput:true}),already=el();
  already.kids.push({className:'hx-ov'});
  let observed=0;
  const document={body:{},createElement:()=>el(),querySelectorAll:()=>[plain,withInput,already]};
  const ctx=functions(['initIosHaptics'],{document,_iosHapticsOn:false,MutationObserver:class{observe(){observed++;}},requestAnimationFrame:fn=>fn()});
  ctx.initIosHaptics();
  ctx.initIosHaptics();
  assert.equal(observed,1);
  assert.equal(plain.kids.length,1);
  assert.equal(plain.kids[0].className,'hx-ov');
  assert.equal(plain.kids[0].attrs['aria-hidden'],'true');
  assert.equal(plain.kids[0].kids[0].attrs.switch,'');
  assert.equal(withInput.kids.length,0);
  assert.equal(already.kids.length,1);
  let stopped=false;
  plain.kids[0].kids[0].listeners.click({stopPropagation(){stopped=true;}});
  assert.equal(stopped,true);
});

test('the advisor link survives a lost local copy through the signup metadata, and is cleared once sent',async()=>{
  const ref='11111111-1111-1111-1111-111111111111';
  const calls=[];const updates=[];
  const ctx=functions(['_pendingAdvisorRef','_pendingInvite','_doRequestPendingAdvisor','_authRedirectUrl','_authSignupData'],{_INVITE_RE:/^x$/,
    _ADVISOR_REF_RE:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    _cloudUser:{id:'u',user_metadata:{advisor_ref:ref}},
    _sb:{rpc:async(n,a)=>{calls.push(a.p_advisor);return {data:'ok',error:null};},auth:{updateUser:async d=>{updates.push(JSON.stringify(d));return {};}}},
    _notifyAdvisorPush:()=>{},showToast:()=>{}
  });
  assert.equal(ctx._authRedirectUrl(),'https://davidtheking28-oss.github.io/budget-app/?advisor='+ref);
  assert.equal(JSON.stringify(ctx._authSignupData()),JSON.stringify({advisor_ref:ref}));
  await ctx._doRequestPendingAdvisor();
  assert.deepEqual(calls,[ref]);
  assert.deepEqual(updates,[JSON.stringify({data:{advisor_ref:null,invite_ref:null}})]);
});

test('without an invite the sign-in redirect stays plain and no signup metadata is sent',()=>{
  const ctx=functions(['_pendingAdvisorRef','_pendingInvite','_authRedirectUrl','_authSignupData'],{_INVITE_RE:/^x$/,_ADVISOR_REF_RE:/^x$/,_cloudUser:null});
  assert.equal(ctx._authRedirectUrl(),'https://davidtheking28-oss.github.io/budget-app/');
  assert.equal(JSON.stringify(ctx._authSignupData()),'{}');
});

test('the tasks badge counts only unseen, open advisor items and upcoming meetings',()=>{
  const future=new Date(Date.now()+86400000).toISOString();
  const past=new Date(Date.now()-86400000).toISOString();
  const localStorage=storage({budget_advisor_seen:JSON.stringify(['t2','m2'])});
  const ctx=functions(['_advisorSeenSet','_upcomingAdvisorMeetings','_unseenAdvisorCount'],{
    localStorage,
    _advisorTasks:[{id:'t1',done:false},{id:'t2',done:false},{id:'t3',done:true}],
    _advisorMeetings:[{id:'m1',scheduled_at:future,status:'pending'},{id:'m2',scheduled_at:future,status:'pending'},{id:'m3',scheduled_at:past,status:'pending'},{id:'m4',scheduled_at:future,status:'declined'}]
  });
  assert.equal(ctx._unseenAdvisorCount(),2);
});


function syncedFixedContext() {
  const ctx=vm.createContext({Date,JSON,Map,Set,Math,Number,parseFloat,transactions:[],fixedExpenses:[],insurances:[],userSettings:{},FIXED_CATS:['חשמל','ביטוחים','החזר הלוואות + חיוב קבוע'],FIXED_AUTO:{'ביטוחים':()=>300,'החזר הלוואות + חיוב קבוע':()=>900},_syncMeta:{del:{tx:{}}},mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0')});
  vm.runInContext(html.split('\n').find(line=>line.startsWith('function getEffectiveFixedCats()')),ctx);
  vm.runInContext(html.slice(html.indexOf('function _fxRow('),html.indexOf('function _fxRefreshTotal(')),ctx);
  for(const name of ['_savingCats','_isSavingCat','_fundPostsTx'])vm.runInContext(html.match(new RegExp('function '+name+'\\([^]*?\\n?\\}'))[0],ctx);
  ctx._curMonthKey=()=> '2026-11';
  return ctx;
}

test('synced fixed categories and amounts are available in client cash flow',()=>{
  const ctx=syncedFixedContext();ctx.fixedExpenses=[{id:'משכנתא',amount:3000,linkedSource:'mapping'},{id:'הוצאות שנתיות (חלק חודשי)',amount:120,linkedSource:'mapping'},{id:'ביטוחים',amount:450,linkedSource:'mapping'}];
  assert.ok(ctx.getEffectiveFixedCats().includes('משכנתא'));assert.ok(ctx.getEffectiveFixedCats().includes('הוצאות שנתיות (חלק חודשי)'));assert.equal(ctx._fxMonthly('ביטוחים'),450);
});

test('synced fixed amounts materialize once and update the current client month',()=>{
  const ctx=syncedFixedContext();ctx.fixedExpenses=[{id:'חשמל',amount:420,linkedSource:'mapping'}];ctx._fxApply();
  const id='fx|2026-11|חשמל';assert.equal(ctx.transactions.find(t=>t.id===id).amount,420);
  ctx.fixedExpenses[0].amount=520;ctx._fxApply();assert.equal(ctx.transactions.find(t=>t.id===id).amount,520);assert.equal(ctx.transactions.filter(t=>t.id===id).length,1);
  ctx.fixedExpenses[0].amount=0;ctx._fxApply();assert.equal(ctx.transactions.some(t=>t.id===id),false);
});

test('synced insurance remains a mapped fixed row instead of creating another policy',()=>{
  const ctx=insuranceContext();ctx.fixedExpenses=[{id:'ביטוחים',amount:450,linkedSource:'mapping'}];ctx.insurances=[{id:'policy',monthly:300}];
  ctx._migrateInsuranceCats();assert.equal(ctx.insurances.length,1);assert.equal(ctx.fixedExpenses[0].amount,450);
});

test('a recorded fixed expense is not charged again by mapped materialization',()=>{
  const ctx=syncedFixedContext();ctx.fixedExpenses=[{id:'חשמל',amount:420,linkedSource:'mapping'}];ctx.transactions=[{id:'recorded',type:'expense',cat:'חשמל',amount:600,date:'2026-11-05'}];
  ctx._fxApply();assert.equal(ctx.transactions.filter(t=>t.cat==='חשמל').reduce((sum,t)=>sum+t.amount,0),600);
});


test('cloud category ids with loan, education and annual-expense punctuation remain stable',()=>{
  const ctx=functions(['_sanitizeIds']);const categories=['החזר הלוואות + חיוב קבוע','חינוך, חוגים וקייטנות','הוצאות שנתיות (חלק חודשי)'];
  const bundle={fixed_expenses:categories.map(id=>({id,amount:100})),transactions:categories.map(cat=>({id:'fx|2026-11|'+cat,cat,type:'expense',amount:100,date:'2026-11-01'}))};
  ctx._sanitizeIds(bundle);assert.deepEqual(bundle.fixed_expenses.map(row=>row.id),categories);assert.deepEqual(bundle.transactions.map(row=>row.id),categories.map(cat=>'fx|2026-11|'+cat));
});

test('linked mortgage survives legacy category migration unchanged',()=>{
  const ctx=insuranceContext();Object.assign(ctx,{FIXED_CATS:['דיור'],EXPENSE_CATS:[],_CAT_MIGRATE:{'משכנתא':'דיור'},subscriptions:[],userSettings:{}});
  ctx.fixedExpenses=[{id:'משכנתא',amount:3000,linkedSource:'mapping'}];ctx.budgets={'משכנתא':3000};
  vm.runInContext(html.match(/function _migrateCats\([^]*?\n\}/)[0],ctx);ctx._migrateCats();assert.equal(ctx.fixedExpenses[0].id,'משכנתא');assert.equal(ctx.budgets['משכנתא'],3000);assert.equal(ctx.budgets['דיור'],undefined);
});


test('advisor actual adjustments retain the generated fixed baseline',()=>{
  const ctx=syncedFixedContext();ctx.fixedExpenses=[{id:'חשמל',amount:420,linkedSource:'mapping'}];ctx._fxApply();ctx.transactions.push({id:'adjust',type:'expense',cat:'חשמל',amount:80,date:'2026-11-02',desc:'התאמת ביצוע (אשף תקציב)'});
  ctx._fxApply();assert.equal(ctx.transactions.filter(t=>t.cat==='חשמל').reduce((sum,t)=>sum+t.amount,0),500);
});


test('re-reading unchanged linked categories does not schedule another normalization write',()=>{
  const ctx=insuranceContext();Object.assign(ctx,{FIXED_CATS:['דיור'],EXPENSE_CATS:[],_CAT_MIGRATE:{'משכנתא':'דיור'},subscriptions:[],userSettings:{}});
  ctx.fixedExpenses=[{id:'משכנתא',amount:3000,linkedSource:'mapping'}];ctx.budgets={'משכנתא':3000};ctx.transactions=[{id:'recorded',type:'expense',cat:'משכנתא',amount:3000}];
  vm.runInContext(html.match(/function _migrateCats\([^]*?\n\}/)[0],ctx);assert.equal(ctx._migrateCats(),false);assert.equal(ctx._migrateCats(),false);
});

test('a fresh device keeps categories that exist only in the cloud settings when it migrates old names',()=>{
  const ctx=insuranceContext();Object.assign(ctx,{_activeMode:'business',EXPENSE_CATS_BUSINESS:['שיווק ופרסום'],FIXED_CATS:['חשמל'],FIXED_CATS_BUSINESS:['חשמל'],EXPENSE_CATS:[],_CAT_MIGRATE:{'תקשורת':'שונות','חינוך':'שונות'},subscriptions:[],userSettings:{}});
  ctx.transactions=[{type:'expense',cat:'תקשורת'},{type:'expense',cat:'חינוך'}];ctx.budgets={'תקשורת':300,'חינוך':100};
  vm.runInContext(html.match(/function _migrateCats\([^]*?\n\}/)[0],ctx);assert.equal(ctx._migrateCats({customCats:['תקשורת'],customFixedCats:['חינוך']}),false);assert.equal(ctx.transactions[0].cat,'תקשורת');assert.equal(ctx.transactions[1].cat,'חינוך');assert.equal(ctx.budgets['תקשורת'],300);
  assert.equal(ctx._migrateCats(),true);assert.equal(ctx.transactions[0].cat,'שונות');
});

test('recorded expenses in linked fixed categories appear under fixed cash flow',()=>{
  const ctx=vm.createContext({fixedExpenses:[{id:'חשמל',linkedSource:'mapping'}],getEffectiveFixedCats:()=>['חשמל']});vm.runInContext(html.split('\n').find(line=>line.startsWith('function isFixed(')),ctx);
  assert.equal(ctx.isFixed({type:'expense',cat:'חשמל'}),true);assert.equal(ctx.isFixed({type:'expense',cat:'מזון לבית'}),false);assert.equal(ctx.isFixed({type:'expense',cat:'חשמל',fixed:false}),false);
});


test('client variable and transaction category lists include synced custom categories without fixed duplicates',()=>{
  const ctx=functions(['_bizOrder','getEffectiveExpenseCats','getEffectiveCats'],{BIZ_TYPES:{},_activeMode:'personal',EXPENSE_CATS:['מזון לבית','שונות'],EXPENSE_CATS_BUSINESS:['שיווק ופרסום','אחר'],INCOME_CATS:['שכר','אחר'],INCOME_CATS_BUSINESS:['הכנסות ממכירות','אחר'],userSettings:{customCats:['לימוד אישי','חשמל','לימוד אישי']},budgets:{'תחזוקת אתר':300,'משכנתא':3000},transactions:[{type:'expense',cat:'טיול עבודה'}],getEffectiveFixedCats:()=>['חשמל','משכנתא','אחזקת ציוד']});
  const variable=Array.from(ctx.getEffectiveExpenseCats());assert.ok(variable.includes('תחזוקת אתר'));assert.ok(variable.includes('טיול עבודה'));assert.ok(!variable.includes('חשמל'));assert.equal(new Set(variable).size,variable.length);
  assert.ok(ctx.getEffectiveCats('expense').includes('משכנתא'));assert.ok(ctx.getEffectiveCats('expense').includes('אחזקת ציוד'));
  ctx._activeMode='business';assert.ok(ctx.getEffectiveExpenseCats().includes('שיווק ופרסום'));assert.ok(!ctx.getEffectiveExpenseCats().includes('מזון לבית'));
});

test('business other and intentionally registered legacy names survive client migration',()=>{
  const ctx=insuranceContext();Object.assign(ctx,{_activeMode:'business',EXPENSE_CATS_BUSINESS:['שיווק ופרסום','אחר'],FIXED_CATS:['חשמל'],FIXED_CATS_BUSINESS:['חשמל'],EXPENSE_CATS:[],_CAT_MIGRATE:{'אחר':'שונות','חינוך':'שונות'},subscriptions:[],userSettings:{customCats:['חינוך']}});
  ctx.transactions=[{type:'expense',cat:'אחר'},{type:'expense',cat:'חינוך'}];ctx.budgets={'אחר':300,'חינוך':100};
  vm.runInContext(html.match(/function _migrateCats\([^]*?\n\}/)[0],ctx);assert.equal(ctx._migrateCats(),false);assert.equal(ctx.transactions[0].cat,'אחר');assert.equal(ctx.transactions[1].cat,'חינוך');assert.equal(ctx.budgets['אחר'],300);
});


test('explicit custom fixed names do not get merged into legacy housing names',()=>{
 const ctx=insuranceContext();ctx.userSettings={customFixedCats:['משכנתא']};ctx.fixedExpenses=[{id:'משכנתא',amount:3000}];ctx._mergeFixedCatInto(['משכנתא'],'דיור');assert.equal(ctx.fixedExpenses[0].id,'משכנתא');
});


test('advisor tasks from an earlier signed-in client cannot overwrite the current account',async()=>{
 const pending=[];const sb={from:()=>{const query={select:()=>query,eq:()=>query,order:()=>new Promise(resolve=>pending.push(resolve))};return query;},rpc:()=>new Promise(resolve=>pending.push(resolve))};
 const ctx=functions(['_loadAdvisorTasks'],{_sb:sb,_cloudUser:{id:'first'},_advisorLink:{status:'active',advisor_id:'advisor'},_advisorTasks:[],_advisorMeetings:[],_advisorTasksError:false,_advisorTaskRequest:0,_advisorTaskPending:new Set()});
 const read=ctx._loadAdvisorTasks();ctx._cloudUser={id:'second'};pending[0]({data:[{id:'private-first-client'}]});pending[1]({data:[]});await read;assert.equal(ctx._advisorTasks.length,0);
});

test('rapid client task toggles send one update until the first one finishes',async()=>{
 const pending=[];const task={id:'task',done:false};const ctx=functions(['toggleAdvisorTask'],{_advisorTasks:[task],_cloudUser:{id:'client'},_advisorLink:{status:'active',advisor_id:'advisor'},_advisorTaskRequest:0,_advisorTaskPending:new Set(),renderTasksPage:()=>{},showToast:()=>{},_sb:{rpc:()=>new Promise(resolve=>pending.push(resolve))}});
 const first=ctx.toggleAdvisorTask('task',true);const second=ctx.toggleAdvisorTask('task',false);assert.equal(pending.length,1);pending[0]({data:true});await Promise.all([first,second]);assert.equal(task.done,true);assert.equal(task.done_by,'client');
});

test('client task update failure restores the open state and allows retry',async()=>{
 let fail=true;const task={id:'task',done:false};const ctx=functions(['toggleAdvisorTask'],{_advisorTasks:[task],_cloudUser:{id:'client'},_advisorLink:{status:'active',advisor_id:'advisor'},_advisorTaskRequest:0,_advisorTaskPending:new Set(),renderTasksPage:()=>{},showToast:()=>{},_sb:{rpc:async()=>{if(fail)throw Error('offline');return{data:true};}}});
 await ctx.toggleAdvisorTask('task',true);assert.equal(task.done,false);assert.equal(ctx._advisorTaskPending.size,0);fail=false;await ctx.toggleAdvisorTask('task',true);assert.equal(task.done,true);assert.equal(task.done_by,'client');
});


test('installed app back closes the top nested sheet rather than its parent',()=>{
  let onBack;const closed=[];const sheets=new Set(['addTxSheet','moveCatSheet']);
  const ctx=functions(['initBackButton'],{window:{matchMedia:()=>({matches:true}),addEventListener:(name,fn)=>{if(name==='popstate')onBack=fn;}},navigator:{standalone:true},history:{pushState:()=>{}},_openSheets:sheets,document:{getElementById:id=>({id}),querySelector:s=>s.startsWith('#confirmOverlay')?null:{id:'addTxSheet'}},closeSheet:id=>{closed.push(id);sheets.delete(id);},closeMonthSheet:()=>{}});
  ctx.initBackButton();onBack();assert.deepEqual(closed,['moveCatSheet']);assert.equal(sheets.has('addTxSheet'),true);
  onBack();assert.deepEqual(closed,['moveCatSheet','addTxSheet']);
});

test('installed app back still closes the month picker when no sheet is open',()=>{
  let onBack;let closed=false;
  const ctx=functions(['initBackButton'],{window:{matchMedia:()=>({matches:true}),addEventListener:(name,fn)=>{if(name==='popstate')onBack=fn;}},navigator:{standalone:true},history:{pushState:()=>{}},_openSheets:new Set(),document:{querySelector:s=>s.startsWith('#confirmOverlay')?null:{id:'monthSheetOverlay'}},closeMonthSheet:()=>{closed=true;}});
  ctx.initBackButton();onBack();assert.equal(closed,true);
});


test('resume lock restores pre-existing inert and accessibility states',()=>{
  const element = initial => {
    const attrs = new Map(Object.entries(initial));
    return { tagName:'MAIN', getAttribute:key=>attrs.has(key)?attrs.get(key):null, hasAttribute:key=>attrs.has(key), setAttribute:(key,value)=>attrs.set(key,value), removeAttribute:key=>attrs.delete(key) };
  };
  const background=element({inert:'','aria-hidden':'true'});
  const dialog=element({});const overlay=element({});
  const ctx=vm.createContext({_wasHidden:null,getEl:()=>overlay,document:{body:{children:[background,dialog,overlay]}}});
  vm.runInContext(html.match(/  function hideBehind\(on\)\{[^]*?\n  \}/)[0],ctx);
  ctx.hideBehind(true);assert.equal(dialog.hasAttribute('inert'),true);
  ctx.hideBehind(false);assert.equal(background.hasAttribute('inert'),true);assert.equal(background.getAttribute('aria-hidden'),'true');
  assert.equal(dialog.hasAttribute('inert'),false);assert.equal(dialog.getAttribute('aria-hidden'),null);
});


test('summary figures keep savings out of expenses and split fixed from variable',()=>{
  const tx=[
    {type:'income',cat:'שכר',amount:10000},
    {type:'expense',cat:'דיור',amount:3000,fixed:true},
    {type:'expense',cat:'מזון לבית',amount:1200,fixed:false},
    {type:'saving',cat:'הוראת קבע לחסכון',amount:500,fixed:true}
  ];
  const ctx=functions(['_sumFigures','_sumFlowOf'],{
    currentYear:2026,currentMonth:10,getMonthTx:()=>tx,isFixed:t=>t.fixed,
    _incomeSourcesFor:()=>[{amount:'11000'}],monthlyIncomeFor:()=>10000,
    mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0'),_savingCatsFor:()=>['הוראת קבע לחסכון'],_fundPostsTx:()=>true,_fixedCatsFor:()=>['דיור','הוראת קבע לחסכון'],
    _fxFor:c=>c==='דיור'?3500:1000,getEffectiveExpenseCats:()=>['מזון לבית','פארם'],_varCatsFor:()=>['מזון לבית','פארם'],_budgetsFor:()=>({'מזון לבית':1500})
  });
  const f=ctx._sumFigures();
  assert.equal(f.planInc,11000);assert.equal(f.planExp,5000);
  assert.equal(f.actInc,10000);assert.equal(f.actExp,4200);
  assert.equal(f.plan.sav,1000);assert.equal(f.actual.sav,500);
  const plan=ctx._sumFlowOf(f.plan),actual=ctx._sumFlowOf(f.actual);
  assert.equal(plan.flowNoSav,6000);assert.equal(plan.flow,5000);
  assert.equal(actual.flowNoSav,5800);assert.equal(actual.flow,5300);
});
test('yearly summary adds the months up to the cutoff and merges categories',()=>{
  const tx=[{type:'income',cat:'שכר',amount:10000},{type:'expense',cat:'דיור',amount:3000,fixed:true},{type:'expense',cat:'מזון לבית',amount:1200,fixed:false}];
  const ctx=functions(['_sumFigures','_sumAddCats','_sumAddSide','_sumFiguresYear'],{
    currentYear:2026,currentMonth:10,transactions:[{date:'2026-01-05'}],getMonthTx:()=>tx,isFixed:t=>t.fixed,
    _incomeSourcesFor:()=>[{amount:'11000'}],monthlyIncomeFor:()=>10000,
    mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0'),_savingCatsFor:()=>[],_fundPostsTx:()=>true,_fixedCatsFor:()=>['דיור'],
    _fxFor:()=>3500,getEffectiveExpenseCats:()=>['מזון לבית'],_varCatsFor:()=>['מזון לבית'],_budgetsFor:()=>({'מזון לבית':1500})
  });
  const y=ctx._sumFiguresYear(2026,2);
  assert.equal(y.planInc,33000);assert.equal(y.planExp,15000);
  assert.equal(y.actInc,30000);assert.equal(y.actExp,12600);
  assert.equal(y.actual.fixedCats.find(c=>c.label==='דיור').value,9000);
  assert.equal(y.plan.varCats.length,1);
});
const joinSide=(inc,fixed,sav=0,fixedCats=[])=>({inc,fixed,vari:0,sav,fixedCats,varCats:[]});
test('the flow table passes what is left in the business home and counts it once',()=>{
  const ctx=functions(['_sumJoinMonth','_sumFlowOf']);
  const work={plan:joinSide(11000,1155,600),actual:joinSide(9860,655,600)};
  const j=ctx._sumJoinMonth({plan:joinSide(9245,3205),actual:joinSide(0,2691)},work,[{name:'הכנסה',amount:9245}],[]);
  assert.deepEqual({...j.plan},{workInc:11000,workExp:1155,workSav:600,transfer:9245,otherInc:0,homeExp:3205,homeSav:0,left:0,end:6040});
  assert.equal(j.actual.transfer,8605);assert.equal(j.actual.end,5914);
});
test('the flow table keeps other home income, a fixed salary and a business loss balanced',()=>{
  const ctx=functions(['_sumJoinMonth','_sumFlowOf']);
  const salary=joinSide(30000,8000,0,[{label:'משכורת לחשבון הבית',value:8000}]);
  const paid=ctx._sumJoinMonth({plan:joinSide(13000,4000),actual:joinSide(13000,4000)},{plan:salary,actual:salary},[{name:'משכורת מהעסק',amount:8000,fromBusiness:true},{name:'שכר',amount:5000}],[{desc:'משכורת מהעסק',amount:8000},{desc:'שכר',amount:5000}]);
  for(const side of [paid.plan,paid.actual])assert.deepEqual([side.workExp,side.transfer,side.otherInc,side.left,side.end],[0,8000,5000,22000,31000]);
  const loss=joinSide(1000,3000);
  const lost=ctx._sumJoinMonth({plan:joinSide(5000,3205),actual:joinSide(5000,3205)},{plan:loss,actual:loss},[{name:'שכר',amount:5000}],[{desc:'שכר',amount:5000}]);
  assert.deepEqual([lost.plan.transfer,lost.plan.otherInc,lost.plan.left,lost.plan.end],[0,5000,-2000,-205]);
});
test('a marked income that has not arrived yet is not counted as moved home',()=>{
  const ctx=functions(['_sumJoinMonth','_sumFlowOf']);
  const work={plan:joinSide(11000,500),actual:joinSide(11000,500)};
  const j=ctx._sumJoinMonth({plan:joinSide(3000,0),actual:joinSide(0,0)},work,[{name:'משיכה',amount:3000,ofBusiness:true}],[]);
  assert.deepEqual([j.plan.transfer,j.actual.transfer,j.actual.left,j.actual.end,j.unmarked],[3000,0,10500,10500,false]);
  assert.equal(ctx._sumJoinMonth({plan:joinSide(5000,0),actual:joinSide(5000,0)},work,[{name:'שכר',amount:5000}],[]).unmarked,true);
});
test('switching modes waits for the upload of the old mode to finish',async()=>{
  const {ctx}=switchContext({});
  let done;
  ctx._doCloudSave=()=>new Promise(r=>{done=r;});
  ctx._syncPending=true;
  ctx.switchMode('business');
  assert.equal(ctx._activeMode,'personal');
  done();
  await new Promise(r=>setImmediate(r));
  assert.equal(ctx._activeMode,'business');
});
test('reading the business budget restores the personal data even after an error',()=>{
  const ctx=functions(['_withSide'],{_rollPlan:()=>false,_dueIncome:()=>[]});
  vm.runInContext("var _activeMode='personal',transactions=['p'],budgets={p:1},fixedExpenses=['p'],loans=['p'],payments=['p'],subscriptions=['p'],insurances=['p'],userSettings={name:'p'}",ctx);
  const seen=ctx._withSide('business',{transactions:['b'],settings:{name:'b'}},()=>[ctx._activeMode,ctx.transactions[0],ctx.userSettings.name]);
  assert.deepEqual([...seen],['business','b','b']);
  assert.throws(()=>ctx._withSide('business',{},()=>{throw new Error('x');}));
  assert.deepEqual([ctx._activeMode,ctx.transactions[0],ctx.budgets.p,ctx.fixedExpenses[0],ctx.loans[0],ctx.payments[0],ctx.subscriptions[0],ctx.insurances[0],ctx.userSettings.name],['personal','p',1,'p','p','p','p','p','p']);
});
test('the kept copy of the other side asks for a redraw only when it changed',()=>{
  const ctx=functions(['_keepSide','_keepSides'],{_sideCloud:{},_activeMode:'personal',Object});
  assert.equal(ctx._keepSides('u',{transactions:[]}),false);
  assert.equal(ctx._keepSides('u',{transactions:[],business:{a:1}}),true);
  assert.equal(ctx._keepSides('u',{transactions:[],business:{a:1}}),false);
  ctx._activeMode='business';
  assert.equal(ctx._keepSides('u',{transactions:[],business:{a:2}}),false);
  assert.equal(ctx._keepSides('u',{transactions:['x'],business:{a:2}}),true);
});
test('the flow table reads the same from the home side and from the business side',()=>{
  const side=(inc,fixed)=>({plan:joinSide(inc,fixed),actual:joinSide(inc,fixed)});
  const run=mode=>{
    const ctx=functions(['_sumJoined','_sumJoinMonth','_sumFlowOf','_withSide','mk'],{_rollPlan:()=>false,_dueIncome:()=>[],currentYear:2026,currentMonth:11,
      _sumFigures:()=>null,_incomeSourcesFor:()=>null,getMonthTx:()=>null});
    vm.runInContext("var _activeMode,transactions=[],budgets={},fixedExpenses=[],loans=[],payments=[],subscriptions=[],insurances=[],userSettings={}",ctx);
    const data={personal:{settings:{side:side(9245,3205),sources:[{name:'הכנסה',amount:9245,ofBusiness:true}]}},business:{settings:{side:side(11000,1155)}}};
    ctx._activeMode=mode;ctx.userSettings=data[mode].settings;
    ctx._otherSide=()=>data[mode==='personal'?'business':'personal'];
    ctx._sumFigures=()=>ctx.userSettings.side;
    ctx._incomeSourcesFor=()=>ctx.userSettings.sources;
    ctx.getMonthTx=()=>[];
    return JSON.stringify(ctx._sumJoined(false,11));
  };
  assert.equal(run('personal'),run('business'));
  assert.equal(JSON.parse(run('personal')).plan.end,9845-3205);
});
test('an income marked as coming from the business is counted once whatever its name and amount',()=>{
  const ctx=functions(['_sumJoinMonth','_sumFlowOf']);
  const work={plan:joinSide(11000,1155),actual:joinSide(11000,1155)};
  const home={plan:joinSide(12000,3000),actual:joinSide(12000,3000)};
  const j=ctx._sumJoinMonth(home,work,[{name:'משיכה',amount:7000,ofBusiness:true},{name:'שכר',amount:5000}],[{desc:'משיכה',amount:7000},{desc:'שכר',amount:5000}]);
  assert.deepEqual([j.plan.transfer,j.plan.otherInc,j.actual.transfer,j.actual.otherInc],[7000,5000,7000,5000]);
});
test('summary chart scale rounds the largest value up to a clean axis maximum',()=>{
  const ctx=functions(['_sumNiceMax'],{Math});
  assert.equal(ctx._sumNiceMax(0),100);
  assert.equal(ctx._sumNiceMax(14000),20000);
  assert.equal(ctx._sumNiceMax(2192),2500);
  assert.equal(ctx._sumNiceMax(100),100);
});


function appEntryContext(user=null){
 const calls=[];
 const ctx=functions(['_proceedToApp','_authGateResolve'],{_cloudUser:user,_dashboardStarted:false,_gateDone:false,_gateShown:false,_authGateTimer:1,clearTimeout:()=>{},hideSplash:()=>calls.push('splash'),showAuthScreen:()=>calls.push('auth'),showPage:name=>calls.push(name),_decideOnboarding:()=>calls.push('onboarding'),updateModeSwitcher:()=>calls.push('mode'),setTimeout:()=>0,animateHeroNums:()=>{},document:{getElementById:()=>({})}});
 return {ctx,calls};
}

test('signed-out startup does not build the hidden dashboard',()=>{
 const t=appEntryContext();t.ctx._authGateResolve(null);
 assert.equal(t.calls.includes('dashboard'),false);assert.equal(t.calls.includes('auth'),true);
});

test('entering the app builds the dashboard once and preserves later navigation',()=>{
 const t=appEntryContext({id:'cached-client'});t.ctx._proceedToApp();t.ctx._proceedToApp();
 assert.equal(t.calls.filter(call=>call==='dashboard').length,1);
 assert.equal(t.calls.includes('onboarding'),false);
});

test('local-only entry still initializes the dashboard and onboarding',()=>{
 const t=appEntryContext();t.ctx._proceedToApp();
 assert.equal(t.calls.includes('dashboard'),true);assert.equal(t.calls.includes('onboarding'),true);
});


function chartLoaderContext(){
 const scripts=[];const ctx=functions(['_ensureChartLibrary'],{_chartLibraryPromise:null,document:{createElement:()=>({remove(){this.removed=true;}}),head:{appendChild:script=>scripts.push(script)}}});
 return {ctx,scripts};
}

test('chart loading is deferred and concurrent requests share one download',async()=>{
 const t=chartLoaderContext();assert.equal(t.scripts.length,0);
 const first=t.ctx._ensureChartLibrary(),second=t.ctx._ensureChartLibrary();assert.equal(first,second);assert.equal(t.scripts.length,1);
 t.ctx.Chart=function Chart(){};t.scripts[0].onload();assert.equal(await first,t.ctx.Chart);
 await t.ctx._ensureChartLibrary();assert.equal(t.scripts.length,1);
});

test('failed chart downloads can be retried instead of leaving a rejected cache',async()=>{
 const t=chartLoaderContext();const failed=t.ctx._ensureChartLibrary();t.scripts[0].onerror();await assert.rejects(failed,/unavailable/);assert.equal(t.scripts[0].removed,true);
 const retry=t.ctx._ensureChartLibrary();assert.equal(t.scripts.length,2);t.ctx.Chart=function Chart(){};t.scripts[1].onload();assert.equal(await retry,t.ctx.Chart);
});


test('published configuration does not enable the local development entry path',()=>{
 let entered=0;const published=html.replaceAll('__SUPABASE_ANON__','test-published-key');
 const ctx=vm.createContext({_localAccountReady:true,localStorage:storage(),_sb:{},SUPA_ANON:'test-published-key',_gateDone:false,_authGateTimer:null,hideSplash:()=>{},showAuthScreen:()=>{},_proceedToApp:()=>{entered++;},setTimeout:()=>1,document:{getElementById:()=>null}});
 vm.runInContext(published.match(/function _initAuthGate\([^]*?\n\}/)[0],ctx);ctx._initAuthGate();
 assert.equal(entered,0);assert.equal(ctx._gateDone,false);assert.equal(ctx._authGateTimer,1);
});


test('bundled authentication SDK matches the pinned browser integrity signature',()=>{
 const match=html.match(/<script src="\.\/assets\/vendor\/supabase-2\.108\.2\.min\.js" integrity="([^"]+)"/);assert.ok(match);
 const code=fs.readFileSync(path.join(root,'assets/vendor/supabase-2.108.2.min.js'));
 const actual='sha384-'+require('node:crypto').createHash('sha384').update(code).digest('base64');assert.equal(actual,match[1]);
});

test('new offline worker cannot activate without the bundled authentication SDK',async()=>{
 const events={},items=new Map();let activated=false;const cache={add:async key=>{if(key.includes('/vendor/'))throw Error('network failed');items.set(key,{});},match:async key=>items.get(key),put:async(key,value)=>items.set(key,value)};
 const ctx={URL,Response,Promise,self:{location:{origin:'https://app.test'},addEventListener:(name,fn)=>{events[name]=fn;},skipWaiting:async()=>{activated=true;}},caches:{open:async()=>cache,match:async()=>undefined},fetch:()=>{throw Error('offline');},setTimeout,clearTimeout};
 vm.runInNewContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),ctx);let install;events.install({waitUntil:p=>{install=p;}});
 await assert.rejects(install,/Required offline asset/);assert.equal(activated,false);
});


test('missing SDK in a configured app waits for retry instead of entering development mode',()=>{
 let entered=0;const ctx=functions(['_initAuthGate'],{_localAccountReady:true,localStorage:storage(),_sb:null,SUPA_ANON:'published-key',_gateDone:false,_authGateTimer:null,hideSplash:()=>{},showAuthScreen:()=>{},_proceedToApp:()=>{entered++;},setTimeout:()=>1,document:{getElementById:()=>null}});
 ctx._initAuthGate();assert.equal(entered,0);assert.equal(ctx._gateDone,false);assert.equal(ctx._authGateTimer,1);
});

test('cached users keep local access when the SDK is temporarily unavailable',()=>{
 let entered=0;const ctx=functions(['_initAuthGate'],{_localAccountReady:true,localStorage:storage({'sb-local-auth-token':JSON.stringify({user:{id:'cached-client'}})}),_sb:null,SUPA_ANON:'published-key',_cloudUser:null,_gateDone:false,_authGateTimer:null,hideSplash:()=>{},showAuthScreen:()=>{},_proceedToApp:()=>{entered++;},_loadAdvisorStatus:async()=>{},_applyAdvisorGate:()=>{},_loadMeetingAlerts:()=>{},_hasRealData:()=>true,setTimeout:()=>1,document:{getElementById:()=>null}});
 ctx._initAuthGate();assert.equal(entered,1);assert.equal(ctx._cloudUser.id,'cached-client');assert.equal(ctx._gateDone,true);
});
test('cash flow expansion restores keyboard focus without changing the scroll position',()=>{
  const key='fx:insurance',id='exp-toggle-'+encodeURIComponent(key);
  const main={scrollTop:240};let focusOptions;
  const ctx=functions(['toggleExpGroup'],{
    _expOpenGroups:new Set(),
    document:{activeElement:{id},getElementById:value=>value==='main-content'?main:value===id?{focus:options=>{focusOptions=options;}}:null},
    renderTxPage:()=>{main.scrollTop=0;},
  });
  ctx.toggleExpGroup(key);
  assert.equal(ctx._expOpenGroups.has(key),true);
  assert.equal(main.scrollTop,240);
  assert.equal(focusOptions.preventScroll,true);
  ctx.toggleExpGroup(key);
  assert.equal(ctx._expOpenGroups.has(key),false);
  assert.equal(main.scrollTop,240);
});
test('advisor budget settings without a profile name are applied and refresh the client',async()=>{
  const cloudRow={updated_at:'2026-11-04T08:00:00Z',sync_meta:{},settings:{customCats:['תקציב מותאם'],incomeSources:[{name:'שכר',amount:4000}]}};
  const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:cloudRow,error:null})};let refreshes=0;
  const ctx=functions(['_settingsBase','_saveSettingsBase','_mergeList3','_mergeSettings3','_loadFromCloud'],{_cloudLoadFailed(){},_advisorAssets:[],_advisorOverdraft:{balance:0},_advisorMortgage:null,localStorage:storage({budget_local_owner:'u1'}),_cloudUser:{id:'u1'},_sb:{from:()=>query},_localAccountReady:true,_getDataUserId:()=>'u1',_activeMode:'personal',_modeKey:k=>k,_syncMeta:{},_mergeMeta:a=>a,_buildMerged:()=>({}),_applyMerged:()=>false,userSettings:{},_seedIncomeHistory:()=>{},_syncCurrentIncome:()=>{},refreshAll:()=>{refreshes++;},_decideOnboarding:()=>{},_syncPlan:()=>false,_mergePlanHistory:()=>undefined,_syncPending:false,_setSyncState:()=>{},renderCloudSection:()=>{},scheduleCloudSave:()=>{},_householdOwner:null,_doCloudSave:async()=>{},_DEBUG:false});
  await ctx._loadFromCloud(true);
  assert.deepEqual(Array.from(ctx.userSettings.customCats||[]),['תקציב מותאם']);
  assert.equal(ctx.userSettings.incomeSources[0].amount,4000);
  assert.equal(refreshes,1);
});
test('automatic budget refresh coalesces duplicate reads and allows a new mode to refresh',async()=>{
  const resolvers=[];let reads=0;
  const ctx=functions(['_refreshCloudBudget'],{navigator:{onLine:true},document:{hidden:false},_cloudUser:{id:'u1'},_sb:{},_localAccountReady:true,_getDataUserId:()=>'u1',_activeMode:'personal',_cloudBudgetRefresh:null,_loadFromCloud:()=>{reads++;return new Promise(resolve=>resolvers.push(resolve));}});
  const first=ctx._refreshCloudBudget();
  assert.equal(ctx._refreshCloudBudget(),first);
  assert.equal(reads,1);
  ctx._activeMode='business';
  const second=ctx._refreshCloudBudget();
  assert.equal(reads,2);
  resolvers[0]();await first;
  assert.equal(ctx._refreshCloudBudget(),second);
  resolvers[1]();await second;
  assert.equal(ctx._cloudBudgetRefresh,null);
});
test('automatic budget refresh stays idle while hidden, offline or signed out',async()=>{
  let reads=0;
  const ctx=functions(['_refreshCloudBudget'],{navigator:{onLine:false},document:{hidden:false},_cloudUser:{id:'u1'},_sb:{},_localAccountReady:true,_cloudBudgetRefresh:null,_loadFromCloud:async()=>{reads++;}});
  await ctx._refreshCloudBudget();ctx.navigator.onLine=true;ctx.document.hidden=true;
  await ctx._refreshCloudBudget();ctx.document.hidden=false;ctx._cloudUser=null;
  await ctx._refreshCloudBudget();
  assert.equal(reads,0);
});
test('budget subscription refreshes on reconnection and external advisor updates',()=>{
  let changed,status,reads=0,toasts=0;const filters=[];
  const channel={on:(_event,filter,callback)=>{filters.push(filter);changed=callback;return channel;},subscribe:callback=>{status=callback;return channel;}};
  const ctx=functions(['_subscribeHousehold'],{_sb:{channel:()=>channel},_getDataUserId:()=>'client',_realtimeChannel:null,_cloudUser:{id:'client'},_cloudHousehold:null,_refreshCloudBudget:()=>{reads++;},showToast:()=>{toasts++;}});
  ctx._subscribeHousehold();
  assert.equal(filters[0].filter,'user_id=eq.client');
  status('SUBSCRIBED');assert.equal(reads,1);
  changed({new:{updated_by:'advisor'}});assert.equal(reads,2);assert.equal(toasts,1);
  changed({new:{updated_by:'client'}});assert.equal(reads,2);
});
test('income summaries match names with surrounding spaces without counting the plan again',()=>{
  const now=new Date();
  const ctx=functions(['monthlyIncomeFor'],{getMonthTx:()=>[{type:'income',desc:' DJ ',amount:500}],_incomeSourcesFor:()=>[{name:'dj',amount:1000}]});
  assert.equal(ctx.monthlyIncomeFor(now.getFullYear(),now.getMonth()),500);
});
test('automatic income posting recognizes normalized names and never posts duplicate source names twice',()=>{
  const now=new Date();const key=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');let saves=0;
  const ctx=functions(['_pendingIncomeSources','_incomeTxId','_incomeSettled','_incomePosted','_dueIncome','checkRecurringIncome'],{_syncMeta:{del:{tx:{}}},daysInMonth:()=>31,currentYear:now.getFullYear(),currentMonth:now.getMonth(),mk:()=>key,_modeKey:k=>k,userSettings:{incomeSources:[{name:'שכר',amount:1000,day:1},{name:' שכר ',amount:1000,day:1}]},transactions:[],localISO:()=>key+'-01',saveData:()=>{saves++;},refreshAll:()=>{},showUndoToast:()=>{},esc:s=>s});
  ctx.checkRecurringIncome();assert.equal(ctx.transactions.length,1);assert.equal(saves,1);
  saves=0;ctx.transactions=[{id:1,type:'income',desc:' שכר ',amount:1000,date:key+'-01'}];ctx.localStorage=storage();
  ctx.checkRecurringIncome();assert.equal(ctx.transactions.length,1);assert.equal(saves,0);
});

function clientTaskContext(rpc) {
  const fields = Object.fromEntries(['clientTaskForm','clientTaskTitle','clientTaskDue','clientTaskSubmit','clientTaskError','clientTaskComposer'].map(id => [id,{value:'',hidden:true,disabled:false,setAttribute(){},removeAttribute(){},focus(){}}]));
  fields.clientTaskTitle.value=' לבדוק דמי ניהול ';
  fields.clientTaskDue.value='2026-12-01';
  fields.clientTaskForm.reset=()=>{fields.clientTaskTitle.value='';fields.clientTaskDue.value='';};
  const ctx=functions(['addClientTask'],{crypto:{randomUUID:()=> 'request-id'},document:{getElementById:id=>fields[id],querySelector:()=>null},_clientTaskSaving:false,_clientTaskDraft:null,_advisorTaskRequest:0,_advisorTasks:[],_cloudUser:{id:'client'},_advisorLink:{advisor_id:'advisor',status:'active'},_sb:{rpc},_advisorSeenSet:()=>new Set(),renderTasksPage(){},showToast(){}});
  return {ctx,fields};
}

test('client creates a task for the active advisor and clears the form only after success',async()=>{
  let payload;
  const {ctx,fields}=clientTaskContext(async(name,p)=>{assert.equal(name,'add_client_task');payload=p;return {data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor',title:p.p_title,done:false}};});
  await ctx.addClientTask();
  assert.equal(payload.p_title,'לבדוק דמי ניהול');assert.equal(payload.p_due_date,'2026-12-01');assert.equal(ctx._advisorTasks.length,1);assert.equal(fields.clientTaskTitle.value,'');assert.equal(ctx._clientTaskSaving,false);
});

test('client task retry reuses the request identity and preserves the draft after a failed save',async()=>{
  const ids=[];
  const {ctx,fields}=clientTaskContext(async(_name,p)=>{ids.push(p.p_request_id);return ids.length===1?{error:{message:'lost response'}}:{data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor',title:p.p_title}};});
  await ctx.addClientTask();assert.equal(fields.clientTaskError.hidden,false);assert.equal(fields.clientTaskTitle.value,' לבדוק דמי ניהול ');assert.equal(fields.clientTaskSubmit.disabled,false);assert.equal(ctx._advisorTasks.length,0);
  await ctx.addClientTask();assert.equal(ids[0],ids[1]);assert.equal(ctx._advisorTasks.length,1);
});

test('client task creation rejects an empty title and ignores double submission',async()=>{
  let calls=0,complete;
  const {ctx,fields}=clientTaskContext((_name,p)=>{calls++;return new Promise(resolve=>{complete=()=>resolve({data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor'}});});});
  fields.clientTaskTitle.value='  ';await ctx.addClientTask();assert.equal(calls,0);
  fields.clientTaskTitle.value='משימה';const pending=ctx.addClientTask();await ctx.addClientTask();assert.equal(calls,1);assert.equal(fields.clientTaskSubmit.disabled,true);complete();await pending;
});

test('a late task creation response does not add a task to another account',async()=>{
  let complete;
  const {ctx,fields}=clientTaskContext((_name,p)=>new Promise(resolve=>{complete=()=>resolve({data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor'}});}));
  const pending=ctx.addClientTask();ctx._cloudUser={id:'other-client'};fields.clientTaskTitle.value='טיוטה אחרת';complete();await pending;
  assert.equal(ctx._advisorTasks.length,0);assert.equal(fields.clientTaskTitle.value,'טיוטה אחרת');
});

test('client task creation requires an active advisor connection',async()=>{
  let calls=0;const {ctx}=clientTaskContext(async()=>{calls++;});ctx._advisorLink.status='pending';await ctx.addClientTask();assert.equal(calls,0);
});

test('meeting booking dates use Israel working days and skip elapsed final starts',()=>{
  const ctx=functions(['_clientMeetingClock','_clientMeetingDefaultDate']);
  assert.equal(ctx._clientMeetingDefaultDate(new Date('2026-11-06T10:00:00Z')),'2026-11-06');
  assert.equal(ctx._clientMeetingDefaultDate(new Date('2026-11-06T12:00:00Z')),'2026-11-08');
  assert.equal(ctx._clientMeetingDefaultDate(new Date('2026-11-07T08:00:00Z')),'2026-11-08');
  assert.equal(ctx._clientMeetingDefaultDate(new Date('2026-11-05T15:00:00Z')),'2026-11-06');
  assert.equal(ctx._clientMeetingClock(new Date('2027-07-04T05:30:00Z')).minutes,510);
});

function clientMeetingContext(rpc) {
  const startsAt='2030-01-06T07:00:00+00:00';
  const fields=Object.fromEntries(['clientMeetingForm','clientMeetingDate','clientMeetingSlot','clientMeetingSubmit','clientMeetingError','clientMeetingComposer','clientMeetingSlotsStatus','clientMeetingRetry'].map(id=>[id,{value:'',hidden:true,disabled:false,setAttribute(){},removeAttribute(){},focus(){}}]));
  fields.clientMeetingDate.value='2030-01-06';fields.clientMeetingSlot.value=startsAt;
  fields.clientMeetingForm.reset=()=>{fields.clientMeetingSlot.value='';};
  const ctx=functions(['requestClientMeeting'],{crypto:{randomUUID:()=> 'meeting-request-id'},document:{getElementById:id=>fields[id],querySelector:()=>null},_clientMeetingSaving:false,_clientMeetingDraft:null,_clientMeetingSlots:[{starts_at:startsAt,label:'09:00–10:00'}],_advisorTaskRequest:0,_advisorMeetings:[],_cloudUser:{id:'client'},_advisorLink:{advisor_id:'advisor',status:'active'},_sb:{rpc},_advisorSeenSet:()=>new Set(),renderTasksPage(){},showToast(){},loadClientMeetingSlots(){ctx.reloaded=true;}});
  return {ctx,fields,startsAt};
}

test('a client meeting request remains pending for advisor approval',async()=>{
  const {ctx,fields,startsAt}=clientMeetingContext(async(name,p)=>{assert.equal(name,'request_client_meeting');assert.equal(p.p_notes,null);return {data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor',scheduled_at:p.p_starts_at,status:'pending',requested_by_client:true}};});
  await ctx.requestClientMeeting();assert.equal(ctx._advisorMeetings.length,1);assert.equal(ctx._advisorMeetings[0].status,'pending');assert.equal(ctx._advisorMeetings[0].scheduled_at,startsAt);
});

test('meeting request retries reuse their identity and keep the draft after a failed save',async()=>{
  const ids=[];const {ctx,fields}=clientMeetingContext(async(_name,p)=>{ids.push(p.p_request_id);return ids.length===1?{error:{code:'network'}}:{data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor',scheduled_at:p.p_starts_at,status:'pending',requested_by_client:true}};});
  await ctx.requestClientMeeting();assert.equal(fields.clientMeetingError.hidden,false);assert.equal(ctx._advisorMeetings.length,0);
  await ctx.requestClientMeeting();assert.equal(ids[0],ids[1]);assert.equal(ctx._advisorMeetings.length,1);
});

test('a meeting slot conflict refreshes availability after a taken slot',async()=>{
  const {ctx,fields}=clientMeetingContext(async()=>({error:{code:'23P01'}}));await ctx.requestClientMeeting();assert.equal(ctx.reloaded,true);assert.equal(ctx._advisorMeetings.length,0);
});

test('client meeting creation ignores double clicks and late responses for another account',async()=>{
  let complete,calls=0;const {ctx}=clientMeetingContext((_name,p)=>{calls++;return new Promise(resolve=>{complete=()=>resolve({data:{id:p.p_request_id,client_id:'client',advisor_id:'advisor',scheduled_at:p.p_starts_at,status:'pending',requested_by_client:true}});});});
  const pending=ctx.requestClientMeeting();await ctx.requestClientMeeting();assert.equal(calls,1);ctx._cloudUser={id:'other'};complete();await pending;assert.equal(ctx._advisorMeetings.length,0);
});

test('a client cannot choose a meeting time not returned in the available slots',async()=>{
  let calls=0;const {ctx,fields}=clientMeetingContext(async()=>{calls++;});fields.clientMeetingSlot.value='2030-01-06T04:00:00Z';await ctx.requestClientMeeting();assert.equal(calls,0);assert.equal(fields.clientMeetingError.hidden,false);
});

test('client-requested pending meetings never show the client an approval button',()=>{
  const element={innerHTML:''};const ctx=functions(['_renderMeetingAlerts'],{document:{getElementById:()=>element},localISO:()=> '2030-01-06',esc:s=>s,_meetingReminderDismissed:()=>false});
  ctx._renderMeetingAlerts([{id:'m',scheduled_at:'2030-01-06T07:00:00Z',status:'pending',requested_by_client:true}]);assert.equal(element.innerHTML,'');
  ctx._renderMeetingAlerts([{id:'m',scheduled_at:'2030-01-06T07:00:00Z',status:'pending',requested_by_client:false}]);assert.match(element.innerHTML,/אשר/);
});

function applePayContext(rows,over={}) {
  const log=[];
  const query={select(){return query;},eq(){return query;},order(){return query;},limit(){return Promise.resolve({data:rows,error:null});},delete(){return {in(_c,ids){return {eq(){log.push('delete:'+ids.join(','));return Promise.resolve({error:null});}};}};}};
  const ctx=functions(['pullIncomingExpenses'],{_localSaveFailed:false,_applePayPulling:false,_voteMerchant(d,c){log.push('vote:'+d+':'+c);},_aiCatCache:new Map(),_aiCategorizeMerchant:async()=>null,_sb:{from:()=>query},_cloudUser:{id:'u1'},_activeMode:'personal',_localAccountReady:true,document:{hidden:false},navigator:{onLine:true},transactions:[],categorize:d=>d.includes('שופרסל')?'מזון לבית':null,localISO:d=>d.toISOString().slice(0,10),saveData(){log.push('save');},refreshAll(){log.push('refresh');},showToast(m){log.push('toast:'+m);},localStorage:(()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};})(),confirmSheet(o){log.push('sheet:'+o.title);return Promise.resolve(true);},_canWriteLocalData:()=>true,...over});
  return {ctx,log};
}

test('apple pay expenses are categorized, saved, and only then removed from the inbox',async()=>{
  const {ctx,log}=applePayContext([{id:'a1',merchant:'שופרסל דיל',amount:'45.5',occurred_at:'2026-11-08T10:00:00Z'},{id:'a2',merchant:'מקום לא מוכר',amount:12,occurred_at:'2026-11-08T11:00:00Z'}]);
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.length,2);
  assert.equal(ctx.transactions.find(t=>t.srcId==='a1').cat,'מזון לבית');
  assert.equal(ctx.transactions.find(t=>t.srcId==='a2').cat,'שונות');
  assert.equal(ctx.transactions.find(t=>t.srcId==='a2').needsCat,true);
  assert.equal(ctx.transactions.find(t=>t.srcId==='a1').needsCat,undefined);
  assert.ok(log.includes('vote:מקום לא מוכר:null'));
  assert.equal(ctx.transactions.every(t=>t.type==='expense'&&t.amount>0),true);
  assert.ok(log.indexOf('save')>=0&&log.indexOf('save')<log.indexOf('delete:a1,a2'));
});

test('apple pay inbox rows already imported or invalid are dropped without duplicating or importing junk',async()=>{
  const {ctx,log}=applePayContext([{id:'d1',merchant:'כפול',amount:5,occurred_at:'2026-11-08T10:00:00Z'},{id:'bad',merchant:'מינוס',amount:-3,occurred_at:'2026-11-08T10:00:00Z'},{id:'ctl',merchant:'שם\u0000עם\u0007בקרה',amount:9,occurred_at:'2026-11-08T10:00:00Z'}],{transactions:[{id:1,srcId:'d1',type:'expense',amount:5}]});
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.filter(t=>t.srcId==='d1').length,1);
  assert.equal(ctx.transactions.some(t=>t.srcId==='bad'),false);
  assert.equal(ctx.transactions.find(t=>t.srcId==='ctl').desc.includes('\u0000'),false);
  assert.ok(log.includes('delete:d1,bad,ctl'));
});

test('an apple pay payment that arrives without an amount is kept and opens for the amount',async()=>{
  const opened=[];
  const {ctx,log}=applePayContext([{id:'n1',merchant:'Apple Pay',amount:null,occurred_at:'2026-12-01T14:21:00Z'},{id:'n2',merchant:'שופרסל דיל',amount:null,occurred_at:'2026-12-01T14:22:00Z'}],{document:{hidden:false,querySelector:()=>null},editTx:id=>opened.push(id)});
  await ctx.pullIncomingExpenses();
  const first=ctx.transactions.find(t=>t.srcId==='n1'),second=ctx.transactions.find(t=>t.srcId==='n2');
  assert.equal(first.amount,0);assert.equal(first.needsAmount,true);assert.equal(first.cat,'שונות');assert.equal(first.needsCat,undefined);assert.ok(log.some(l=>l.includes('2 חסר סכום')));
  assert.equal(second.cat,'מזון לבית');assert.equal(second.needsAmount,true);
  assert.equal(opened.length,1);
  assert.ok(log.includes('delete:n1,n2'));
});
test('a wallet notification fills the empty apple pay payment from the same pull instead of adding another',async()=>{
  const opened=[];
  const {ctx,log}=applePayContext([{id:'t1',merchant:'Apple Pay',amount:null,occurred_at:'2026-12-03T11:04:00Z'},{id:'w1',merchant:'שופרסל דיל',amount:'23.9',occurred_at:'2026-12-03T11:09:00Z',kind:'notice'}],{document:{hidden:false,querySelector:()=>null},editTx:id=>opened.push(id)});
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.length,1);
  const tx=ctx.transactions[0];
  assert.equal(tx.srcId,'t1');assert.equal(tx.noticeId,'w1');assert.equal(tx.amount,23.9);assert.equal(tx.needsAmount,undefined);assert.equal(tx.desc,'שופרסל דיל');assert.equal(tx.cat,'מזון לבית');
  assert.equal(opened.length,0);assert.ok(log.includes('delete:t1,w1'));assert.ok(log.some(l=>l.startsWith('toast:')&&!l.includes('חסר סכום')));
});

test('a wallet notification that arrives hours later fills the empty payment already saved',async()=>{
  const saved={id:7,srcId:'old',type:'expense',amount:0,needsAmount:true,desc:'Apple Pay',cat:'שונות',date:'2026-12-03'};
  const {ctx,log}=applePayContext([{id:'w2',merchant:'מקום לא מוכר',amount:'45',occurred_at:'2026-12-03T14:00:00Z',kind:'notice'}],{transactions:[saved]});
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.length,1);
  assert.equal(saved.amount,45);assert.equal(saved.needsAmount,undefined);assert.equal(saved.desc,'מקום לא מוכר');assert.equal(saved.needsCat,true);
  assert.ok(log.includes('save'));assert.ok(log.some(l=>l.includes('הושלמו')));
});

test('a wallet notification for a payment that already arrived complete is not added twice, but an online purchase is',async()=>{
  const full={id:8,srcId:'t3',type:'expense',amount:45,desc:'שופרסל דיל',cat:'מזון לבית',date:'2026-12-03'};
  const {ctx}=applePayContext([{id:'w3',merchant:'שופרסל דיל',amount:'45',occurred_at:'2026-12-03T14:00:00Z',kind:'notice'},{id:'w4',merchant:'שופרסל דיל',amount:'45',occurred_at:'2026-12-03T15:00:00Z',kind:'notice'},{id:'w5',merchant:'אתר כלשהו',amount:'99',occurred_at:'2026-12-03T16:00:00Z',kind:'notice'}],{transactions:[full]});
  await ctx.pullIncomingExpenses();
  assert.equal(full.noticeId,'w3');
  assert.equal(ctx.transactions.length,3);
  assert.equal(ctx.transactions.find(t=>t.srcId==='w4').amount,45);
  assert.equal(ctx.transactions.find(t=>t.srcId==='w5').amount,99);
});

test('a wallet notification never fills a payment from another week',async()=>{
  const old={id:9,srcId:'t9',type:'expense',amount:0,needsAmount:true,desc:'Apple Pay',cat:'שונות',date:'2026-11-20'};
  const {ctx}=applePayContext([{id:'w9',merchant:'שופרסל דיל',amount:'12',occurred_at:'2026-12-03T14:00:00Z',kind:'notice'}],{transactions:[old]});
  await ctx.pullIncomingExpenses();
  assert.equal(old.needsAmount,true);assert.equal(ctx.transactions.length,2);
});

test('three empty apple pay payments that have waited a while explain once that the card sends no details',async()=>{
  const empty=(id,h)=>({id,merchant:'Apple Pay',amount:null,occurred_at:'2026-11-20T'+h+':00:00Z'});
  const opened=[];
  const {ctx,log}=applePayContext([empty('e1','10'),empty('e2','11')],{document:{hidden:false,querySelector:()=>null},editTx:id=>opened.push(id)});
  await ctx.pullIncomingExpenses();
  assert.equal(log.some(l=>l.startsWith('sheet:')),false);assert.equal(opened.length,1);
  const query={select(){return query;},eq(){return query;},order(){return query;},limit(){return Promise.resolve({data:[empty('e3','12')],error:null});},delete(){return {in(){return {eq:()=>Promise.resolve({error:null})};}};}};
  ctx._sb={from:()=>query};
  await ctx.pullIncomingExpenses();
  assert.equal(log.filter(l=>l==='sheet:הכרטיס לא שולח סכומים').length,1);assert.equal(opened.length,1);
  ctx._sb={from:()=>({...query,limit:()=>Promise.resolve({data:[empty('e4','13')],error:null})})};
  await ctx.pullIncomingExpenses();
  assert.equal(log.filter(l=>l.startsWith('sheet:')).length,1);
});

test('empty payments that are still fresh do not trigger the card warning, since the wallet notice may be on its way',async()=>{
  const fresh=id=>({id,merchant:'Apple Pay',amount:null,occurred_at:new Date().toISOString()});
  const {ctx,log}=applePayContext([fresh('f1'),fresh('f2'),fresh('f3')],{document:{hidden:false,querySelector:()=>null},editTx(){}});
  await ctx.pullIncomingExpenses();
  assert.equal(log.some(l=>l.startsWith('sheet:')),false);
});

test('a payment that arrives with an amount lets the card warning show again later',async()=>{
  const {ctx}=applePayContext([{id:'f1',merchant:'שופרסל דיל',amount:'20',occurred_at:'2026-12-03T12:00:00Z'}]);
  ctx.localStorage.setItem('budget_ap_empty_told','1');
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.localStorage.getItem('budget_ap_empty_told'),null);
});

test('apple pay payments get a fixed id from the inbox row so two devices cannot both add the same one',async()=>{
  const {ctx}=applePayContext([{id:'row-7',merchant:'שופרסל דיל',amount:'20',occurred_at:'2026-12-03T12:00:00Z'}]);
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions[0].id,'ap_row-7');
});

test('a wallet notice fills the oldest empty payment first',async()=>{
  const older={id:'ap_o',srcId:'o',type:'expense',amount:0,needsAmount:true,desc:'Apple Pay',cat:'שונות',date:'2026-12-03'};
  const newer={id:'ap_n',srcId:'n',type:'expense',amount:0,needsAmount:true,desc:'Apple Pay',cat:'שונות',date:'2026-12-03'};
  const {ctx}=applePayContext([{id:'w1',merchant:'שופרסל דיל',amount:'30',occurred_at:'2026-12-03T14:00:00Z',kind:'notice'}],{transactions:[newer,older]});
  await ctx.pullIncomingExpenses();
  assert.equal(older.amount,30);assert.equal(newer.needsAmount,true);
});

test('a wallet notice matches a payment whose amount the user typed by hand a little differently',async()=>{
  const typed={id:'ap_t',srcId:'t',type:'expense',amount:24,desc:'Apple Pay',cat:'שונות',date:'2026-12-03'};
  const {ctx}=applePayContext([{id:'w1',merchant:'שופרסל דיל',amount:'23.9',occurred_at:'2026-12-03T14:00:00Z',kind:'notice'}],{transactions:[typed]});
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.length,1);assert.equal(typed.noticeId,'w1');assert.equal(typed.desc,'שופרסל דיל');
});

test('inbox rows are kept when local data cannot be saved right now',async()=>{
  const {ctx,log}=applePayContext([{id:'k1',merchant:'שופרסל דיל',amount:'20',occurred_at:'2026-12-03T12:00:00Z'}],{_canWriteLocalData:()=>false});
  await ctx.pullIncomingExpenses();
  assert.equal(log.some(l=>l.startsWith('delete:')),false);assert.equal(log.includes('save'),false);
});

test('apple pay inbox is ignored outside the personal account and when the account changes mid-fetch',async()=>{
  const business=applePayContext([{id:'b1',merchant:'x',amount:5,occurred_at:'2026-11-08T10:00:00Z'}],{_activeMode:'business'});
  await business.ctx.pullIncomingExpenses();
  assert.equal(business.ctx.transactions.length,0);assert.equal(business.log.length,0);
  const rows=[{id:'s1',merchant:'x',amount:5,occurred_at:'2026-11-08T10:00:00Z'}];
  const {ctx,log}=applePayContext(rows);
  const original=ctx._sb.from;ctx._sb.from=()=>{const q=original();const limit=q.limit;q.limit=()=>{ctx._activeMode='business';return limit();};return q;};
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.length,0);assert.equal(log.some(l=>l.startsWith('delete')),false);
});

test('index.html contains no raw control characters that corrupt inline scripts',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  const bad=[...html].filter(c=>{const n=c.charCodeAt(0);return n<32&&n!==9&&n!==10&&n!==13;});
  assert.equal(bad.length,0);
});

test('a loan with remaining payments counts down monthly and leaves the cashflow when it ends',()=>{
  const key=n=>{const d=new Date();d.setMonth(d.getMonth()-n,1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
  const loans=[{id:1,monthly:500,monthsLeft:6,monthsLeftAnchor:key(2)},{id:2,monthly:300,monthsLeft:3,monthsLeftAnchor:key(3)},{id:3,monthly:200},{id:4,monthly:100,monthsLeft:9}];
  const ctx=functions(['mk','_monthsElapsed','_nextMonthKey','_loanScheduled','_loanAt','_loanMonthsLeft','_loanEnded'],{_curMonthKey:()=>key(0)});
  assert.equal(ctx._loanMonthsLeft(loans[0]),4);
  assert.equal(ctx._loanEnded(loans[1]),true);
  assert.deepEqual(loans.filter(l=>!ctx._loanEnded(l)).map(l=>l.id),[1,3,4]);assert.ok(html.includes('function activeLoans(){ return loans.filter(l=>!l.closed&&!_loanEnded(l)).map(_loanNow); }'))
  assert.equal(ctx._loanMonthsLeft(loans[3]),9);
});

test('apple pay merchants the dictionary cannot place are categorized by the AI service, and bad AI answers fall back safely',async()=>{
  const asked=[];
  const {ctx,log}=applePayContext([{id:'q1',merchant:'MYSTERY CAFE',amount:20,occurred_at:'2026-11-08T10:00:00Z'},{id:'q2',merchant:'WEIRD SHOP',amount:30,occurred_at:'2026-11-08T10:00:00Z'},{id:'q3',merchant:'שופרסל דיל',amount:5,occurred_at:'2026-11-08T10:00:00Z'}],{_aiCategorizeMerchant:async d=>{asked.push(d);return d==='MYSTERY CAFE'?'אוכל בחוץ ובילויים':null;}});
  await ctx.pullIncomingExpenses();
  assert.equal(ctx.transactions.find(t=>t.srcId==='q1').cat,'אוכל בחוץ ובילויים');
  assert.equal(ctx.transactions.find(t=>t.srcId==='q2').cat,'שונות');
  assert.deepEqual(asked,['MYSTERY CAFE','WEIRD SHOP']);
  assert.ok(log.includes('delete:q1,q2,q3'));
});

test('the AI merchant lookup accepts only known expense categories and survives failures',async()=>{
  let answer={category:'אוכל בחוץ ובילויים'},calls=0,ok=true;
  const make=()=>functions(['_aiCategorizeMerchant'],{_activeMode:'personal',_aiCatCache:new Map(),_sb:{auth:{getSession:async()=>({data:{session:{access_token:'tok'}}})}},SUPA_URL:'https://x.test',SUPA_ANON:'anon',userSettings:{},wizCats:()=>['אוכל בחוץ ובילויים','שונות'],AbortController,setTimeout,clearTimeout,fetch:async()=>{calls++;if(!ok)throw new Error('offline');return {ok:true,json:async()=>answer};}});
  const ctx=make();
  assert.equal(await ctx._aiCategorizeMerchant('A'),'אוכל בחוץ ובילויים');
  assert.equal(await ctx._aiCategorizeMerchant('A'),'אוכל בחוץ ובילויים');assert.equal(calls,1);
  answer={category:'קטגוריה מומצאת'};assert.equal(await ctx._aiCategorizeMerchant('B'),null);
  ok=false;assert.equal(await ctx._aiCategorizeMerchant('C'),null);
});

test('the AI merchant lookup tells the server about a business account and caches it apart from personal',async()=>{
  const bodies=[];
  const ctx=functions(['_aiCategorizeMerchant'],{_activeMode:'business',_aiCatCache:new Map(),_sb:{auth:{getSession:async()=>({data:{session:{access_token:'tok'}}})}},SUPA_URL:'https://x.test',SUPA_ANON:'anon',userSettings:{},wizCats:()=>['סחורה','שונות'],AbortController,setTimeout,clearTimeout,fetch:async(u,o)=>{bodies.push(JSON.parse(o.body));return {ok:true,json:async()=>({category:'סחורה'})};}});
  assert.equal(await ctx._aiCategorizeMerchant('X'),'סחורה');
  assert.equal(bodies[0].business,true);
  assert.ok(ctx._aiCatCache.has('b:X'));
});

test('an uncategorized import is retried through the AI service and keeps its flag when the AI cannot place it',async()=>{
  const tx=[{id:1,type:'expense',cat:'שונות',desc:'MYSTERY CAFE',needsCat:true},{id:2,type:'expense',cat:'שונות',desc:'WEIRD SHOP',needsCat:true},{id:3,type:'expense',cat:'שונות',desc:'Apple Pay',needsCat:true}];
  let saved=0;
  const ctx=functions(['_retryNeedsCat'],{_aiRetrying:false,_sb:{},_cloudUser:{id:'u'},document:{hidden:false},_localAccountReady:true,navigator:{onLine:true},_activeMode:'personal',transactions:tx,_aiCatCache:new Map(),_canWriteLocalData:()=>true,saveData:()=>{saved++;},refreshAll:()=>{},_aiCategorizeMerchant:async d=>d==='MYSTERY CAFE'?'אוכל בחוץ ובילויים':null});
  await ctx._retryNeedsCat();
  assert.equal(tx[0].cat,'אוכל בחוץ ובילויים');assert.equal(tx[0].needsCat,undefined);
  assert.equal(tx[1].cat,'שונות');assert.equal(tx[1].needsCat,true);
  assert.equal(tx[2].cat,'שונות');
  assert.equal(saved,1);
});

test('a client over the upcoming-meeting limit gets a clear message and keeps the slot list',async()=>{
  const {ctx,fields}=clientMeetingContext(async()=>({error:{code:'53400'}}));
  await ctx.requestClientMeeting();
  assert.equal(fields.clientMeetingError.hidden,false);
  assert.match(fields.clientMeetingError.textContent,/כל הפגישות שבתהליך כבר נקבעו/);
  assert.equal(ctx.reloaded,undefined);
  assert.equal(ctx._advisorMeetings.length,0);
});
test('expense classification follows the user rule, then learned choices, then the merchant dictionary',()=>{
  const shared=html.slice(html.indexOf('const MERCHANTS_EXPENSE={'),html.indexOf('let learnedCats'));
  const valid=['מזון לבית','תחביבים','אוכל בחוץ ובילויים','פארם','שונות'];
  const ctx=vm.createContext({_activeMode:'personal',userSettings:{catRules:[]},learnedCats:{},wizCats:()=>valid,localStorage:{getItem:()=>null,setItem(){}},setTimeout(){},setInterval(){}});
  const source=name=>html.slice(html.indexOf('function '+name+'('),html.indexOf('\n}',html.indexOf('function '+name+'('))+2);
  vm.runInContext(shared+['normDesc','ruleCategory','categorize'].map(source).join('\n'),ctx);
  const run=desc=>ctx.categorize(desc,'expense');
  assert.equal(run('SUPER-PHARM'),'פארם');
  assert.equal(run('מגהץ'),null);
  assert.equal(run('חברת חשמל'),'שונות');
  assert.equal(run('תשלום משכנתא'),'שונות');valid.push('דיור');assert.equal(run('תשלום משכנתא'),'דיור');valid.pop();
  ctx.learnedCats={'אוכ':'אוכל בחוץ ובילויים','קפה השכונה':'תחביבים'};
  assert.equal(run('אוכל לכלבים'),'שונות');
  assert.equal(run('קפה השכונה 12'),'תחביבים');
  ctx.userSettings.catRules=[{type:'expense',match:'שופרסל',cat:'תחביבים'}];
  assert.equal(run('שופרסל דיל'),'תחביבים');
  ctx.learnedCats={};ctx.userSettings.catRules=[];
  vm.runInContext("_crowdCats={'p:קפה הפינה':'תחביבים'}",ctx);
  assert.equal(run('קפה הפינה 42'),'תחביבים');assert.equal(run('קפה אחר'),'אוכל בחוץ ובילויים');
  assert.ok(!html.includes('window.categorize'));
});
function bizTypeContext(bizType){
  const consts=['EXPENSE_CATS_BUSINESS','FIXED_CATS_BUSINESS'].map(n=>html.match(new RegExp('const '+n+'=\\[[^\\]]*\\];'))[0]).join('\n')+html.match(/const BIZ_TYPES=\{[^]*?\n\};/)[0].replace('const','var');
  const ctx=vm.createContext({_activeMode:'business',userSettings:{catRules:[],bizType},learnedCats:{},budgets:{},transactions:[],getEffectiveFixedCats:()=>vm.runInContext('FIXED_CATS_BUSINESS',ctx),localStorage:{getItem:()=>null,setItem(){}},setTimeout(){},setInterval(){}});
  const source=name=>html.slice(html.indexOf('function '+name+'('),html.indexOf('\n}',html.indexOf('function '+name+'('))+2);
  vm.runInContext(consts+html.slice(html.indexOf('const MERCHANTS_EXPENSE={'),html.indexOf('let learnedCats'))+['normDesc','ruleCategory','categorize','_bizOrder','getEffectiveExpenseCats','getEffectiveCats'].map(source).join('\n')+';function wizCats(t){return getEffectiveCats(t);}',ctx);
  return ctx;
}
test('the business type changes the category order without hiding any category',()=>{
  const plain=Array.from(bizTypeContext(undefined).getEffectiveCats('expense'));
  for(const [type,first] of [['service','רכב ונסיעות'],['shop','סחורה'],['company','משכורות עובדים']]){
    const ctx=bizTypeContext(type),cats=Array.from(ctx.getEffectiveCats('expense'));
    assert.equal(cats[0],first);
    assert.deepEqual([...cats].sort(),[...plain].sort());
    assert.ok(ctx.BIZ_TYPES[type].top.every(c=>plain.includes(c)));
    assert.equal(Array.from(ctx.getEffectiveExpenseCats()).pop(),'שונות');
  }
});
test('the business type decides ambiguous merchants, and learned choices still win',()=>{
  const cat=(type,desc)=>bizTypeContext(type).categorize(desc,'expense');
  assert.deepEqual([undefined,'service','shop','company'].map(t=>cat(t,'ביטוח לאומי')),['מקדמות ביטוח לאומי','מקדמות ביטוח לאומי','מקדמות ביטוח לאומי','ביטוח לאומי עובדים']);
  assert.deepEqual(['service','shop'].map(t=>cat(t,'ALIEXPRESS')),['צרכי משרד','סחורה']);
  assert.deepEqual(['service','company'].map(t=>cat(t,'קרן השתלמות')),['הוראת קבע לחסכון','משכורות עובדים']);
  assert.deepEqual(['service','shop','company'].map(t=>cat(t,'GOOGLE ADS')),['קידום ממומן','קידום ממומן','קידום ממומן']);
  const ctx=bizTypeContext('service');
  ctx.learnedCats={aliexpress:'סחורה'};
  assert.equal(ctx.categorize('ALIEXPRESS','expense'),'סחורה');
});
test('untracked cash and Bit are not offered in the business account, and such expenses land in שונות',()=>{
  const ctx=bizTypeContext('service');
  assert.deepEqual(Array.from(ctx.getEffectiveCats('expense')).filter(c=>c.includes('ללא מעקב')),[]);
  assert.deepEqual(['משיכה מכספומט','העברה בביט'].map(d=>ctx.categorize(d,'expense')),['שונות','שונות']);
  ctx.transactions=[{type:'expense',cat:'ביט ללא מעקב'}];
  assert.ok(ctx.getEffectiveCats('expense').includes('ביט ללא מעקב'));
});
test('the business type comes from the initial setup and never replaces a chosen one',()=>{
  let saves=0;
  const ctx=functions(['_seedBizType'],{_activeMode:'personal',userSettings:{},BIZ_TYPES:{shop:{},service:{}},_readStored:()=>({bizType:'shop'}),saveSettingsData:()=>{saves++;},refreshAll:()=>{}});
  ctx._seedBizType();assert.equal(ctx.userSettings.bizType,undefined);
  ctx._activeMode='business';ctx._seedBizType();assert.equal(ctx.userSettings.bizType,'shop');assert.equal(saves,1);
  ctx.userSettings={bizType:'service'};ctx._seedBizType();assert.equal(ctx.userSettings.bizType,'service');assert.equal(saves,1);
  ctx.userSettings={};ctx._readStored=()=>({});ctx._seedBizType();assert.equal(ctx.userSettings.bizType,undefined);assert.equal(saves,1);
});
test('turning on the business account asks for the business type once, and not when it is known',()=>{
  const run=(settings,other)=>{let opened=0;const ctx=functions(['toggleBusinessMode'],{_activeMode:'personal',userSettings:settings,BIZ_TYPES:{shop:{}},_otherSide:()=>({settings:other}),saveSettingsData:()=>{},switchMode:()=>{},updateModeSwitcher:()=>{},openBizTypeSheet:()=>{opened++;}});
    ctx.toggleBusinessMode(true);ctx.toggleBusinessMode(false);ctx.toggleBusinessMode(true);return opened;};
  assert.equal(run({},{}),1);
  assert.equal(run({bizTypeAsked:true},{}),0);
  assert.equal(run({bizType:'shop'},{}),0);
  assert.equal(run({},{bizType:'shop'}),0);
});
test('a change this month leaves a month already planned after it as saved, fixed or variable',()=>{
  const ctx=functions(['_planValueAt','_planRecord']);
  const history={fixed:{rent:{'0000-00':3000,'2026-12':3200}},budgets:{rent:{'0000-00':3000,'2026-12':3200},fuel:{'0000-00':300,'2026-12':250}}};
  const next=ctx._planRecord(history,{fixed:{rent:3500},budgets:{rent:3500,fuel:400},savings:{}},'2026-11');
  assert.equal(JSON.stringify(next.fixed.rent),JSON.stringify({'0000-00':3000,'2026-12':3200,'2026-11':3500}));
  assert.equal(JSON.stringify(next.budgets.rent),JSON.stringify({'0000-00':3000,'2026-12':3200,'2026-11':3500}));
  assert.equal(JSON.stringify(next.budgets.fuel),JSON.stringify({'0000-00':300,'2026-12':250,'2026-11':400}));
});
test('israeli id check digit',()=>{
  const ctx=functions(['_normalizeIsraeliId','_isValidIsraeliId']);
  assert.equal(ctx._isValidIsraeliId('000000018'),true);
  assert.equal(ctx._isValidIsraeliId('123456789'),false);
  assert.equal(ctx._isValidIsraeliId('18'),true);
  assert.equal(ctx._isValidIsraeliId(' 0000 00018 '),true);
  assert.equal(ctx._isValidIsraeliId('12a456782'),false);
  assert.equal(ctx._isValidIsraeliId(''),false);
  assert.equal(ctx._isValidIsraeliId('000000000'),false);
  assert.equal(ctx._isValidIsraeliId('1234567890'),false);
  assert.equal(ctx._normalizeIsraeliId(' 18 '),'000000018');
  assert.equal(ctx._normalizeIsraeliId('12a456782'),'');
});
test('stroke length ignores a single tap',()=>{
  const ctx=functions(['_strokeLength']);
  assert.equal(ctx._strokeLength([]),0);
  assert.equal(ctx._strokeLength([[{x:5,y:5}]]),0);
  assert.equal(ctx._strokeLength([[{x:0,y:0},{x:30,y:40}]]),50);
  assert.equal(ctx._strokeLength([[{x:0,y:0},{x:30,y:40}],[{x:0,y:0},{x:0,y:10}]]),60);
});
test('agreement form needs every clause and a real signature',()=>{
  const ctx=functions(['_israelToday','_normalizeIsraeliId','_isValidIsraeliId','_agreementBirthProblem','_agreementFormReady']);
  const [ty,tm,td]=ctx._israelToday().split('-').map(Number);
  const adultOn=new Date(Date.UTC(ty-18,tm-1,td)).toISOString().slice(0,10);
  const adultTomorrow=new Date(Date.UTC(ty-18,tm-1,td+1)).toISOString().slice(0,10);
  const base={fullName:'Dana Levi',nationalId:'000000018',birthDate:'1990-01-01',address:'Tel Aviv',phone:'0501234567',ink:40,confirmed:['a','b'],required:['a','b']};
  assert.equal(ctx._agreementFormReady(base),true);
  assert.equal(ctx._agreementFormReady({...base,fullName:'Dana'}),false);
  assert.equal(ctx._agreementFormReady({...base,fullName:'   '}),false);
  assert.equal(ctx._agreementFormReady({...base,nationalId:'123456789'}),false);
  assert.equal(ctx._agreementFormReady({...base,birthDate:''}),false);
  assert.equal(ctx._agreementFormReady({...base,birthDate:adultOn}),true);
  assert.equal(ctx._agreementFormReady({...base,birthDate:adultTomorrow}),false);
  assert.equal(ctx._agreementFormReady({...base,birthDate:'1850-01-01'}),false);
  assert.equal(ctx._agreementFormReady({...base,nationalId:'00000001-8'}),true);
  assert.equal(ctx._agreementFormReady({...base,address:' '}),false);
  assert.equal(ctx._agreementFormReady({...base,phone:''}),false);
  assert.equal(ctx._agreementFormReady({...base,ink:39}),false);
  assert.equal(ctx._agreementFormReady({...base,confirmed:['a']}),false);
  assert.equal(ctx._agreementFormReady({...base,confirmed:['b','a','c']}),true);
});
test('israel today matches the Asia/Jerusalem calendar date',()=>{
  const ctx=functions(['_israelToday']);
  const expected=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date());
  assert.equal(ctx._israelToday(),expected);
  assert.match(ctx._israelToday(),/^\d{4}-\d{2}-\d{2}$/);
});
test('agreement field hints name the invalid field and stay quiet on empty ones',()=>{
  const ctx=functions(['_israelToday','_normalizeIsraeliId','_isValidIsraeliId','_agreementBirthProblem','_agreementFieldHints']);
  const [ty,tm,td]=ctx._israelToday().split('-').map(Number);
  const under18=new Date(Date.UTC(ty-18,tm-1,td+1)).toISOString().slice(0,10);
  assert.deepEqual({...ctx._agreementFieldHints({fullName:'',nationalId:'',birthDate:''})},{fullName:'',nationalId:'',birthDate:''});
  assert.equal(ctx._agreementFieldHints({fullName:'דנה',nationalId:'',birthDate:''}).fullName,'יש להקליד שם פרטי ושם משפחה');
  assert.equal(ctx._agreementFieldHints({fullName:'דנה לוי',nationalId:'',birthDate:''}).fullName,'');
  assert.equal(ctx._agreementFieldHints({fullName:'',nationalId:'123456789',birthDate:''}).nationalId,'תעודת הזהות אינה תקינה, בדוק את הספרות');
  assert.equal(ctx._agreementFieldHints({fullName:'',nationalId:'00000001-8',birthDate:''}).nationalId,'');
  assert.equal(ctx._agreementFieldHints({fullName:'',nationalId:'',birthDate:under18}).birthDate,'ההסכם מיועד לבני 18 ומעלה');
  assert.equal(ctx._agreementFieldHints({fullName:'',nationalId:'',birthDate:'1850-01-01'}).birthDate,'תאריך הלידה אינו תקין');
});
test('agreement server errors become specific Hebrew messages',()=>{
  const ctx=functions(['_agreementErrorText']);
  assert.equal(ctx._agreementErrorText('Invalid national id'),'תעודת הזהות אינה תקינה');
  assert.equal(ctx._agreementErrorText('Must be 18 or older'),'ההסכם מיועד לבני 18 ומעלה');
  assert.equal(ctx._agreementErrorText('Full name required'),'יש להקליד שם פרטי ושם משפחה');
  assert.equal(ctx._agreementErrorText('Valid signature required'),'החתימה אינה תקינה, נסה לצייר אותה שוב');
  assert.equal(ctx._agreementErrorText('Every clause must be confirmed'),'יש לאשר את כל הסעיפים');
  assert.equal(ctx._agreementErrorText('something else'),'שגיאה בשמירת החתימה, נסה שוב');
  assert.equal(ctx._agreementErrorText(undefined),'שגיאה בשמירת החתימה, נסה שוב');
});
test('agreement name is cleaned of odd whitespace before it is sent',()=>{
  const ctx=functions(['_agreementCleanName']);
  assert.equal(ctx._agreementCleanName('  Dana  Levi  '),'Dana Levi');
});
test('two overlapping agreement checks run only once',async()=>{
  let calls=0;
  const ctx=functions(['_ensureClientAgreement'],{_agreementBusy:false,_runClientAgreementCheck:async()=>{calls++;await new Promise(r=>setTimeout(r,10));}});
  await Promise.all([ctx._ensureClientAgreement(),ctx._ensureClientAgreement()]);
  assert.equal(calls,1);
  await ctx._ensureClientAgreement();
  assert.equal(calls,2);
});
test('waiting for images resolves once every image is complete or loaded',async()=>{
  const ctx=functions(['_waitForImages']);
  let fired=0;
  const pending={complete:false,addEventListener:(t,cb)=>{fired++;setTimeout(cb,5);}};
  const root={querySelectorAll:()=>[{complete:true},pending]};
  await ctx._waitForImages(root);
  assert.equal(fired,2);
  await ctx._waitForImages({querySelectorAll:()=>[]});
});
test('agreement dates are shown in Israel time as DD/MM/YYYY HH:MM',()=>{
  const ctx=functions(['_agreementDateText']);
  assert.equal(ctx._agreementDateText('2026-11-22T10:26:00Z',true),'22/11/2026 12:26');
  assert.equal(ctx._agreementDateText('2026-07-01T10:00:00Z',true),'01/07/2026 13:00');
  assert.equal(ctx._agreementDateText('2026-11-22T22:00:00Z',true),'23/11/2026 00:00');
  assert.equal(ctx._agreementDateText('2026-11-22T22:00:00Z',false),'23/11/2026');
  assert.equal(ctx._agreementDateText('not a date',true),'—');
  assert.equal(ctx._agreementDateText(null,true),'—');
});
test('agreement audit page lists sent opened and signed with network details and escapes stored text',()=>{
  const ctx=functions(['_agreementDateText','_agreementAuditHtml']);
  vm.runInContext(html.match(/function esc\(s\)\{[^\n]*\}/)[0],ctx);
  const out=ctx._agreementAuditHtml({id:'agr-1',version:'2026-11',presented_at:'2026-11-22T10:26:00Z',presented_ip:'87.1.2.3',presented_user_agent:'Safari <script>x</script>',signed_at:'2026-11-22T10:31:00Z',signed_ip:null,signed_user_agent:'Safari',body_sha256:'aaa111',record_sha256:'bbb222'});
  for(const word of ['נשלח','נפתח','נחתם','agr-1','aaa111','bbb222','87.1.2.3','22/11/2026 12:26','22/11/2026 12:31'])assert.ok(out.includes(word),word);
  assert.ok(!out.includes('<script>'));
  assert.ok(out.includes('&lt;script&gt;'));
  assert.ok(out.includes('—'));
});
test('agreement copy email escapes stored text, embeds the signature by cid and mails only the account address',async()=>{
  const {buildMailMessage,escapeHtml}=await import(require('node:url').pathToFileURL(path.join(root,'supabase/functions/send-agreement-copy/agreementHtml.js')).href);
  const record={id:'agr-1',email:'old@x.com',full_name:'דנה <img src=x onerror=alert(1)>',national_id:'000000018',birth_date:'1990-05-04',address:'"><script>x</script>',phone:'050',version:'2026-11',body:'סעיף <b>1</b>',body_sha256:'aaa111',signature_png:'data:image/png;base64,QUJD',presented_at:'2026-11-22T10:26:00Z',presented_ip:'87.1.2.3',presented_user_agent:'Safari <i>',signed_at:'2026-11-22T10:31:00Z',signed_ip:null,signed_user_agent:'Safari',record_sha256:'bbb222'};
  const p=buildMailMessage(record,'ס <a@b.c>','me@x.com');
  assert.equal(p.to,'me@x.com');
  assert.equal(p.from,'ס <a@b.c>');
  assert.ok(p.html.includes('src="cid:signature"'));
  assert.ok(!p.html.includes('<script>')&&!p.html.includes('<img src=x')&&!p.html.includes('<b>1</b>'));
  for(const word of ['נשלח','נפתח','נחתם','agr-1','aaa111','bbb222','87.1.2.3','04/05/1990','22/11/2026 12:31','דף ביקורת'])assert.ok(p.html.includes(word),word);
  const inline=p.attachments.find(a=>a.cid==='signature'&&a.encoding==='base64');
  assert.equal(inline.content,'QUJD');
  const doc=Buffer.from(p.attachments.find(a=>a.filename==='agreement.html').content,'base64').toString('utf8');
  assert.ok(doc.includes('src="data:image/png;base64,QUJD"'));
  assert.ok(doc.includes('דף ביקורת'));
  assert.throws(()=>buildMailMessage({...record,signature_png:'javascript:alert(1)'},'a@b.c','me@x.com'));
  assert.equal(escapeHtml(`<&>"'`),'&lt;&amp;&gt;&quot;&#39;');
});
test('signed agreement copy is requested only when the client asked for it',async()=>{
  const calls=[];const toasts=[];
  const mk=(result)=>functions(['_requestAgreementCopy'],{_sb:{functions:{invoke:async(n)=>{calls.push(n);return result;}}},showToast:(m,t)=>toasts.push([m,t])});
  await mk({data:{ok:true},error:null})._requestAgreementCopy(false);
  assert.deepEqual(calls,[]);
  await mk({data:{ok:true},error:null})._requestAgreementCopy(true);
  assert.deepEqual(calls,['send-agreement-copy']);
  assert.equal(toasts.at(-1)[1],'success');
  await mk({data:null,error:{message:'x'}})._requestAgreementCopy(true);
  assert.equal(toasts.at(-1)[1],'error');
  assert.ok(toasts.at(-1)[0].includes('עותק'));
});
test('signature gate offers an unchecked copy-by-email box and asks for the copy after signing',()=>{
  const gate=html.slice(html.indexOf('async function _runClientAgreementCheck'),html.indexOf('function _agreementAuditHtml'));
  assert.ok(gate.includes('id="agCopy"'));
  assert.ok(gate.includes('שלחו לי עותק חתום למייל'));
  assert.ok(!/id="agCopy"[^>]*checked/.test(gate));
  assert.ok(gate.includes("_requestAgreementCopy(copyWanted)"));
});
test('unsigned agreement and missing documents become automatic client tasks',()=>{
  const ctx=functions(['_autoTasks'],{_agreementRequired:false,_docsMissingCount:0,_docsMissingNames:'x'});
  assert.equal(ctx._autoTasks().length,0);
  ctx._agreementRequired=true;
  assert.equal(JSON.stringify(ctx._autoTasks().map(t=>t.action)),JSON.stringify(['openAgreementTask()']));
  ctx._docsMissingCount=2;
  assert.equal(JSON.stringify(ctx._autoTasks().map(t=>t.action)),JSON.stringify(['openAgreementTask()','openDocsTask()']));
  assert.ok(ctx._autoTasks().every(t=>t.title&&t.button));
});
test('an unsigned agreement no longer opens a blocking screen on login, only when the client starts the task',async()=>{
  const calls=[];
  const ctx=functions(['_runClientAgreementCheck'],{
    _cloudUser:{id:'u1'},_agreementCheckedFor:null,_agreementRequired:false,
    document:{getElementById:()=>null,createElement:()=>{throw new Error('gate opened');}},
    _refreshMyAgreementButton:()=>{},_updateTasksBadge:()=>{},renderTasksPage:()=>{},
    _sb:{rpc:async(n)=>{calls.push(n);return n==='client_agreement_status'?{data:{required:true,signed:false,version:'v1'},error:null}:{data:null,error:{message:'stop'}};}},
  });
  await ctx._runClientAgreementCheck();
  assert.deepEqual(calls,['client_agreement_status']);
  assert.equal(ctx._agreementRequired,true);
  await ctx._runClientAgreementCheck(true);
  assert.ok(calls.includes('present_client_agreement'));
});
test('documents no longer lock the app: the upload screen can be closed and logout is not forced',()=>{
  const docs=html.slice(html.indexOf('function _renderDocsLock'),html.indexOf('async function _docsUpload'));
  assert.ok(docs.includes('id="docsClose"'));
  assert.ok(!docs.includes('signOut'));
  const lock=html.slice(html.indexOf('async function _applyDocsLock'),html.indexOf('function openDocsTask'));
  assert.ok(!lock.includes("classList.add('docs-locked')"));
});

test('actual income is only what was entered; expected income adds sources not entered yet',()=>{
  const now=new Date();const y=now.getFullYear(),m=now.getMonth();
  const sources=[{name:'עבודה',amount:10000,daily:true},{name:'קצבה',amount:300}];let tx=[];
  const income=functions(['monthlyIncomeFor','_pendingIncomeSources','expectedIncomeFor'],{getMonthTx:()=>tx,_incomeSourcesFor:()=>sources});
  assert.equal(income.monthlyIncomeFor(y,m),0);
  assert.equal(income.expectedIncomeFor(y,m),10300);
  tx=[{type:'income',desc:'עבודה',amount:500}];
  assert.equal(income.monthlyIncomeFor(y,m),500);
  assert.equal(income.expectedIncomeFor(y,m),800);
  const line=html.match(/function _cloneSources\(a\)\{.*\}/)[0];
  const ctx=vm.createContext({});vm.runInContext(line,ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx._cloneSources([{name:'a',amount:1,daily:true}]))),[{name:'a',amount:1,day:''}]);
});

test('the client is reminded in the app a day before an approved meeting and on the day itself',()=>{
  const at=days=>{const d=new Date();d.setDate(d.getDate()+days);d.setHours(12,0,0,0);return d.toISOString();};
  const localISO=d=>{d=d||new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().split('T')[0];};
  const element={innerHTML:''};let seen=false;
  const ctx=functions(['_renderMeetingAlerts'],{document:{getElementById:()=>element},localISO,esc:s=>s,_meetingReminderDismissed:()=>seen});
  ctx._renderMeetingAlerts([{id:'a',scheduled_at:at(1),status:'confirmed',requested_by_client:true}]);
  assert.match(element.innerHTML,/פגישה מחר עם היועץ, בשעה 12:00/);assert.doesNotMatch(element.innerHTML,/היום/);
  ctx._renderMeetingAlerts([{id:'a',scheduled_at:at(0),status:'confirmed',requested_by_client:false}]);
  assert.match(element.innerHTML,/פגישה היום עם היועץ/);
  ctx._renderMeetingAlerts([{id:'a',scheduled_at:at(2),status:'confirmed',requested_by_client:true}]);assert.equal(element.innerHTML,'');
  ctx._renderMeetingAlerts([{id:'a',scheduled_at:at(-1),status:'confirmed',requested_by_client:true}]);assert.equal(element.innerHTML,'');
  seen=true;ctx._renderMeetingAlerts([{id:'a',scheduled_at:at(1),status:'confirmed',requested_by_client:true}]);assert.equal(element.innerHTML,'');
  seen=false;ctx._renderMeetingAlerts([{id:'a',scheduled_at:at(1),status:'pending',requested_by_client:false}]);
  assert.match(element.innerHTML,/אשר/);assert.doesNotMatch(element.innerHTML,/מחר/);
});

test('a background refresh never closes or restarts onboarding, and a killed one resumes',()=>{
  const store=new Map(),classes=new Set();let input={value:''};
  const overlay={classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)}};
  const ctx=functions(['_hasRealData','showOnboarding','skipOnboarding','_decideOnboarding'],{_loadBlocked:false,onboardStep:0,_advisorLink:{status:'active'},userSettings:{name:'',incomeSources:[]},transactions:[],budgets:{},
    localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    document:{getElementById:id=>id==='onboardOverlay'?overlay:id==='obNameInput'?input:null},renderOnboardStep:()=>{},checkFabHint:()=>{},_resyncPush:async()=>{},_autoPush:()=>{},showFabHint:()=>{},setTimeout:()=>0});
  const open=()=>classes.has('open');
  ctx._decideOnboarding();assert.equal(open(),true);
  input.value='דנה';ctx.userSettings.name='דנה';ctx._decideOnboarding();assert.equal(open(),true);
  input=null;ctx.onboardStep=2;ctx._decideOnboarding();assert.equal(open(),true);assert.equal(ctx.onboardStep,2);
  classes.clear();ctx.onboardStep=0;ctx._decideOnboarding();assert.equal(open(),true);
  ctx.skipOnboarding();assert.equal(open(),true);assert.equal(ctx.onboardStep,2);
  ctx.skipOnboarding();assert.equal(open(),false);ctx._decideOnboarding();assert.equal(open(),false);
  store.clear();ctx.userSettings.name='';ctx._decideOnboarding();assert.equal(open(),true);
  ctx.transactions.push({id:1});ctx._decideOnboarding();assert.equal(open(),false);assert.equal(store.has('budget_onboarding'),false);
});
test('visitors in the browser get the install-first step on iPhone and on Android with an install prompt, unless installed or arriving from an advisor link on iPhone',()=>{
  const need=(ua,over={})=>{const store=new Map(over.skip?[['auth_install_skip','1']]:[]);const ctx=functions(['_authNeedsInstall'],{navigator:{userAgent:ua,platform:'iPhone',maxTouchPoints:5,standalone:false,...over},window:{matchMedia:()=>({matches:false}),canPromptInstall:()=>!!over.prompt},_pendingAdvisorRef:()=>over.ref||null,sessionStorage:{getItem:k=>store.get(k)||null}});return ctx._authNeedsInstall();};
  const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari',android='Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile';
  assert.equal(need(iphone),'ios');
  assert.equal(need(iphone,{standalone:true}),false);
  assert.equal(need(iphone,{skip:true}),false);
  assert.equal(need(iphone,{ref:'abc'}),false);
  assert.equal(need(android,{prompt:true}),'android');
  assert.equal(need(android,{prompt:true,ref:'abc'}),'android');
  assert.equal(need(android,{prompt:false}),false);
  assert.equal(need(android,{prompt:true,standalone:true}),false);
  assert.equal(need('Mozilla/5.0 (Windows NT 10.0) Chrome',{platform:'Win32',maxTouchPoints:0,prompt:true}),false);
});

test('a device that shows notifications as on is re-registered when the server lost it, and switched off when the browser lost it',async()=>{
  const run=async({flag=true,sub=true,perm='granted',row=false}={})=>{
    const log={upserts:0,flag:flag?'1':null,unchecked:false};
    const subscription={endpoint:'e1',toJSON:()=>({keys:{p256dh:'p',auth:'a'}})};
    const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:row?{endpoint:'e1'}:null})};
    const ctx=functions(['_resyncPush'],{_pushResyncedFor:null,_cloudUser:{id:'u'},_sb:{from:()=>({...query,upsert:async()=>{log.upserts++;return{}}})},_pushSupported:()=>true,
      localStorage:{getItem:k=>k==='budget_push_on'?log.flag:null,removeItem:k=>{if(k==='budget_push_on')log.flag=null;}},
      navigator:{serviceWorker:{ready:Promise.resolve({pushManager:{getSubscription:async()=>sub?subscription:null}})}},Notification:{permission:perm},
      document:{getElementById:()=>({set checked(v){log.unchecked=!v}})},_renderPushPrefs:()=>{}});
    await ctx._resyncPush();return log;
  };
  assert.equal((await run({flag:false})).upserts,0);
  assert.equal((await run({row:true})).upserts,0);
  const lost=await run({});assert.equal(lost.upserts,1);assert.equal(lost.flag,'1');
  const gone=await run({sub:false});assert.equal(gone.flag,null);assert.equal(gone.upserts,0);
  assert.equal((await run({perm:'denied'})).flag,null);
});

test('apple pay status separates never reached, reached without a payment, and paid',()=>{
  const ctx=functions(['_applePayState','_iosMajor'],{});
  const none=ctx._applePayState({active:true});
  assert.equal(none.cls,' wait');assert.match(none.help,/▶/);assert.match(none.help,/iOS 27/);
  const seen=ctx._applePayState({active:true,last_seen_at:'2026-11-24T10:00:00Z'});
  assert.equal(seen.cls,'');assert.match(seen.head,/הקיצור מחובר/);assert.match(seen.help,/הפעולה האוטומטית מכובה/);
  const paid=ctx._applePayState({active:true,last_seen_at:'2026-11-24T10:00:00Z',last_used_at:'2026-11-24T10:00:00Z'});
  assert.match(paid.sub,/תשלום אחרון נקלט/);assert.equal(paid.help,'');
  assert.equal(ctx._iosMajor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/26.6.2 Mobile/15E148'),26);
  assert.equal(ctx._iosMajor('Mozilla/5.0 (Windows NT 10.0) Version/27'),0);
});

test('apple pay setup turns connected once the server saw the shortcut',async()=>{
  const el={textContent:'',classList:{remove:c=>{el.removed=c;}}};let cleared=0,data={active:true};
  const ctx=functions(['_applePayCheckTest'],{_applePayWatch:1,document:{hidden:false,getElementById:()=>el},_sb:{rpc:async()=>({data})},_cloudUser:{id:'u'},clearInterval:()=>{cleared++;}});
  await ctx._applePayCheckTest();assert.equal(el.textContent,'');assert.equal(cleared,0);
  data={active:true,last_seen_at:'x'};await ctx._applePayCheckTest();
  assert.match(el.textContent,/הקיצור מחובר/);assert.equal(el.removed,'wait');assert.equal(cleared,1);
});

test('expenses of the same day are listed newest first',()=>{
  const ctx=functions(['_byNewest'],{});
  const list=[{id:'fx|2026-11|x',date:'2026-11-25'},{id:1795586759420.7,date:'2026-11-25'},{id:1795590489209.2,date:'2026-11-25'},{id:1795101148978.8,date:'2026-11-19'}];
  assert.deepEqual(list.sort(ctx._byNewest).map(t=>t.id),[1795590489209.2,1795586759420.7,'fx|2026-11|x',1795101148978.8]);
});

test('amounts are shown without agorot, rounded to the nearest shekel',()=>{
  const ctx=functions(['fmt'],{_safeSym:()=>'₪',userSettings:{}});
  assert.equal(ctx.fmt(8.9),'₪9');assert.equal(ctx.fmt(8.1),'₪8');assert.equal(ctx.fmt(12),'₪12');
  assert.equal(ctx.fmt(0.1+0.2+11.7),'₪12');assert.equal(ctx.fmt(-3.2),'₪3');assert.equal(ctx.fmt(0),'₪0');
});

function autoPushContext(permission,active,store={},ua='iPhone'){
  const log={sub:0,asked:0,handlers:[]};
  const Notification={permission,requestPermission:async()=>{log.asked++;Notification.permission='granted';return 'granted';}};
  const ctx=functions(['_autoPush'],{_autoPushFor:null,_cloudUser:{id:'u'},_sb:{rpc:async()=>({data:{active}})},_pushSupported:()=>true,navigator:{userAgent:ua},Notification,
    localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v;}},document:{getElementById:()=>null,addEventListener:(n,f)=>log.handlers.push(f),removeEventListener:()=>{log.handlers.length=0;}},
    _subscribePush:async()=>{log.sub++;},_renderPushPrefs:()=>{},showToast:()=>{}});
  return {ctx,log,store};
}
test('payment notices turn on by themselves once the phone already allowed them',async()=>{
  const a=autoPushContext('granted',true);await a.ctx._autoPush();assert.equal(a.log.sub,1);assert.equal(a.log.asked,0);
});
test('payment notices ask on the first tap, once, and not from the setup buttons',async()=>{
  const a=autoPushContext('default',true);await a.ctx._autoPush();
  assert.equal(a.log.asked,0);assert.equal(a.log.handlers.length,1);
  const tap=a.log.handlers[0];
  tap({target:{closest:()=>({})}});assert.equal(a.log.asked,0);
  tap({target:{closest:()=>null}});await new Promise(r=>setTimeout(r,5));
  assert.equal(a.log.asked,1);assert.equal(a.log.sub,1);assert.equal(a.store.push_auto_asked,'1');
});
test('payment notices stay off without Apple Pay, after a refusal, after an opt out, or off the phone',async()=>{
  for(const a of [autoPushContext('granted',false),autoPushContext('denied',true),autoPushContext('granted',true,{push_opt_out:'1'}),autoPushContext('granted',true,{},'Windows'),autoPushContext('default',true,{push_auto_asked:'1'})]){
    await a.ctx._autoPush();assert.equal(a.log.sub,0);assert.equal(a.log.handlers.length,0);
  }
});

test('the yearly summary starts at the first month with data, and actual income matches the home screen',()=>{
  const calls=[];
  const ctx=functions(['_sumFiguresYear','_sumAddSide','_sumAddCats'],{transactions:[{date:'2026-05-10'},{date:'2026-11-02'}],
    _sumFigures:(y,m)=>{calls.push(m);return {planInc:1,planExp:1,actInc:1,actExp:1,plan:{inc:1,fixed:0,vari:1,sav:0,fixedCats:[],varCats:[]},actual:{inc:1,fixed:0,vari:1,sav:0,fixedCats:[],varCats:[]}};}});
  assert.equal(ctx._sumFiguresYear(2026,10).planInc,7);assert.deepEqual(calls,[4,5,6,7,8,9,10]);
  calls.length=0;ctx._sumFiguresYear(2027,2);assert.deepEqual(calls,[0,1,2]);
  calls.length=0;ctx._sumFiguresYear(2025,11);assert.deepEqual(calls,[11]);
  assert.match(fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),/const actInc=monthlyIncomeFor\(y,m\);/);
});

test('the money left this month on the home screen subtracts what went to savings',()=>{
  assert.match(html,/const remaining=income-total-saved;/);
});

test('savings categories include flagged fixed rows',()=>{
  const ctx=vm.createContext({fixedExpenses:[{id:'קרן השתלמות',savings:true},{id:'דיור'}]});for(const name of ['_savingCats','_isSavingCat'])vm.runInContext(html.match(new RegExp('function '+name+'\\([^]*?\\n?\\}'))[0],ctx);
  assert.deepEqual([...ctx._savingCats()],['הוראת קבע לחסכון','קרן השתלמות']);
  assert.equal(ctx._isSavingCat('דיור'),false);assert.equal(ctx._isSavingCat('קרן השתלמות'),true);
});

test('a goal deposit is saving, and old ones migrate',()=>{
  const ctx=insuranceContext();Object.assign(ctx,{FIXED_CATS:['דיור'],EXPENSE_CATS:[],_CAT_MIGRATE:{},subscriptions:[],userSettings:{}});
  ctx.transactions=[{id:'g1',type:'expense',cat:'חיסכון ליעד',amount:100,goalTx:true,goalId:1}];
  vm.runInContext(html.match(/function _migrateCats\([^]*?\n\}/)[0],ctx);assert.equal(ctx._migrateCats(),true);assert.equal(ctx.transactions[0].type,'saving');
  assert.match(html,/type:'saving',cat:'חיסכון ליעד'/);
});

test('from-salary funds post nothing',()=>{
  const ctx=syncedFixedContext();ctx.fixedExpenses=[{id:'קופת גמל',amount:500,savings:true,fromSalary:true},{id:'תיק מסחר',amount:300,savings:true}];ctx._fxApply();
  assert.equal(ctx.transactions.some(t=>t.cat==='קופת גמל'),false);
  assert.equal(ctx.transactions.find(t=>t.cat==='תיק מסחר').type,'saving');
});

function fundContext(rows,tx=[]){
  const ctx=functions(['_fundStats','_funds','_planValueAt'],{fixedExpenses:rows,transactions:tx,userSettings:{},_curMonthKey:()=>'2026-11',mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0')});
  for(const name of ['_savingCats','_fundPostsTx'])vm.runInContext(html.match(new RegExp('function '+name+'\\([^]*?\\n?\\}'))[0],ctx);
  ctx._fxRow=c=>rows.find(r=>r.id===c);ctx._fxMonthly=c=>+(rows.find(r=>r.id===c)?.amount)||0;return ctx;
}
const fundTx=[{type:'saving',cat:'X',amount:500,date:'2026-10-01'},{type:'saving',cat:'X',amount:500,date:'2026-11-01'},{type:'expense',cat:'X',amount:999,date:'2026-11-02'}];

test('a fund sums its opening balance and saving deposits',()=>{
  const s=fundContext([],fundTx)._fundStats({id:'X',opening:1000,savings:true});
  assert.equal(s.deposited,2000);assert.equal(s.value,null);assert.equal(s.gain,null);
});

test('a from-salary fund grows by its amount every month since it started',()=>{
  const ctx=fundContext([]);
  const s=ctx._fundStats({id:'G',amount:300,fromSalary:true,since:'2026-09',opening:0,savings:true},new Date(2026,10,26));
  assert.equal(s.deposited,900);
});

test('moving a fund to the salary keeps earlier months as account deposits',()=>{
  const ctx=fundContext([],fundTx);
  ctx.userSettings={planHistory:{fixed:{X:{'0000-00':500}},salary:{X:{'0000-00':false,'2026-11':true}}}};
  const s=ctx._fundStats({id:'X',amount:300,fromSalary:true,since:'2026-10',opening:1000,savings:true},new Date(2026,10,26));
  assert.equal(s.deposited,1800);
  assert.equal(ctx._fundPostsTx('X','2026-10'),true);
});

test('the plan history remembers the month a fund moved to the salary',()=>{
  const ctx=functions(['_planValueAt','_planRecord']);
  const next=ctx._planRecord({fixed:{},budgets:{},savings:{X:true}},{fixed:{},budgets:{},savings:{X:'salary'}},'2026-11');
  assert.equal(JSON.stringify(next.salary),JSON.stringify({X:{'0000-00':false,'2026-11':true}}));
});

test('a fund value with a date gives the gain against deposits up to that date',()=>{
  const s=fundContext([],fundTx)._fundStats({id:'X',opening:1000,savings:true,value:2500,valueDate:'2026-10-20'});
  assert.equal(s.value,2500);assert.equal(s.gain,1000);assert.equal(s.deposited,2000);
});

test('a fund value without a date shows no gain',()=>{
  const s=fundContext([],fundTx)._fundStats({id:'X',opening:1000,savings:true,value:2500});
  assert.equal(s.value,2500);assert.equal(s.gain,null);
});

test('funds list the savings rows and the standing order',()=>{
  const ctx=fundContext([{id:'הוראת קבע לחסכון',amount:1000},{id:'תיק מסחר',savings:true,kind:'trading'},{id:'דיור',amount:4000}]);
  assert.deepEqual([...ctx._funds().map(r=>r.id)],['הוראת קבע לחסכון','תיק מסחר']);
  assert.equal(fundContext([{id:'דיור',amount:4000}])._funds().length,0);
});

test('a linked goal takes its progress from the fund, and falls back when the fund is gone',()=>{
  const rows=[{id:'X',savings:true,opening:700}];
  const ctx=functions(['_goalSaved'],{_funds:()=>rows,_fundStats:r=>({deposited:+r.opening,value:r.value??null,gain:null})});
  assert.equal(ctx._goalSaved({saved:100,fund:'X'}),700);
  rows[0].value=900;assert.equal(ctx._goalSaved({saved:100,fund:'X'}),900);
  rows.length=0;assert.equal(ctx._goalSaved({saved:100,fund:'X'}),100);
  assert.equal(ctx._goalSaved({saved:50}),50);
});

test('deleting a fund unlinks its goals and can be undone',()=>{
  const ctx=functions(['deleteFund'],{fixedExpenses:[{id:'X',savings:true,amount:200},{id:'דיור',amount:4000}],goals:[{id:1,name:'רכב',fund:'X'},{id:2,name:'חופשה'}],
    _fxPushMonth:()=>{},saveData:()=>{},renderTxPage:()=>{},renderGoals:()=>{},refreshAll:()=>{},showUndoToast:(_,undo)=>{ctx.undo=undo;}});
  ctx.deleteFund('X');
  assert.equal(ctx.fixedExpenses.some(r=>r.id==='X'),false);assert.equal(ctx.goals[0].fund,undefined);
  ctx.undo();assert.equal(ctx.fixedExpenses.some(r=>r.id==='X'),true);assert.equal(ctx.goals[0].fund,'X');
});

test('a fund from the sheet keeps its fields and stamps the value date',async()=>{
  const ctx=functions(['editFund'],{fixedExpenses:[],goals:[],transactions:[],FUND_KINDS:{standing:'הוראת קבע לחסכון',trading:'תיק מסחר',hishtalmut:'קרן השתלמות',gemel:'קופת גמל',other:'אחר'},
    localISO:()=>'2026-11-30',promptSheet:async()=>['','gemel','800','','5000','5600'],_curMonthKey:()=> '2026-11',_fxPushMonth:()=>{},_fxTxId:(m,c)=>'fx|'+m+'|'+c,saveData:()=>{},renderTxPage:()=>{},renderGoals:()=>{},showToast:()=>{}});
  await ctx.editFund(null);
  const r=ctx.fixedExpenses[0];
  assert.equal(r.id,'קופת גמל');assert.equal(r.savings,true);assert.equal(r.fromSalary,true);assert.equal(r.amount,800);assert.equal(r.opening,5000);assert.equal(r.value,5600);assert.equal(r.since,'2026-11');assert.match(r.valueDate,/^\d{4}-\d{2}-\d{2}$/);
});

test('saving a from-salary fund does not post this month',()=>{
  const ctx=syncedFixedContext();ctx.fixedExpenses=[{id:'קופת גמל',amount:500,savings:true,fromSalary:true}];ctx._fxPushMonth('קופת גמל');
  assert.equal(ctx.transactions.some(t=>t.cat==='קופת גמל'),false);
});

test('new advisor tasks pop a sheet once that leads to the tasks tab',async()=>{
  const shown=[];let go=true;
  const ctx=functions(['_maybeTasksPopup'],{_advisorLink:{status:'active'},_advisorTasks:[{id:'t1',done:false},{id:'t2',done:true}],_advisorSeenSet:()=>new Set(),
    _autoTasks:()=>[{title:'להעלות מסמכים'}],_tasksPopupOpen:false,getComputedStyle:()=>({visibility:'hidden'}),
    document:{querySelector:()=>null,getElementById:id=>id==='page-analytics'?{classList:{contains:()=>false}}:{style:{}}},
    confirmSheet:async o=>{shown.push(o);return go;},showPage:p=>{ctx.page=p;}});
  ctx._maybeTasksPopup();await new Promise(r=>setImmediate(r));
  assert.equal(shown.length,1);assert.equal(shown[0].title,'יש לך משימות חדשות מהיועץ');assert.equal(shown[0].confirmText,'קח אותי למשימות');assert.equal(ctx.page,'analytics');
  ctx._maybeTasksPopup();await new Promise(r=>setImmediate(r));assert.equal(shown.length,1);
  ctx._advisorTasks.push({id:'t3',done:false});ctx._maybeTasksPopup();await new Promise(r=>setImmediate(r));assert.equal(shown.length,2);
});

test('the tasks sheet waits while another screen covers the app',()=>{
  const shown=[];
  const ctx=functions(['_maybeTasksPopup'],{_advisorLink:{status:'active'},_advisorTasks:[{id:'t1',done:false}],_advisorSeenSet:()=>new Set(),_autoTasks:()=>[],_tasksPopupOpen:false,
    getComputedStyle:()=>({visibility:'hidden'}),document:{querySelector:()=>({}),getElementById:()=>({classList:{contains:()=>false},style:{}})},confirmSheet:async o=>{shown.push(o);return false;},showPage:()=>{}});
  ctx._maybeTasksPopup();assert.equal(shown.length,0);
});

test('a personal invite code from the link travels with the advisor request',async()=>{
  const ref='11111111-1111-1111-1111-111111111111',inv='Ab3dEf6hIj9kLm';
  const localStorage=storage({budget_pending_advisor:ref,budget_pending_invite:inv});
  const calls=[];
  const ctx=functions(['_pendingAdvisorRef','_pendingInvite','_doRequestPendingAdvisor','_authRedirectUrl','_authSignupData'],{localStorage,_ADVISOR_REF_RE:/^[0-9a-f-]{36}$/,_INVITE_RE:/^[A-Za-z0-9_-]{12,40}$/,
    _cloudUser:{id:'u',user_metadata:{}},_sb:{rpc:async(n,a)=>{calls.push(a);return {data:'ok',error:null};}},_notifyAdvisorPush:()=>{},showToast:()=>{}});
  assert.equal(ctx._authRedirectUrl(),'https://davidtheking28-oss.github.io/budget-app/?advisor='+ref+'&inv='+inv);
  assert.equal(JSON.stringify(ctx._authSignupData()),JSON.stringify({advisor_ref:ref,invite_ref:inv}));
  await ctx._doRequestPendingAdvisor();
  assert.equal(JSON.stringify(calls),JSON.stringify([{p_advisor:ref,p_invite:inv}]));
  assert.equal(localStorage.getItem('budget_pending_invite'),null);
});

test('the welcome video waits until the advisor approves the client',()=>{
  const localStorage=storage({});let rendered=0;
  const ctx=functions(['onboardNav','_welcomeReady'],{localStorage,_advisorLink:{status:'pending',requested_by_client:true},onboardStep:1,userSettings:{},
    document:{getElementById:()=>({pause:()=>{},style:{setProperty:()=>{}},value:''})},saveSettingsData:()=>{},updateHeaderTitle:()=>{},renderOnboardStep:()=>{rendered++;},finishOnboarding:()=>{}});
  vm.runInContext('var onboardStep=1;',ctx);
  ctx.onboardNav(1);
  assert.equal(vm.runInContext('onboardStep',ctx),3);
  assert.equal(localStorage.getItem('budget_welcome_due'),'1');
  ctx.onboardNav(-1);
  assert.equal(vm.runInContext('onboardStep',ctx),1);
});

test('after approval the welcome video opens once, only for clients who skipped it',()=>{
  const localStorage=storage({budget_welcome_due:'1'});const shown=[];
  const ctx=functions(['_maybeWelcomeVideo','_welcomeReady'],{localStorage,_advisorLink:{status:'active'},
    document:{querySelector:()=>null,getElementById:()=>null,createElement:()=>({style:{},setAttribute(){},querySelector:()=>({onclick:null}),remove(){}}),body:{appendChild:el=>shown.push(el)}}});
  ctx._maybeWelcomeVideo();ctx._maybeWelcomeVideo();
  assert.equal(shown.length,1);
  assert.equal(localStorage.getItem('budget_welcome_due'),null);
  const ctx2=functions(['_maybeWelcomeVideo','_welcomeReady'],{localStorage:storage({}),_advisorLink:{status:'active'},document:{querySelector:()=>null,getElementById:()=>null,body:{appendChild:el=>shown.push(el)}}});
  ctx2._maybeWelcomeVideo();assert.equal(shown.length,1);
});

test('finishing onboarding brings up the advisor tasks right after',()=>{
  assert.match(html,/setTimeout\(\(\)=>\{_maybeWelcomeVideo\(\);_updateTasksBadge\(\);\},2200\);/);
});
test('a client save with newer local settings keeps the average month the advisor copied',async()=>{
  const payloads=[];
  const avgMonths={'2026-11':{from:'2026-11',rows:[{kind:'income',name:'שכר',amount:9000}]}};
  const row={user_id:'alice',updated_at:'2026-11-01T00:00:00Z',settings:{name:'דנה',avgMonths}};
  const query={eq:()=>query,select:()=>query,maybeSingle:async()=>({data:{user_id:'alice'},error:null})};
  const db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:row,error:null})})}),update:p=>{payloads.push(p);return query;}})};
  const ctx=functions(['_settingsBase','_saveSettingsBase','_mergePlanHistory','_mergeList3','_mergeSettings3','_writeBudgetVersion','_doCloudSave'],{
    _sb:db,_cloudUser:{id:'alice'},_activeMode:'personal',_localAccountReady:true,_canWriteLocalData:()=>true,
    localStorage:storage({budget_local_owner:'alice',budget_settings_ts:String(Date.parse('2026-11-02T00:00:00Z'))}),_modeKey:k=>k,_getDataUserId:()=>'alice',
    _cloudSaveInFlight:false,_cloudSaveQueued:false,_syncPending:true,_localSaveVersion:0,_syncFailedNotified:false,
    _syncMeta:{bu:{}},userSettings:{name:'דנה',salary:12000},_renderSyncStatus:()=>{},_syncRetryTimer:null,_missingCols:new Set(),_OPTIONAL_COLS:[],_setSyncState:()=>{},
    _buildMerged:()=>({}),_applyMerged:()=>false,_stableStr:JSON.stringify,_syncCurrentIncome:()=>{},
    scheduleCloudSave:()=>{},showToast:()=>{},refreshAll:()=>{},_DEBUG:false,clearTimeout:()=>{},setTimeout:()=>0,
  });
  await ctx._doCloudSave();
  assert.equal(payloads.at(-1).settings.salary,12000);
  assert.equal(JSON.stringify(payloads.at(-1).settings.avgMonths),JSON.stringify(avgMonths));
});
test('every income source carries to the next months',()=>{
  const src=html.match(/function _incomeSourcesFor\(y,m\)\{.*\}/)[0];
  const history={'0000-00':[{name:'משכורת',amount:8000}],'2026-11':[{name:'משכורת',amount:8055},{name:'סוני',amount:'450',daily:true}]};
  const ctx=vm.createContext({userSettings:{incomeHistory:history,incomeSources:[]},mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0')});
  vm.runInContext(src,ctx);
  const names=(y,m)=>ctx._incomeSourcesFor(y,m).map(s=>s.name).join(',');
  assert.equal(names(2026,10),'משכורת,סוני');
  assert.equal(names(2026,11),'משכורת,סוני');
  assert.equal(names(2027,0),'משכורת,סוני');
  assert.equal(names(2026,9),'משכורת');
});
test('two income sources cannot share a name',()=>{
  const ctx=functions(['_incomeDailyError']);
  assert.ok(ctx._incomeDailyError([{name:'משכורת',amount:1}],{name:' משכורת ',amount:2},-1));
  assert.equal(ctx._incomeDailyError([{name:'משכורת',amount:1}],{name:'משכורת',amount:2},0),'');
  assert.equal(ctx._incomeDailyError([{name:'',amount:1}],{name:'',amount:2},-1),'');
});
test('settings sync keeps both sides edits, key by key and month by month',()=>{
  const ctx=functions(['_mergePlanHistory','_mergeList3','_mergeSettings3'],{_stableStr:v=>JSON.stringify(v)});
  const base={name:'a',carry:false,incomeHistory:{'2026-11':[{amount:1}]}};
  const mine={name:'a',carry:true,incomeHistory:{'2026-11':[{amount:1}]}};
  const theirs={name:'a',carry:false,creditCards:[1],incomeHistory:{'2026-11':[{amount:1}],'2026-12':[{amount:9}]}};
  const out=ctx._mergeSettings3(base,mine,theirs);
  assert.equal(out.carry,true);
  assert.equal(JSON.stringify(out.creditCards),'[1]');
  assert.equal(out.incomeHistory['2026-12'][0].amount,9);
  const stale=ctx._mergeSettings3(base,{...base,incomeHistory:{'2026-11':[{amount:1}],'2026-12':[{amount:1}]}},theirs);
  assert.equal(stale.incomeHistory['2026-12'][0].amount,9);
});

const mkApp=(y,m)=>y+'-'+String(m+1).padStart(2,'0');
const planFns=['_nextMonthKey','_loanScheduled','_loanAt','_loanNow','_loanMoneyPatch','_loanMonthsLeft','_loanEnded','_monthsElapsed','_payCalc','_planValueAt','_planRecord','_planLive','_recordPlan','_planSource','_planFor','_fxFor','_budgetFor','_budgetsFor','_setPlanAmount','_rollPlan','_mergePlanHistory'];
function planCtx(month,extra={}){
  const state={key:month};
  const ctx=functions(planFns,{mk:mkApp,_curMonthKey:()=>state.key,_stableStr:v=>JSON.stringify(v),localISO:()=>state.key+'-05',userSettings:{},budgets:{food:2000},fixedExpenses:[],loans:[],payments:[],subscriptions:[],insurances:[],FIXED_AUTO:{},_localStorageOwner:'guest',_planCloudReady:false,...extra});
  ctx._fxRow=c=>ctx.fixedExpenses.find(r=>r.id===c);
  ctx._fxMonthly=c=>ctx.FIXED_AUTO[c]?ctx.FIXED_AUTO[c]():Number(ctx._fxRow(c)?.amount)||0;
  ctx.go=key=>{state.key=key;};
  return ctx;
}
test('a month rolled offline on old data takes the plan an advisor built for it once the cloud arrives',()=>{
  const roll=(liveFood,localHistory)=>{
    const state={key:'2026-12'};
    const ctx=functions([...planFns,'_mergeSettings3','_mergeList3'],{mk:mkApp,_curMonthKey:()=>state.key,_stableStr:v=>JSON.stringify(v),localISO:()=>'2026-12-05',budgets:{food:liveFood},fixedExpenses:[],loans:[],payments:[],subscriptions:[],insurances:[],FIXED_AUTO:{},_localStorageOwner:'guest',_planCloudReady:true});
    ctx._fxRow=c=>ctx.fixedExpenses.find(r=>r.id===c);
    ctx._fxMonthly=()=>0;
    const base={planApplied:'2026-11',planHistory:{fixed:{},budgets:{food:{'0000-00':1000}}}};
    const local={planApplied:'2026-12',planHistory:localHistory};
    const cloud={planApplied:'2026-11',planHistory:{fixed:{},budgets:{food:{'0000-00':1000,'2026-12':1500}}}};
    vm.runInContext('userSettings='+JSON.stringify(ctx._mergeSettings3(base,local,cloud)),ctx);
    ctx._rollPlan();ctx._recordPlan();
    return [ctx.budgets.food,vm.runInContext('userSettings',ctx).planHistory.budgets.food['2026-12']];
  };
  assert.deepEqual(roll(1000,{fixed:{},budgets:{food:{'0000-00':1000}}}),[1500,1500]);
  assert.deepEqual(roll(1200,{fixed:{},budgets:{food:{'0000-00':1000,'2026-12':1200}}}),[1200,1200]);
});
test('a cloud save moves a rolled month forward with the advisor plan instead of pulling it back',async()=>{
  const payloads=[];
  const row={user_id:'alice',updated_at:'2026-11-01T00:00:00Z',settings:{name:'a',planApplied:'2026-11',planHistory:{fixed:{},budgets:{food:{'0000-00':1000,'2026-12':1500}}}}};
  const query={eq:()=>query,select:()=>query,maybeSingle:async()=>({data:{user_id:'alice'},error:null})};
  const db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:row,error:null})})}),update:p=>{payloads.push(p);return query;}})};
  const ctx=functions([...planFns,'_settingsBase','_saveSettingsBase','_mergeList3','_mergeSettings3','_writeBudgetVersion','_doCloudSave'],{
    mk:mkApp,_curMonthKey:()=>'2026-12',_stableStr:v=>JSON.stringify(v),localISO:()=>'2026-12-01',
    budgets:{food:1000},fixedExpenses:[],transactions:[],loans:[],payments:[],subscriptions:[],insurances:[],FIXED_AUTO:{},_planCloudReady:true,_localStorageOwner:'alice',
    userSettings:{name:'a',planApplied:'2026-12',planHistory:{fixed:{},budgets:{food:{'0000-00':1000}}}},
    _sb:db,_cloudUser:{id:'alice'},_activeMode:'personal',_localAccountReady:true,_canWriteLocalData:()=>true,
    localStorage:storage({budget_local_owner:'alice'}),_modeKey:k=>k,_getDataUserId:()=>'alice',
    _cloudSaveInFlight:false,_cloudSaveQueued:false,_syncPending:true,_localSaveVersion:0,_syncFailedNotified:false,
    _syncMeta:{bu:{}},_renderSyncStatus:()=>{},_syncRetryTimer:null,_missingCols:new Set(),_OPTIONAL_COLS:[],_setSyncState:()=>{},
    _buildMerged:()=>({}),_applyMerged:()=>false,_stampChanges:()=>{},_persistPlan:()=>{},_syncCurrentIncome:()=>{},
    scheduleCloudSave:()=>{},showToast:()=>{},refreshAll:()=>{},_DEBUG:false,clearTimeout:()=>{},setTimeout:()=>0,
  });
  ctx._fxRow=c=>vm.runInContext('fixedExpenses',ctx).find(r=>r.id===c);
  ctx._fxMonthly=()=>0;
  await ctx._doCloudSave();
  assert.equal(payloads.at(-1).settings.planApplied,'2026-12');
  assert.equal(payloads.at(-1).budgets.food,1500);
});
test('rolling the month keeps the posted installment expense with the new amount',()=>{
  const name='עסקאות בתשלומים';
  const ctx=planCtx('2026-12',{FIXED_AUTO:{[name]:()=>350},transactions:[{id:'fx|2026-12|'+name,cat:name,amount:550,date:'2026-12-01',fx:true}],_fundPostsTx:()=>true,_isSavingCat:()=>false,_fxTxId:(m,c)=>'fx|'+m+'|'+c,userSettings:{planApplied:'2026-11',planHistory:{fixed:{[name]:{'0000-00':550,'2026-12':350}},budgets:{}}}});
  vm.runInContext(html.slice(html.indexOf('function _fxUpsert('),html.indexOf('function _fillMissedMonths(')),ctx);
  ctx._rollPlan();
  const posted=vm.runInContext('transactions',ctx);
  assert.equal(posted.length,1);
  assert.equal(posted[0].amount,350);
});
test('a category added this month stays out of a month the advisor already built',()=>{
  const ctx=functions(['_planValueAt','_planRecord']);
  const history={fixed:{},budgets:{food:{'0000-00':2000,'2026-12':1500}}};
  const next=ctx._planRecord(history,{fixed:{},budgets:{food:2000,pets:100},savings:{}},'2026-11');
  assert.equal(ctx._planValueAt(next.budgets.pets,'2026-11'),100);
  assert.equal(ctx._planValueAt(next.budgets.pets,'2026-12'),0);
  assert.equal(ctx._planValueAt(next.budgets.pets,'2027-01'),0);
});
test('deleting a fixed expense also drops its budget so it does not come back as a variable one',()=>{
  const ctx=functions(['_expDeleteManual'],{fixedExpenses:[{id:'gym',amount:200}],budgets:{gym:200,food:900},_fxPushMonth(){},saveData(){},renderTxPage(){},showToast(){}});
  ctx._expDeleteManual('gym');
  assert.equal(JSON.stringify(vm.runInContext('budgets',ctx)),JSON.stringify({food:900}));
  assert.equal(vm.runInContext('fixedExpenses',ctx).length,0);
});
test('renaming a fund renames this month on, and leaves past months as they were',async()=>{
  const transactions=[{id:'fx|2026-10|gemel',cat:'gemel',desc:'gemel',type:'saving',fx:true,amount:500,date:'2026-10-01'},{id:'fx|2026-11|gemel',cat:'gemel',desc:'gemel',type:'saving',fx:true,amount:500,date:'2026-11-01'}];
  const ctx=functions(['editFund'],{fixedExpenses:[{id:'gemel',amount:500,savings:true,kind:'gemel'}],transactions,goals:[],FUND_KINDS:{gemel:'gemel'},_fxRaw:()=>500,promptSheet:async()=>['pension','gemel','500','salary','0',''],_curMonthKey:()=>'2026-11',_fxTxId:(m,c)=>'fx|'+m+'|'+c,_fxPushMonth(){},saveData(){},renderTxPage(){},renderGoals(){},showToast(){},localISO:()=>'2026-11-30'});
  await ctx.editFund('gemel');
  assert.equal(transactions[0].cat,'gemel');
  assert.equal(transactions[0].id,'fx|2026-10|gemel');
  assert.equal(transactions[1].cat,'pension');
  assert.equal(transactions[1].id,'fx|2026-11|pension');
});
test('a budget change in a later month leaves the earlier month as it was',()=>{
  const ctx=planCtx('2026-11');
  assert.equal(ctx._recordPlan(),true);
  assert.equal(ctx._recordPlan(),false);
  ctx.go('2026-12');ctx._rollPlan();ctx.budgets.food=1500;ctx._recordPlan();
  assert.equal(ctx._budgetFor('food','2026-11'),2000);
  assert.equal(ctx._budgetFor('food','2026-12'),1500);
  assert.equal(ctx._budgetFor('food','2027-01'),1500);
});
test('a planned future amount takes over when its month arrives',()=>{
  const ctx=planCtx('2026-11',{userSettings:{planApplied:'2026-11',planHistory:{fixed:{},budgets:{food:{'0000-00':2000,'2026-12':1500}}}}});
  assert.equal(ctx._budgetFor('food','2026-12'),1500);
  assert.equal(ctx._rollPlan(),false);
  ctx.go('2026-12');
  assert.equal(ctx._recordPlan(),false);
  assert.equal(ctx._rollPlan(),true);
  assert.equal(ctx.budgets.food,1500);
  assert.equal(ctx._budgetFor('food','2026-11'),2000);
});
test('loan payments follow the monthly plan and the balance walks down',()=>{
  const name='החזר הלוואות + חיוב קבוע';
  const loan={id:1,monthly:2000,remaining:4000,asOf:'2026-11-10',schedule:{'2026-12':1500}};
  const ctx=planCtx('2026-11',{loans:[loan],FIXED_AUTO:{[name]:()=>0}});
  const monthly=key=>ctx._planSource(name,key);
  assert.equal(monthly('2026-12'),1500);assert.equal(monthly('2027-01'),1500);assert.equal(monthly('2027-02'),1000);assert.equal(monthly('2027-03'),0);
  assert.equal(ctx._loanAt(loan,'2026-12').remaining,2500);
  ctx.go('2027-01');
  assert.equal(ctx._loanNow(loan).remaining,1000);
  assert.equal(JSON.stringify(ctx._loanMoneyPatch(loan,1500,1000)),'{}');
  assert.equal(ctx._loanAt({...loan,...ctx._loanMoneyPatch(loan,500,1000)},'2027-01').remaining,2000);
  assert.equal(ctx._loanMoneyPatch(loan,1500,900).asOf,'2027-01-05');
});
test('plan history merge keeps months from both sides and trusts the cloud for new ones',()=>{
  const ctx=planCtx('2026-11');
  const base={fixed:{},budgets:{food:{'0000-00':2000}}};
  const stale={fixed:{},budgets:{food:{'0000-00':2000,'2026-11':2000}}};
  const cloud={fixed:{},budgets:{food:{'0000-00':2000,'2026-11':1800,'2026-12':1500}}};
  const out=ctx._mergePlanHistory(base,stale,cloud);
  assert.equal(out.budgets.food['2026-11'],1800);assert.equal(out.budgets.food['2026-12'],1500);
  const edited=ctx._mergePlanHistory(cloud,{fixed:{},budgets:{food:{...cloud.budgets.food,'2026-11':1700}}},cloud);
  assert.equal(edited.budgets.food['2026-11'],1700);
});
test('a typed amount in an automatic category without source items is kept in the history',()=>{
  const ctx=planCtx('2026-11',{fixedExpenses:[{id:'ביטוחים',amount:385}],FIXED_AUTO:{'ביטוחים':()=>0}});
  ctx._recordPlan();
  assert.equal(ctx.userSettings.planHistory.fixed['ביטוחים']['0000-00'],385);
});
test('a signed-in device does not invent a history before the cloud has loaded',()=>{
  const ctx=planCtx('2026-12',{_localStorageOwner:'u1',budgets:{}});
  assert.equal(ctx._recordPlan(),false);
  assert.equal(ctx.userSettings.planHistory,undefined);
  ctx._planCloudReady=true;
  assert.equal(ctx._recordPlan(),true);
});
test('an edit made before the month rolled is kept over the planned amount',()=>{
  const ctx=planCtx('2026-12',{budgets:{food:1800,pets:100},userSettings:{planApplied:'2026-11',planHistory:{fixed:{},budgets:{food:{'0000-00':2000,'2026-12':1200},pets:{'0000-00':100,'2026-12':50}}}}});
  ctx._rollPlan();
  assert.equal(ctx.budgets.food,1800);
  assert.equal(ctx.budgets.pets,50);
});
test('a device whose clock is behind does not write into the earlier month',()=>{
  const history={fixed:{},budgets:{food:{'0000-00':1000,'2026-12':1200}}};
  const ctx=planCtx('2026-11',{budgets:{food:1200},userSettings:{planApplied:'2026-12',planHistory:history}});
  assert.equal(ctx._recordPlan(),false);
  assert.equal(ctx._budgetFor('food','2026-10'),1000);
  assert.equal(ctx.userSettings.planHistory.budgets.food['2026-11'],undefined);
});
test('a skipped month counts a paid-off loan even without a stored row',()=>{
  const name='החזר הלוואות + חיוב קבוע';
  const ctx=planCtx('2027-02',{loans:[{id:1,monthly:1000,remaining:1000,asOf:'2026-11-10'}],FIXED_AUTO:{[name]:()=>0},userSettings:{planApplied:'2026-11',planHistory:{fixed:{[name]:{'0000-00':1000}},budgets:{}}}});
  ctx._rollPlan();
  assert.equal(ctx._fxFor(name,'2027-01'),0);
});
test('a renamed category does not come back from a stale device',()=>{
  const ctx=planCtx('2027-01');
  const base={fixed:{},budgets:{food:{'0000-00':400,'2026-12':500}}};
  const cloud={fixed:{},budgets:{groceries:{'0000-00':400,'2026-12':500},food:{'0000-00':0}}};
  const out=ctx._mergePlanHistory(base,base,cloud);
  assert.equal(JSON.stringify(out.budgets.food),JSON.stringify({'0000-00':0}));
  assert.equal(out.budgets.groceries['2026-12'],500);
});
function monthCtx(month,extra={}){
  const ctx=planCtx(month,{transactions:[],_syncMeta:{del:{tx:{}}},navigator:{onLine:true},_fillMissedMonths:()=>false,...extra});
  for(const name of ['_fxApply','_fxUpsert','_fxTxId','_fundPostsTx','_varCatsFor','_fundStats']){
    const match=html.match(new RegExp('function '+name+'\\([^]*?\\n\\}'));
    assert.ok(match,'missing '+name);
    require('node:vm').runInContext(match[0],ctx);
  }
  ctx._isSavingCat=()=>false;ctx._persistPlan=()=>{};
  ctx.getEffectiveFixedCats=()=>ctx.fixedExpenses.map(r=>r.id);
  return ctx;
}
const rentPlan=()=>({planApplied:'2026-11',planHistory:{fixed:{rent:{'0000-00':3000,'2026-12':3500}},budgets:{}}});
test('a signed-in app does not post a new month before the plan for it arrived',()=>{
  const ctx=monthCtx('2026-12',{_localStorageOwner:'u1',fixedExpenses:[{id:'rent',amount:3000}],userSettings:rentPlan()});
  assert.equal(ctx._fxApply(),false);
  assert.equal(ctx.transactions.length,0);
});
test('offline the app moves to the new month and posts the planned amount',()=>{
  const ctx=monthCtx('2026-12',{_localStorageOwner:'u1',navigator:{onLine:false},fixedExpenses:[{id:'rent',amount:3000}],userSettings:rentPlan()});
  assert.equal(ctx._fxApply(),true);
  assert.equal(ctx.transactions[0].amount,3500);
});
test('rolling the month corrects a standing expense already posted with the old amount',()=>{
  const ctx=monthCtx('2026-12',{fixedExpenses:[{id:'rent',amount:3000}],userSettings:rentPlan(),transactions:[{id:'fx|2026-12|rent',cat:'rent',amount:3000}]});
  ctx._rollPlan();
  assert.equal(ctx.transactions[0].amount,3500);
});
test('a category removed later stays in the earlier month',()=>{
  const ctx=monthCtx('2026-12',{userSettings:{planHistory:{fixed:{},budgets:{pets:{'0000-00':700,'2026-12':0},rent:{'0000-00':3000}}}},budgets:{}});
  ctx.getEffectiveExpenseCats=()=>['food'];ctx._fixedCatsFor=()=>['rent'];
  assert.equal(JSON.stringify(ctx._varCatsFor('2026-11')),JSON.stringify(['food','pets']));
  assert.equal(JSON.stringify(ctx._varCatsFor('2026-12')),JSON.stringify(['food']));
});
test('a removed salary fund keeps counting as salary deducted',()=>{
  const ctx=monthCtx('2026-12',{userSettings:{planHistory:{fixed:{},budgets:{},savings:{gemel:'salary'}}}});
  assert.equal(ctx._fundPostsTx('gemel'),false);
});
test('a salary fund counts each past month at its own amount',()=>{
  const ctx=monthCtx('2026-12',{userSettings:{planHistory:{fixed:{gemel:{'0000-00':800,'2026-12':1000}},budgets:{}}}});
  const stats=ctx._fundStats({id:'gemel',fromSalary:true,since:'2026-01',amount:1000},new Date(2026,11,5));
  assert.equal(stats.deposited,11*800+1000);
});
test('adding an interest rate does not rewrite the months already paid',()=>{
  const ctx=planCtx('2027-03');
  const patch=ctx._loanMoneyPatch({monthly:1000,remaining:20000,asOf:'2026-11-10'},1000,16000,12);
  assert.equal(patch.remaining,16000);assert.equal(patch.asOf,'2027-03-05');
});

test('fixed expense names with quote marks keep their id and linked transaction',()=>{
  const ctx=functions(['_sanitizeIds']);
  const bundle={fixed_expenses:[{id:"ג'ים"},{id:'מע"מ'}],transactions:[{id:"fx|2026-12|ג'ים",amount:1,date:'2026-12-01'}],goals:[{id:"<img>"}]};
  ctx._sanitizeIds(bundle);
  assert.deepEqual(bundle.fixed_expenses.map(r=>r.id),["ג'ים",'מע"מ']);assert.equal(bundle.transactions[0].id,"fx|2026-12|ג'ים");assert.equal(typeof bundle.goals[0].id,'number');
});
test('automatic restore outranks cloud deletions and removes items added since',async()=>{
  const snapshot={ts:Date.now(),data:{budget_tx:'[{"id":"back","u":1}]'}};
  const ctx=autoRestoreContext(snapshot,storage({budget_autobackup:JSON.stringify(snapshot),budget_tx:'[{"id":"later"}]',budget_sync_meta:JSON.stringify({del:{tx:{back:5}},bu:{}})}));
  await ctx.window.restoreAutoBackup();
  const meta=JSON.parse(ctx.localStorage.getItem('budget_sync_meta'));
  assert.equal(meta.del.tx.back,undefined);assert.ok(meta.del.tx.later>0);
  assert.ok(JSON.parse(ctx.localStorage.getItem('budget_tx'))[0].u>5);assert.equal(ctx.localStorage.getItem('budget_sync_pending'),'1');
});
test('reset empties the cloud row with tombstones and leaves advisor data alone',async()=>{
  let written;
  const row={updated_at:'2026-11-01T00:00:00Z',transactions:[{id:'t1'}],budgets:{Food:5},assets:[{id:'a'}]};
  const ctx=functions(['_wipeCloudBudget','_mergeMeta','_emptyMeta'],{_cloudUser:{id:'u'},_activeMode:'personal',_cloudSaveTimer:null,clearTimeout:()=>{},_syncMeta:null,_missingCols:new Set(),_saveSettingsBase:()=>{},
    _sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:row})})})})},_writeBudgetVersion:async payload=>{written=payload;return {};}});
  assert.equal(await ctx._wipeCloudBudget(),true);
  assert.equal(written.transactions.length,0);assert.ok(written.sync_meta.del.tx.t1);assert.ok(written.sync_meta.del.budgets.Food);assert.equal('assets' in written,false);
});
test('a failed household lookup never falls back to the member own row',async()=>{
  const answer={data:null,error:{message:'offline'}};
  const make=values=>functions(['_loadHousehold','_getDataUserId'],{localStorage:storage(values),_cloudUser:{id:'me'},_householdOwner:null,_householdFor:null,_cloudHousehold:null,_sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>answer})})})}});
  const unknown=make({});await unknown._loadHousehold();assert.equal(unknown._getDataUserId(),undefined);
  const cached=make({household_owner_cache:JSON.stringify({uid:'me',owner:'partner'})});await cached._loadHousehold();assert.equal(cached._getDataUserId(),'partner');
});

test('a member whose sharing was cancelled drops the shared budget instead of copying it',async()=>{
  const make=values=>{
    let reloads=0;
    const ctx=functions(['_loadHousehold','_forgetLocalBudget','_getDataUserId','_hasUnsyncedBudget'],{localStorage:storage(values),_cloudUser:{id:'me'},_householdOwner:null,_householdFor:null,_cloudHousehold:null,_localAccountReady:true,_cloudSaveTimer:null,clearTimeout,location:{reload:()=>{reloads++;}},_sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})})}),auth:{getSession:async()=>({data:{session:{user:{id:'me'}}}})}}});
    return {ctx,reloads:()=>reloads};
  };
  for(const mark of [{budget_shared_owner:'partner'},{household_owner_cache:JSON.stringify({uid:'me',owner:'partner'})}]){
    const gone=make({budget_local_owner:'me',budget_tx:'[1]',...mark});
    await gone.ctx._loadHousehold();
    assert.equal(gone.reloads(),1);
    assert.equal(gone.ctx.localStorage.getItem('budget_tx'),null);
    assert.equal(gone.ctx._getDataUserId(),undefined);
  }
  const solo=make({budget_local_owner:'me',budget_tx:'[1]'});
  await solo.ctx._loadHousehold();
  assert.equal(solo.reloads(),0);
  assert.equal(solo.ctx.localStorage.getItem('budget_tx'),'[1]');
});

test('joining a shared budget saves the personal one first and never carries it over',async()=>{
  const run=async({pending})=>{
    const calls=[];
    const ctx=functions(['joinHousehold','_hasUnsyncedBudget','_forgetLocalBudget','_getDataUserId'],{localStorage:storage({budget_tx:'[1]'}),document:{getElementById:()=>({value:'ABCD12345'})},confirmSheet:async()=>true,showToast:()=>{},_flushLocalSave:()=>{},_doCloudSave:async()=>{calls.push('save');},_syncPending:pending,_cloudUser:{id:'me'},_householdFor:'me',_householdOwner:null,_localAccountReady:true,_cloudSaveTimer:null,clearTimeout,location:{reload:()=>calls.push('reload')},_sb:{rpc:async()=>{calls.push('join');return {data:true,error:null};}}});
    await ctx.joinHousehold();
    return {calls,tx:ctx.localStorage.getItem('budget_tx')};
  };
  assert.deepEqual(await run({pending:false}),{calls:['save','join','reload'],tx:null});
  assert.deepEqual(await run({pending:true}),{calls:['save'],tx:'[1]'});
});
test('another device of a new member drops its personal copy once it is safely saved',async()=>{
  let saved=0,reloads=0;
  const ctx=functions(['_loadHousehold','_forgetLocalBudget','_getDataUserId','_hasUnsyncedBudget'],{localStorage:storage({budget_local_owner:'me',budget_shared_owner:'self',budget_tx:'[1]',budget_sync_pending:'1'}),_cloudUser:{id:'me'},_householdOwner:null,_householdFor:null,_cloudHousehold:null,_localAccountReady:true,_cloudSaveTimer:null,clearTimeout,location:{reload:()=>{reloads++;}},_sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{owner_id:'partner'},error:null})})})}),auth:{getSession:async()=>({data:{session:{user:{id:'me'}}}})}}});
  ctx._doCloudSave=async()=>{saved++;assert.equal(ctx._getDataUserId(),'me');if(saved>1)ctx.localStorage.setItem('budget_sync_pending','0');};
  await ctx._loadHousehold();
  assert.deepEqual([reloads,ctx.localStorage.getItem('budget_tx'),ctx._getDataUserId()],[0,'[1]',undefined]);
  await ctx._loadHousehold();
  assert.deepEqual([reloads,ctx.localStorage.getItem('budget_tx')],[1,null]);
});

test('two devices copying the same recurring row get the same id, which stays short',()=>{
  const ctx=functions(['_recurId','_sanitizeIds']);
  let t={id:1759000000000.123};
  for(const month of ['2026-12','2027-01','2027-02'])t={id:ctx._recurId(month,t)};
  assert.equal(t.id,'rc|2027-02|1759000000000.123');
  const bundle={transactions:[{...t,amount:1,date:'2027-02-01'}]};ctx._sanitizeIds(bundle);assert.equal(bundle.transactions[0].id,t.id);
});
test('income owned by a source with a day, or removed from the plan, is not copied forward',()=>{
  const ctx=functions(['_ownedByIncomeSource'],{userSettings:{incomeSources:[{name:'Salary',day:'10'},{name:'Rent'}],incomeHistory:{'2026-11':[{name:'Old job'}]}}});
  const owned=desc=>ctx._ownedByIncomeSource({type:'income',desc});
  assert.equal(owned('Salary'),true);assert.equal(owned('Old job'),true);assert.equal(owned('Rent'),false);assert.equal(owned('Gift'),false);
  assert.equal(ctx._ownedByIncomeSource({type:'expense',desc:'Salary'}),false);
});

function missedMonthContext(){
  const ctx=syncedFixedContext();
  ctx._curMonthKey=()=> '2027-01';ctx._localStorageOwner='guest';ctx._planCloudReady=false;ctx.loans=[];ctx.payments=[];ctx.FIXED_AUTO={};ctx.FIXED_CATS=['חשמל'];
  ctx._planFor=(kind,cat,key,live)=>live;ctx._planSource=()=>null;
  ctx._nextMonthKey=k=>{const [y,m]=k.split('-').map(Number);return m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');};
  ctx._incomeSourcesFor=()=>[{name:'Salary',amount:'100',day:'31'}];ctx._ownedByIncomeSource=t=>t.desc==='Salary';
  for(const name of ['_recurId','_prevMonthKey'])vm.runInContext(html.match(new RegExp('function '+name+'\\([^\\n]*\\}'))[0],ctx);
  ctx.localStorage=storage();ctx._modeKey=k=>k;
  for(const name of ['_anchorDay','_recurDay','_incomeTxId','_incomeSettled','_incomePosted','_pendingIncomeSources'])vm.runInContext(html.match(new RegExp('function '+name+'\\([^]*?\\n\\}'))[0],ctx);
  ctx.fixedExpenses=[{id:'חשמל',amount:420}];
  ctx.transactions=[{id:'fx|2026-11|חשמל',type:'expense',cat:'חשמל',amount:420,date:'2026-11-01',fx:true},{id:7,type:'expense',cat:'x',desc:'gym',amount:50,date:'2026-11-15',recurring:true}];
  return ctx;
}
test('a month nobody opened the app in still gets fixed expenses, salary and recurring rows, once',()=>{
  const ctx=missedMonthContext();
  assert.equal(ctx._fillMissedMonths(),true);
  const dec=ctx.transactions.filter(t=>t.date.startsWith('2026-12')).map(t=>t.id).sort();
  const salary=ctx._incomeTxId('2026-12','Salary');
  assert.deepEqual(dec,['fx|2026-12|חשמל','rc|2026-12|7',salary]);
  assert.equal(ctx.transactions.find(t=>t.id===salary).date,'2026-12-31');
  assert.equal(ctx._fillMissedMonths(),false);
});
test('missed months are not invented before the cloud copy arrives or after a deletion',()=>{
  const waiting=missedMonthContext();waiting._localStorageOwner='user';assert.equal(waiting._fillMissedMonths(),false);
  const deleted=missedMonthContext();deleted._syncMeta.del.tx={'fx|2026-12|חשמל':1,'rc|2026-12|7':1,'ri|2026-12|0':1};assert.equal(deleted._fillMissedMonths(),false);
});

test('a day-31 row comes back to the 31st after a short month, unless the user moved it',()=>{
  const ctx=functions(['_anchorDay','_recurDay','_addMonths']);
  let t={date:'2026-12-31'};const dates=[];
  for(const month of ['2027-01','2027-02','2027-03','2027-04','2027-05']){t=ctx._recurDay(t,month);dates.push(t.date.slice(8));}
  assert.deepEqual(dates,['31','28','31','30','31']);
  assert.equal(ctx._recurDay({date:'2027-02-10',anchorDay:31},'2027-03').date,'2027-03-10');
  assert.equal(ctx._addMonths(new Date(2026,10,29),3).getMonth(),1);
});
test('settings lists edited on two devices keep both sides and honour removals',()=>{
  const ctx=functions(['_stableStr','_mergeList3']);
  assert.deepEqual(Array.from(ctx._mergeList3(['a','b'],['a','b','mine'],['a','theirs'])),['a','theirs','mine']);
  assert.deepEqual(Array.from(ctx._mergeList3([{id:1,match:'x'}],[{id:1,match:'y'}],[{id:1,match:'x'},{id:2,match:'z'}]),r=>r.match),['y','z']);
});

test('goal months count down from the month they were set',()=>{
  const ctx=functions(['_monthsElapsed','_goalMonthsLeft'],{_curMonthKey:()=> '2027-03'});
  assert.equal(ctx._goalMonthsLeft({months:12,since:'2026-12'}),9);assert.equal(ctx._goalMonthsLeft({months:2,since:'2026-12'}),0);assert.equal(ctx._goalMonthsLeft({months:12}),12);
});
test('a loan with a balance stays open when the month counter ran out, without one the counter decides',()=>{
  const ctx=functions(['_loanEnded'],{_curMonthKey:()=> '2027-03',_loanMonthsLeft:()=>0,_loanAt:l=>({remaining:l.remaining??null,ended:false})});
  assert.equal(ctx._loanEnded({remaining:1000}),false);assert.equal(ctx._loanEnded({}),true);
});

test('an empty loan payment is derived from balance, rate and months',()=>{
  const ctx=functions(['_loanPayment'],{Math,Number});
  assert.equal(ctx._loanPayment(1200,0,12),100);assert.equal(ctx._loanPayment(100000,6,60),1933.29);assert.equal(ctx._loanPayment(1000,0,0),0);
});

test('a salary imported under the bank name is not counted again',()=>{
  const ctx=functions(['_pendingIncomeSources']);
  const sources=[{name:'משכורת',amount:'12000',day:'10'},{name:'קצבה',amount:'200',day:'20'}];
  const pending=(incomes)=>Array.from(ctx._pendingIncomeSources(sources,incomes),s=>s.name);
  assert.deepEqual(pending([{desc:'משכורת חברת אלפא',amount:12150,date:'2026-12-09'}]),['קצבה']);
  assert.deepEqual(pending([{desc:'מתנה',amount:12000,date:'2026-12-25'}]),['משכורת','קצבה']);
  assert.deepEqual(pending([{desc:'בונוס',amount:3000,date:'2026-12-10'}]),['משכורת','קצבה']);
});

test('personal and platform business categories match',()=>{
  const platform=fs.readFileSync(path.join(__dirname,'..','advisor-app','src','categories.js'),'utf8');
  for(const name of ['EXPENSE_CATS_BUSINESS','INCOME_CATS_BUSINESS','FIXED_CATS_BUSINESS']){
    const read=text=>text.match(new RegExp('const '+name+'\\s*=\\s*(\\[[^\\]]*\\])'))[1];
    assert.equal(read(html),read(platform),name);
  }
});

test('the salary that comes from the business keeps its mark and cannot be renamed or removed',async()=>{
  const ctx=functions(['_cloneSources','_isBusinessSalary','_expDeleteIncome']);
  const list=ctx._cloneSources([{name:'משכורת מהעסק',amount:9000,fromBusiness:true}]);
  assert.equal(list[0].fromBusiness,true);
  let toast='',committed=0;Object.assign(ctx,{_incomeWorkList:()=>list,showToast:m=>{toast=m},_incomeCommit:()=>committed++});
  ctx._expDeleteIncome(0);
  assert.equal(committed,0);assert.equal(list.length,1);assert.match(toast,/מהעסק/);
});

function switchContext(stored,over={}){
  const calls={save:0,cloud:0,sched:0};
  const ctx=functions(['_modeKey','switchMode','_closeUndoToast'],{
    _deleteTimer:null,localStorage:storage(stored),_activeMode:'personal',_syncPending:false,_cloudSaveTimer:null,_cloudSaveQueued:true,
    _cloudUser:{id:'u'},_sb:{},navigator:{onLine:true},transactions:[],goals:[],subscriptions:[],budgets:{},loans:[],payments:[],fixedExpenses:[],insurances:[],
    userSettings:{},_syncMeta:{},_planCloudReady:true,clearTimeout(){},setTimeout:()=>0,Promise,
    _flushLocalSave(){},_doCloudSave(){calls.save++;},_loadFromCloud(){calls.cloud++;},scheduleCloudSave(){calls.sched++;},
    _readStored:(key,fallback)=>JSON.parse(storage(stored).getItem(key)||'null')??fallback,
    _seedIncomeHistory(){},_syncCurrentIncome(){},_loadSyncMeta:()=>({}),_rebuildShadow(){},_canWriteLocalData:()=>false,
    updateModeSwitcher(){},refreshAll(){},_renderSyncStatus(){},showToast(){},document:{getElementById:()=>null,body:{inert:false}},...over});
  return {ctx,calls};
}
test('switching to business mode reads that mode\'s own pending-save flag',()=>{
  const {ctx,calls}=switchContext({budget_sync_pending:'0',budget_sync_pending_business:'1'});
  ctx.switchMode('business');
  assert.equal(ctx._activeMode,'business');
  assert.equal(ctx._syncPending,true);
  assert.equal(calls.sched,1);
});
test('switching to a mode with nothing pending does not schedule a save',()=>{
  const {ctx,calls}=switchContext({budget_sync_pending:'1',budget_sync_pending_business:'0'});
  ctx._syncPending=true;
  ctx.switchMode('business');
  assert.equal(ctx._syncPending,false);
  assert.equal(calls.sched,0);
});
test('switching modes pushes the old mode\'s unsynced changes before the new mode loads',()=>{
  const {ctx,calls}=switchContext({});
  ctx._syncPending=true;
  ctx.switchMode('business');
  assert.equal(calls.save,1);
  assert.equal(ctx._cloudSaveQueued,false);
});
test('switching modes closes an open undo, so the item cannot return into the other account',()=>{
  const {ctx}=switchContext({});
  let committed='',shown=true;
  Object.assign(ctx,{_deleteTimer:7,_undoFn:()=>{},_pendingCommitFn:()=>{committed=ctx._activeMode;},document:{getElementById:()=>({classList:{contains:()=>false,remove:()=>{shown=false;}}})}});
  ctx.switchMode('business');
  assert.equal(committed,'personal');
  assert.equal(shown,false);
  assert.equal(ctx._undoFn,null);
  assert.equal(ctx._deleteTimer,null);
});
test('while the old account is still uploading the screen is locked, so nothing typed lands in the other account',async()=>{
  let finish;
  const {ctx}=switchContext({},{_doCloudSave:()=>new Promise(r=>{finish=r;})});
  ctx._syncPending=true;
  ctx.switchMode('business');
  assert.equal(ctx._activeMode,'personal');
  assert.equal(ctx.document.body.inert,true);
  finish();
  await new Promise(r=>setImmediate(r));
  assert.equal(ctx._activeMode,'business');
  assert.equal(ctx.document.body.inert,false);
});
test('switching modes drops the advisor figures of the old account and refills an open settings page',()=>{
  const seen=[];
  const {ctx}=switchContext({budget_settings_business:'{"name":"biz"}'},{document:{getElementById:id=>id==='page-settings'?{classList:{contains:()=>true}}:null,body:{}},_shareAvatar:()=>false});
  Object.assign(ctx,{_advisorAssets:[{amount:1}],_advisorOverdraft:{balance:5},_advisorMortgage:{principal:9},openSettings:()=>seen.push(ctx.userSettings.name)});
  ctx.switchMode('business');
  assert.equal(ctx._advisorAssets.length,0);
  assert.equal(ctx._advisorOverdraft.balance,0);
  assert.equal(ctx._advisorMortgage,null);
  assert.deepEqual(seen,['biz']);
});
test('cancelling the decline window leaves the meeting as it was, an empty reason still declines',async()=>{
  const sent=[];
  const ctx=functions(['_respondMeeting'],{document:{querySelector:()=>null},showToast(){},_loadMeetingAlerts(){},_pollAdvisorItems(){},_sb:{rpc:async(n,a)=>{sent.push(a);return{};}},promptSheet:async()=>null});
  await ctx._respondMeeting('m','declined');
  assert.equal(sent.length,0);
  ctx.promptSheet=async()=>'';
  await ctx._respondMeeting('m','declined');
  assert.equal(sent[0].p_status,'declined');
  assert.equal(sent[0].p_decline_note,null);
});
test('switching modes offline or signed out does not try to push',()=>{
  const {ctx,calls}=switchContext({},{navigator:{onLine:false}});
  ctx._syncPending=true;
  ctx.switchMode('business');
  assert.equal(calls.save,0);
});
test('switching to the mode that is already active does nothing',()=>{
  const {ctx,calls}=switchContext({});
  ctx._syncPending=true;
  ctx.switchMode('personal');
  assert.equal(calls.save,0);
  assert.equal(ctx._syncPending,true);
});
test('removing the business mark is saved as an explicit no, so an older copy cannot bring it back',()=>{
  const ctx=functions(['_incomeFromPrompt','_cloneSources']);
  assert.equal(ctx._incomeFromPrompt(['משיכה','7000','1',''],{ofBusiness:true}).ofBusiness,false);
  assert.equal(ctx._cloneSources([{name:'a',ofBusiness:false}])[0].ofBusiness,false);
  assert.equal('ofBusiness' in ctx._cloneSources([{name:'a'}])[0],false);
});
test('an offline edit on the side that was left is uploaded without touching the open side',async()=>{
  const localStorage=storage({budget_sync_pending_business:'1',budget_tx_business:'[{"id":2,"u":5}]',budget_tx:'[{"id":9}]'});
  let written;
  const row={user_id:'u1',updated_at:'2026-01-01T00:00:00Z',transactions:[{id:9}],business:{transactions:[{id:1,u:1}],assets:['kept']}};
  const ctx=functions(['_emptyMeta','_mergeMeta','_mergeArrays','_mergeBudgets','_sanitizeIds','_writeBudgetVersion','_readStored','_pushOtherSide'],{
    localStorage,_activeMode:'personal',_cloudUser:{id:'u1'},navigator:{onLine:true},_canWriteLocalData:()=>true,_getDataUserId:()=>'u1',_cloudSaveInFlight:false,_cloudSaveQueued:false,_missingCols:new Set(),_renderSyncStatus:()=>{},refreshAll:()=>{},
    _sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:row,error:null})})}),update:p=>{written=p;const q={eq:()=>q,is:()=>q,select:()=>q,maybeSingle:async()=>({data:{},error:null})};return q;}})}
  });
  await ctx._pushOtherSide();
  assert.deepEqual(Array.from(written.business.transactions,t=>t.id),[1,2]);
  assert.deepEqual(Array.from(written.business.assets),['kept']);
  assert.equal('transactions' in written,false);
  assert.equal(localStorage.getItem('budget_sync_pending_business'),'0');
  assert.equal(localStorage.getItem('budget_tx'),'[{"id":9}]');
});
test('one profile picture is shared by the personal and business modes',()=>{
  const ctx=functions(['_shareAvatar'],{userSettings:{}});
  const share=(mine,other,fromPersonal)=>{ctx.userSettings=mine;return [ctx._shareAvatar(other,fromPersonal),ctx.userSettings.avatar];};
  assert.deepEqual(share({},{avatar:'home'},true),[true,'home']);
  assert.deepEqual(share({avatar:'biz'},{avatar:'home'},true),[true,'home']);
  assert.deepEqual(share({avatar:'home'},{avatar:'biz'},false),[false,'home']);
  assert.deepEqual(share({avatar:'old',avatarTs:1},{avatar:'new',avatarTs:2},false),[true,'new']);
  assert.deepEqual(share({avatar:'new',avatarTs:2},{avatar:'old',avatarTs:1},true),[false,'new']);
  assert.deepEqual(share({avatar:'old'},{avatar:'',avatarTs:3},false),[true,'']);
  assert.deepEqual(share({avatar:'',avatarTs:3},{avatar:'old'},true),[false,'']);
  assert.deepEqual(share({avatar:'same',avatarTs:3},{avatar:'same',avatarTs:3},true),[false,'same']);
});
test('every built-in category has its own emoji',()=>{
  const lists=['EXPENSE_CATS','FIXED_CATS','FIXED_CATS_BUSINESS','EXPENSE_CATS_BUSINESS','INCOME_CATS_BUSINESS','INCOME_CATS'];
  const ctx=vm.createContext({});
  vm.runInContext(html.match(/const CAT_ICONS=\{[^]*?\n\};/)[0]+html.match(/function catIcon\(.*/)[0]+lists.map(n=>html.match(new RegExp('const '+n+' *=\\[.*?\\];'))[0]).join('')+'globalThis.missing=['+lists.join(',')+"].flat().filter(c=>catIcon(c)==='🏷️')",ctx);
  assert.equal(JSON.stringify(ctx.missing),'[]');
});

test('a sign-in link cannot swap the account that is already signed in',()=>{
  const token=sub=>'h.'+Buffer.from(JSON.stringify({sub})).toString('base64url')+'.s';
  const toasts=[];
  const accept=user=>functions(['_acceptUrlSession'],{AUTH_STORAGE_KEY:'k',atob,showToast:t=>toasts.push(t),history:{replaceState(){}},location:{pathname:'/',search:''},localStorage:storage(user?{k:JSON.stringify({user:{id:user}})}:{})})._acceptUrlSession;
  assert.equal(accept('me')(null,{access_token:token('attacker')}),false);
  assert.equal(toasts.length,1);
  assert.equal(accept('me')(null,{access_token:token('me')}),true);
  assert.equal(accept(null)(null,{access_token:token('me')}),true);
  assert.equal(accept(null)(null,{}),false);
});
test('signing out without a connection still removes the session and the synced copy',async()=>{
  const localStorage=storage({k:'session',budget_local_owner:'me',budget_tx:'[1]'});let reloads=0,dropped=0;
  const ctx=functions(['_accountKeys','_switchLocalAccount','cloudSignOut'],{localStorage,AUTH_STORAGE_KEY:'k',_flushLocalSave(){},_syncPending:false,_wipeProfileOnSwitch:null,_cloudUser:{id:'me'},_dropPushDevice:async()=>{dropped++;},_sb:{auth:{signOut:async()=>({error:{message:'offline'}})}},location:{reload(){reloads++;}},renderCloudSection(){},showToast(){assert.fail('no success message');}});
  await ctx.cloudSignOut();
  assert.equal(localStorage.getItem('k'),null);
  assert.equal(localStorage.getItem('budget_tx'),null);
  assert.equal(localStorage.getItem('budget_profile:me'),null);
  assert.deepEqual([reloads,dropped],[1,1]);
});

function incomeContext(day,extra={}){
  const ctx=functions(['_pendingIncomeSources','_incomeTxId','_incomeSettled','_incomePosted','_dueIncome','checkRecurringIncome'],{mk:(y,m)=>y+'-'+String(m+1).padStart(2,'0'),
    daysInMonth:()=>31,currentYear:2027,currentMonth:1,_modeKey:k=>k,_syncMeta:{del:{tx:{}}},transactions:[],
    userSettings:{incomeSources:[{name:'שכר',amount:10000,day:1},{name:'שכר שני',amount:8000,day:10}]},
    saveData:()=>{},refreshAll:()=>{},showUndoToast:(msg,undo)=>{ctx.undo=undo;},esc:s=>s,...extra});
  ctx.at=d=>{ctx.Date=class extends Date{constructor(...a){super(...(a.length?a:[2027,1,d,12]));}};ctx.localISO=()=>'2027-02-'+String(d).padStart(2,'0');};
  ctx.at(day);return ctx;
}
test('each income source posts on its own day, and undo does not bring it back',()=>{
  const ctx=incomeContext(2);
  ctx.checkRecurringIncome();assert.deepEqual(ctx.transactions.map(t=>t.amount),[10000]);
  ctx.at(12);ctx.checkRecurringIncome();assert.deepEqual(ctx.transactions.map(t=>t.amount),[8000,10000]);
  ctx.undo();ctx.checkRecurringIncome();assert.deepEqual(ctx.transactions.map(t=>t.amount),[10000]);
});
test('an income row deleted on another device is not posted again',()=>{
  const ctx=incomeContext(12);
  ctx._syncMeta.del.tx[ctx._incomeTxId('2027-02','שכר')]=1;
  ctx.checkRecurringIncome();assert.deepEqual(ctx.transactions.map(t=>t.amount),[8000]);
});
test('an end-of-month salary is completed in the previous month, but never before the plan existed',()=>{
  const make=history=>{
    const ctx=missedMonthContext();
    ctx._curMonthKey=()=> '2027-02';ctx.userSettings.incomeHistory=history;
    ctx.transactions=[{id:'fx|2027-01|חשמל',type:'expense',cat:'חשמל',amount:420,date:'2027-01-01',fx:true}];
    return ctx;
  };
  const ctx=make({'0000-00':[]});
  assert.equal(ctx._fillMissedMonths(),true);
  assert.equal(ctx.transactions.find(t=>t.type==='income').date,'2027-01-31');
  assert.equal(ctx._fillMissedMonths(),false);
  assert.equal(make({'2027-02':[]})._fillMissedMonths(),false);
});
test('a recurring row renamed or deleted this month is not carried again',()=>{
  const ctx=functions(['_recurId','_carryDone'],{_syncMeta:{del:{tx:{}}},transactions:[{id:'rc|2027-01|7',desc:'renamed'}]});
  assert.equal(ctx._carryDone('2027-01',{id:'rc|2026-12|7'}),true);
  assert.equal(ctx._carryDone('2027-01',{id:8}),false);
  ctx._syncMeta.del.tx['rc|2027-01|8']=1;
  assert.equal(ctx._carryDone('2027-01',{id:8}),true);
  assert.equal(ctx._carryDone('2027-01',{id:8},true),false);
});
test('loan interest counts a partial last payment, not a full one',()=>{
  const ctx=functions(['_loanMonths','loanPayoffHtml'],{_addMonths:()=>new Date(),heMonth:()=>'x',fmt:n=>'['+Math.round(n)+']',attrArg:s=>s});
  assert.doesNotMatch(ctx.loanPayoffHtml({remaining:1000,monthly:300,rate:0,name:'a'}),/ריבית כוללת/);
  const shown=+ctx.loanPayoffHtml({remaining:10000,monthly:1000,rate:6,name:'a'}).match(/ריבית כוללת ≈ \[(\d+)\]/)[1];
  assert.ok(shown>=280&&shown<=290,String(shown));
});
test('a new insurance expense under health is counted, an old imported one is still merged',()=>{
  const ctx=functions(['getMonthTx','mk'],{transactions:[
    {type:'expense',cat:'ביטוחים',fx:true,amount:300,date:'2027-01-01'},{type:'expense',cat:'בריאות',desc:'ביטוח נסיעות',amount:450,date:'2027-01-05'},
    {type:'expense',cat:'ביטוחים',fx:true,amount:300,date:'2026-11-01'},{type:'expense',cat:'בריאות',desc:'ביטוח רכב',amount:300,date:'2026-11-05'}]});
  const sum=(y,m)=>ctx.getMonthTx(y,m).reduce((s,t)=>s+t.amount,0);
  assert.equal(sum(2027,0),750);assert.equal(sum(2026,10),300);
});
test('insurance written under health is not counted again on top of the same standing insurance',()=>{
  const ctx=syncedFixedContext();ctx._curMonthKey=()=>'2027-01';
  ctx.insurances=[{id:1,monthly:250},{id:2,monthly:150}];ctx.FIXED_AUTO={'ביטוחים':()=>400};
  const row=(id,amount,desc='ביטוח רכב')=>({id,type:'expense',cat:'בריאות',desc,amount,date:'2027-01-05'});
  const total=rows=>{ctx.transactions=[...rows,...ctx.transactions.filter(t=>t.fx)];ctx._fxApply();return ctx.transactions.filter(t=>t.cat==='בריאות'||t.cat==='ביטוחים').reduce((s,t)=>s+t.amount,0);};
  assert.equal(total([]),400);
  assert.equal(total([row('a',250)]),400);
  assert.equal(total([row('a',250),row('b',150)]),400);
  assert.equal(total([row('a',400)]),400);
  assert.equal(total([row('a',250),row('b',250)]),650);
  assert.equal(total([row('a',90,'ביטוח נסיעות')]),490);
  assert.equal(total([row('a',250,'רופא')]),650);
  assert.equal(total([{...row('a',250),cat:'ביטוחים'}]),400);
  assert.equal(total([]),400);
  assert.equal(ctx._fxApply(),false);
});
test('installed app back cancels an open question before touching the page behind it',()=>{
  let onBack,cancelled=0;
  const ctx=functions(['initBackButton'],{window:{matchMedia:()=>({matches:true}),addEventListener:(name,fn)=>{if(name==='popstate')onBack=fn;}},navigator:{standalone:true},history:{pushState:()=>{}},_openSheets:new Set(['addTxSheet']),document:{getElementById:id=>({id}),querySelector:s=>s.startsWith('#confirmOverlay')?{click:()=>{cancelled++;}}:null},closeSheet:()=>assert.fail('sheet closed')});
  ctx.initBackButton();onBack();assert.equal(cancelled,1);
});

test('apple pay rows stay in the inbox while the phone cannot save, and leave it once it can',async()=>{
  const gone=[];
  const query={select(){return this;},eq(){return this;},order(){return this;},limit:async()=>({data:[{id:'r1',merchant:'קפה',amount:20,occurred_at:'2027-01-01T10:00:00Z',kind:'pay'}]}),delete(){return {in:(c,ids)=>({eq:async()=>{gone.push(...ids);return {};}})};}};
  let full=true;
  const ctx=functions(['pullIncomingExpenses'],{_localSaveFailed:false,_applePayPulling:false,_voteMerchant(){},_aiCatCache:new Map(),_aiCategorizeMerchant:async()=>null,_sb:{from:()=>query},_cloudUser:{id:'u1'},_activeMode:'personal',_localAccountReady:true,document:{hidden:false},navigator:{onLine:true},transactions:[],categorize:()=>'מסעדות',localISO:()=>'2027-01-01',_canWriteLocalData:()=>true,saveData(){ctx._localSaveFailed=full;},localStorage:storage(),refreshAll(){},showToast(){},confirmSheet(){}});
  await ctx.pullIncomingExpenses();await ctx.pullIncomingExpenses();
  assert.deepEqual(gone,[]);assert.equal(ctx.transactions.length,1);
  full=false;await ctx.pullIncomingExpenses();
  assert.deepEqual(gone,['r1']);assert.equal(ctx.transactions.length,1);
});
test('a failed first load on an empty device asks to retry instead of opening the intro',()=>{
  const els={};const el=id=>els[id]||(els[id]={style:{},hiddenClass:true,classList:{remove(){els[id].hiddenClass=false;}}});
  const calls=[];
  const make=real=>functions(['_cloudLoadFailed'],{_loadBlocked:false,_activeMode:'personal',_authGateTimer:1,clearTimeout(){},_setSyncState:v=>calls.push(v),_hasRealData:()=>real,localStorage:storage(),document:{getElementById:el},_decideOnboarding:()=>calls.push('intro')});
  const ctx=make(false);ctx._cloudLoadFailed();
  assert.deepEqual(calls,['error']);assert.equal(ctx._loadBlocked,true);assert.equal(els.splashScreen.hiddenClass,false);assert.equal(els.splashRetry.style.display,'flex');
  make(true)._cloudLoadFailed();assert.deepEqual(calls,['error','error','intro']);
});
