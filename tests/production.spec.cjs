const {test,expect,devices}=require('@playwright/test');
const base=process.env.SITE_URL||'https://nbaschriftscore.com';
test('NBA analytics returns qualified players',async({request})=>{
 const r=await request.get(base+'/api/nba-analytics',{timeout:60000});expect(r.ok()).toBeTruthy();const d=await r.json();expect(d.dataQuality?.partial).not.toBe(true);expect(d.players.length).toBeGreaterThanOrEqual(12);
 for(const p of d.players){expect(p.name).toBeTruthy();for(const k of ['total','gp','ppg','rpg','apg','spg','bpg'])expect(Number.isFinite(Number(p[k]))).toBeTruthy();}
});
test('yesterday scoreboard and box scores',async({request})=>{
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=k=>Number(parts.find(p=>p.type===k).value);
 const date=new Date(Date.UTC(get('year'),get('month')-1,get('day')-1)).toISOString().slice(0,10).replace(/-/g,'');
 const r=await request.get(base+'/api/nba-games?date='+date,{timeout:60000});expect(r.ok()).toBeTruthy();const d=await r.json();expect(d.date).toBe(date);expect(Array.isArray(d.games)).toBeTruthy();expect(d.partial).not.toBe(true);
 for(const g of d.games){expect(g.box.length).toBeGreaterThan(0);expect(g.homeScore).toBeGreaterThan(0);expect(g.awayScore).toBeGreaterThan(0);}
});
for(const [name,viewport] of [['desktop',{width:1440,height:900}],['phone',{width:390,height:844}],['tablet',{width:768,height:1024}]]){
 test(name+' homepage and Player Battle',async({browser})=>{
 const context=await browser.newContext({viewport});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const path of ['/','/higher-lower.html']){const r=await page.goto(base+path,{waitUntil:'domcontentloaded'});expect(r.ok()).toBeTruthy();await expect(page.locator('body')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();}
 await expect(page.locator('#start-variation')).toBeEnabled({timeout:60000});await page.locator('#start-variation').click();await expect(page.locator('#card-a')).toBeVisible({timeout:30000});await expect(page.locator('#card-b')).toBeVisible();await page.locator('#card-a').click();expect(errors).toEqual([]);await context.close();
 });
}

