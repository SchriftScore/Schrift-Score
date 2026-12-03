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
