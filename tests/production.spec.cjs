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