async function isolatedBattle(page){
 await page.route('**/plus-auth.js',route=>route.fulfill({contentType:'application/javascript',body:"window.SchriftScoreAuth={ready:Promise.resolve(),getClient:()=>({auth:{getUser:async()=>({data:{user:null}})}})};"}));
 const response=await page.goto(base+'/higher-lower.html',{waitUntil:'domcontentloaded'});
 expect(response.ok()).toBeTruthy();
 await expect(page.locator('#start-variation')).toBeEnabled({timeout:60000});
}
async function playPerfect(page,count){
 return page.evaluate(count=>{
  const expected=[];
  for(let i=0;i<count;i++){
   if(finished||round!==i)throw new Error('Unexpected round '+round);
   const cats=mode==='endless'&&endlessVariation==='sweep'?roundCategories.slice(i*5,i*5+5):[roundCategories[i]];
   const wa=cats.filter(k=>Number(currentA[k])>Number(currentB[k])+1e-6).length;
   const wb=cats.filter(k=>Number(currentB[k])>Number(currentA[k])+1e-6).length;
   if(wa===wb)throw new Error('Tied matchup');
   const gap=cats.reduce((sum,k)=>sum+Math.abs(Number(currentA[k])-Number(currentB[k]))/Math.max(Math.abs(Number(currentA[k])),Math.abs(Number(currentB[k])),.5),0)/cats.length;
   const points=Math.round((100+Math.round((1-Math.min(gap,1))*100)+Math.min(i*15,75))*(difficulty==='allstar'?1.25:1)*((i+1)%5===0?2:1));
   const choice=wa>wb?'a':'b';expected.push({choice,points});
   choose(choice);
   if(history[i]?.points!==points||!history[i]?.won)throw new Error('Incorrect scoring at round '+(i+1));
   advance();
  }
  return {score,correct,finished,expected:expected.reduce((sum,x)=>sum+x.points,0),left:expected.filter(x=>x.choice==='a').length,stored:JSON.parse(localStorage.getItem(STORE)||'{}')[recordKey()]};
 },count);
}
for(const difficulty of ['rookie','allstar']){
 test('Daily 20 full run, balance, persistence and reset: '+difficulty,async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-04T04:59:00Z'));
  await isolatedBattle(page);
  await expect(page.locator('#daily-locked')).toBeHidden();
  await page.locator('#difficulty').selectOption(difficulty);
  await page.locator('#daily-button').click();
  await expect(page.locator('#card-a')).toBeVisible();
  const result=await playPerfect(page,20);
  expect(result.finished).toBe(true);expect(result.correct).toBe(20);expect(result.left).toBe(10);expect(result.score).toBe(result.expected);expect(result.stored.games).toBe(1);
  await expect(page.locator('#final-correct')).toHaveText('20/20');
  await page.reload();await expect(page.locator('#start-variation')).toBeEnabled({timeout:60000});
  await expect(page.locator('#daily-locked')).toBeHidden();
  await page.locator('#daily-button').click();await expect(page.locator('#daily-locked')).toBeVisible();
  await page.locator('#close-daily-result').click();await expect(page.locator('#daily-locked')).toBeHidden();
  expect(await page.evaluate(()=>hasPlayedDaily())).toBe(true);
  await page.clock.setFixedTime(new Date('2026-12-04T05:01:00Z'));
  await page.reload();await expect(page.locator('#daily-button')).toBeEnabled({timeout:60000});
  expect(await page.evaluate(()=>hasPlayedDaily())).toBe(false);
  await expect(page.locator('#daily-button')).toHaveText('PLAY DAILY 20 →');
 });
 for(const variation of ['classic','sweep']){
  test('Endless full run and balance: '+variation+' '+difficulty,async({page})=>{
   await isolatedBattle(page);await page.locator('#difficulty').selectOption(difficulty);
   await page.locator('[data-variation="'+variation+'"]').click();await page.locator('#start-variation').click();
   await expect(page.locator('#card-a')).toBeVisible();
   const result=await playPerfect(page,100);
   expect(result.finished).toBe(true);expect(result.correct).toBe(100);expect(result.left).toBe(50);
   expect(result.score).toBe(result.expected);expect(result.stored.games).toBe(1);expect(result.stored.total_correct).toBe(100);
   await expect(page.locator('#final-correct')).toHaveText('100/100');
   await page.evaluate(()=>finish('endlessDone'));
   expect(await page.evaluate(()=>JSON.parse(localStorage.getItem(STORE))[recordKey()].games)).toBe(1);
  });
 }
 test('Time Attack expiry and saved result: '+difficulty,async({page})=>{
  await page.clock.install();await isolatedBattle(page);await page.locator('#difficulty').selectOption(difficulty);
  await page.locator('[data-variation="time"]').click();await page.locator('#start-variation').click();await expect(page.locator('#card-a')).toBeVisible();
  await playPerfect(page,1);
  await page.clock.runFor(46000);
  await expect(page.locator('#final-title')).toHaveText('TIME EXPIRED');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem(STORE))[recordKey()].games)).toBe(1);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem(STORE))[recordKey()].total_correct)).toBe(1);
 });
}
test('Daily difficulty gap target with actual player pool',async({page},testInfo)=>{
 await isolatedBattle(page);
 const measures=await page.evaluate(()=>{
  const avg=(seq,cats)=>cats.reduce((sum,k,i)=>{const a=Number(seq[2*i][k]),b=Number(seq[2*i+1][k]);return sum+Math.abs(a-b)/Math.max(Math.abs(a),Math.abs(b),1)},0)/cats.length;
  difficulty='rookie';const r=buildDaily(),rookie=avg(r,roundCategories);
  difficulty='allstar';const a=buildDaily(),allstar=avg(a,roundCategories);
  return {rookie,allstar,ratio:allstar/rookie};
 });
 await testInfo.attach('difficulty-gap-measurement',{body:JSON.stringify(measures),contentType:'application/json'});
 expect(measures.ratio).toBeGreaterThanOrEqual(.70);expect(measures.ratio).toBeLessThanOrEqual(.90);
});

