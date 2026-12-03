const {test,expect}=require('@playwright/test');
const base=process.env.SITE_URL||'https://nbaschriftscore.com';
test('real account saves across independent browsers and reconnects',async({browser})=>{
 test.setTimeout(180000);
 const A={email:process.env.BATTLE_TEST_EMAIL_A,password:process.env.BATTLE_TEST_PASSWORD_A};
 const B={email:process.env.BATTLE_TEST_EMAIL_B,password:process.env.BATTLE_TEST_PASSWORD_B};
 if(!A.email||!A.password||!B.email||!B.password||A.email.toLowerCase()===B.email.toLowerCase())throw new Error('Two distinct dedicated test accounts must be configured as GitHub secrets.');
 const contexts=[];
 async function open(credentials){
  const ctx=await browser.newContext();contexts.push(ctx);
  const page=await ctx.newPage();
  await page.goto(base+'/account.html',{waitUntil:'domcontentloaded'});
  await page.locator('#email').fill(credentials.email);
  await page.locator('#password').fill(credentials.password);
  await page.locator('#auth-submit').click();
  await expect(page.locator('#account-panel')).toBeVisible({timeout:30000});
  await page.goto(base+'/higher-lower.html',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#start-variation')).toBeEnabled({timeout:60000});
  await expect(page.locator('#save-status')).toContainText('All completed runs synced',{timeout:30000});
  return page;
 }
 async function snapshot(page){
  return page.evaluate(async()=>{
   const sb=window.SchriftScoreAuth.getClient(),u=await sb.auth.getUser();
   if(u.error||!u.data.user||u.data.user.is_anonymous)throw Error('Real signed-in account required');
   const uid=u.data.user.id;
   const count=await sb.from('player_battle_runs').select('run_id',{count:'exact',head:true}).eq('user_id',uid);
   if(count.error)throw count.error;
   const totals=await sb.from('player_battle_stats').select('total_runs,total_correct,total_questions').eq('user_id',uid).maybeSingle();
   if(totals.error)throw totals.error;
   return {uid,count:count.count,total:totals.data||{total_runs:0,total_correct:0,total_questions:0}};
  });
 }
 async function finishOne(page){
  await page.locator('#start-variation').click();await expect(page.locator('#card-a')).toBeVisible();
  await page.evaluate(()=>{choose(Number(currentA[category])>Number(currentB[category])?'a':'b');advance();choose(Number(currentA[category])>Number(currentB[category])?'b':'a')});
  await expect(page.locator('#final-correct')).toHaveText('1/2');
 }
 async function synced(page){
  await expect.poll(()=>page.evaluate(()=>pendingRuns().filter(r=>r.user_id===signedInUser.id).length),{timeout:30000}).toBe(0);
 }
 try{
  const a=await open(A),b=await open(A),other=await open(B);
  const before=await snapshot(a),otherBefore=await snapshot(other);
  expect(before.uid).not.toBe(otherBefore.uid);
  await Promise.all([finishOne(a),finishOne(b)]);
  await Promise.all([synced(a),synced(b)]);
  const after=await snapshot(a);
  expect(after.count).toBe(before.count+2);
  expect(after.total.total_runs).toBe(before.total.total_runs+2);
  expect(after.total.total_correct).toBe(before.total.total_correct+2);
  expect(after.total.total_questions).toBe(before.total.total_questions+4);
  const rpc='**/rest/v1/rpc/save_battle_run_v2*';
  await a.route(rpc,route=>route.abort('internetdisconnected'));
  await finishOne(a);
  await expect.poll(()=>a.evaluate(()=>pendingRuns().filter(r=>r.user_id===signedInUser.id).length)).toBe(1);
  expect((await snapshot(a)).count).toBe(after.count);
  await a.unroute(rpc);
  await a.reload();
  await expect(a.locator('#start-variation')).toBeEnabled({timeout:60000});
  await synced(a);
  const fresh=await open(A),final=await snapshot(fresh);
  expect(final.count).toBe(before.count+3);
  expect(final.total.total_runs).toBe(before.total.total_runs+3);
  expect(final.total.total_correct).toBe(before.total.total_correct+3);
  expect(final.total.total_questions).toBe(before.total.total_questions+6);
  const foreign=await other.evaluate(async uid=>{
   const r=await window.SchriftScoreAuth.getClient().from('player_battle_runs').select('run_id').eq('user_id',uid);
   if(r.error)throw r.error;return r.data.length;
  },before.uid);
  expect(foreign).toBe(0);
  expect(await snapshot(other)).toEqual(otherBefore);
 }finally{await Promise.all(contexts.map(c=>c.close()))}
});