test('simulated account sync: lost response retry, fresh browser, independent runs and account isolation',async({browser})=>{
 test.setTimeout(120000);
 const runs=new Map(),daily=new Map(),contexts=[];
 const accountA='e5010000-0000-4000-8000-000000000001',accountB='e5010000-0000-4000-8000-000000000002';
 const fixture=Array.from({length:30},(_,i)=>({name:'Audit Player '+i,gp:20,team:'TEST',total:10+i,ppg:3+i,rpg:1+i/3,apg:1+i/5,spg:.1+i/20,bpg:.1+i/30}));
 async function device(uid){
  const context=await browser.newContext();contexts.push(context);
  const state={uid,failAfterCommit:false,failBeforeCommit:false};
  await context.route('**/api/nba-analytics',r=>r.fulfill({json:{players:fixture}}));
  await context.route('**/plus-auth.js',r=>r.fulfill({contentType:'application/javascript',body:`
   const mockRequest=async payload=>{const r=await fetch('/__battle_test_db__',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});return r.json()};
   const mockClient={auth:{getUser:()=>mockRequest({op:'user'})},rpc:(fn,args)=>mockRequest({op:'rpc',fn,args}),from:table=>{
    const q={table,op:'select',filters:{},offset:0,limit:500};
    const builder={select:()=>builder,eq:(k,v)=>{q.filters[k]=v;return builder},order:()=>builder,range:(a,b)=>{q.offset=a;q.limit=b-a+1;return builder},maybeSingle:()=>mockRequest({...q,single:true}),insert:row=>mockRequest({op:'insert',table,row}),then:(resolve,reject)=>mockRequest(q).then(resolve,reject)};
    return builder;
   }};
   window.SchriftScoreAuth={ready:Promise.resolve(),getClient:()=>mockClient};
  `}));
  await context.route('**/__battle_test_db__',async route=>{
   const q=route.request().postDataJSON(),id=state.uid;let data=null,error=null;
   const owned=[...runs.values()].filter(r=>r.user_id===id);
   if(q.op==='user')data={user:{id,is_anonymous:false}};
   else if(q.op==='select'){
    if(q.table==='player_battle_runs')data=owned.slice(q.offset,q.offset+q.limit);
    else if(q.table==='player_battle_legacy')data=[];
    else if(q.table==='player_battle_stats')data={total_runs:owned.length};
    else if(q.table==='player_battle_daily_runs')data=daily.get(id+'|'+q.filters.challenge_date)||null;
   }else if(q.op==='insert'&&q.table==='player_battle_daily_runs'){
    daily.set(id+'|'+q.row.challenge_date,q.row);
   }else if(q.op==='rpc'&&q.fn==='save_battle_run_v2'){
    const a=q.args,k=id+'|'+a.p_run_id;
    if(state.failBeforeCommit){state.failBeforeCommit=false;error={message:'Simulated disconnected request'};}
    else{
     if(runs.has(k))data='already_saved';
     else{runs.set(k,{user_id:id,run_id:a.p_run_id,mode:a.p_mode,difficulty:a.p_difficulty,score:a.p_score,correct:a.p_correct,questions:a.p_questions,best_streak:a.p_best_streak});data='saved';}
     if(state.failAfterCommit){state.failAfterCommit=false;data=null;error={message:'Simulated lost response after commit'};}
    }
   }else error={message:'Unexpected test operation: '+q.op+' '+q.table};
   await route.fulfill({json:{data,error}});
  });
  const page=await context.newPage();
  await page.goto(base+'/higher-lower.html',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#start-variation')).toBeEnabled({timeout:60000});
  await expect(page.locator('#save-status')).toContainText('All completed runs synced',{timeout:15000});
  return {page,state};
 }
 async function complete(page){
  await page.locator('#start-variation').click();await expect(page.locator('#card-a')).toBeVisible();
  await page.evaluate(()=>{choose(Number(currentA[category])>Number(currentB[category])?'a':'b');advance();choose(Number(currentA[category])>Number(currentB[category])?'b':'a');});
  await expect(page.locator('#final-correct')).toHaveText('1/2');
 }
 try{
  const a=await device(accountA),b=await device(accountA);
  a.state.failAfterCommit=true;
  await complete(a.page);
  await expect.poll(()=>a.page.evaluate(()=>pendingRuns().length)).toBe(1);
  await expect.poll(()=>runs.size).toBe(1);
  await a.page.reload();await expect(a.page.locator('#save-status')).toContainText('All completed runs synced',{timeout:15000});
  expect(await a.page.evaluate(()=>pendingRuns().length)).toBe(0);expect(runs.size).toBe(1);
  b.state.failBeforeCommit=true;
  await complete(b.page);
  await expect.poll(()=>b.page.evaluate(()=>pendingRuns().length)).toBe(1);
  await expect(b.page.locator('#save-status')).toContainText('queued');
  await b.page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>runs.size).toBe(2);
  await expect.poll(()=>b.page.evaluate(()=>pendingRuns().length)).toBe(0);
  await expect(b.page.locator('#mode-games')).toHaveText('2');
  const fresh=await device(accountA);
  await expect(fresh.page.locator('#mode-games')).toHaveText('2');
  await expect(fresh.page.locator('#mode-correct')).toHaveText('2');
  await Promise.all([complete(a.page),complete(b.page)]);
  await expect.poll(()=>runs.size).toBe(4);
  await expect.poll(()=>a.page.evaluate(()=>pendingRuns().length)).toBe(0);
  await expect.poll(()=>b.page.evaluate(()=>pendingRuns().length)).toBe(0);
  const after=await device(accountA);await expect(after.page.locator('#mode-games')).toHaveText('4');
  a.state.uid=accountB;await a.page.reload();
  await expect(a.page.locator('#save-status')).toContainText('All completed runs synced',{timeout:15000});
  await expect(a.page.locator('#mode-games')).toHaveText('0');
  await complete(a.page);
  await expect(a.page.locator('#mode-games')).toHaveText('1');
  const final=await device(accountA);await expect(final.page.locator('#mode-games')).toHaveText('4');
 }finally{await Promise.all(contexts.map(c=>c.close()))}
});
