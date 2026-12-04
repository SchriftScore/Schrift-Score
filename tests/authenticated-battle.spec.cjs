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


test('online private room completes ten shared rounds in independent browsers',async({browser})=>{
 test.setTimeout(240000);
 const contexts=[];
 async function open(email,password){
  const ctx=await browser.newContext(contexts.length?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:900}});contexts.push(ctx);
  const page=await ctx.newPage();
  await page.goto(base+'/account.html',{waitUntil:'domcontentloaded'});
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#auth-submit').click();
  await expect(page.locator('#account-panel')).toBeVisible({timeout:30000});
  await page.goto(base+'/player-battle-online.html?audit=1',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#lobby')).toBeVisible({timeout:30000});
  return page;
 }
 try{
  const [a,b]=await Promise.all([
   open(process.env.BATTLE_TEST_EMAIL_A,process.env.BATTLE_TEST_PASSWORD_A),
   open(process.env.BATTLE_TEST_EMAIL_B,process.env.BATTLE_TEST_PASSWORD_B)
  ]);
  const profile=async page=>page.evaluate(()=>window.SchriftScoreAuth.callFunction('player-battle-online',{action:'profile',audit:true}));
  const [beforeA,beforeB]=await Promise.all([profile(a),profile(b)]);
  const direct=await a.evaluate(async()=>{const sb=window.SchriftScoreAuth.getClient();const r=await sb.from('player_battle_online_rooms').select('questions').limit(1);return !!r.error});
  expect(direct).toBe(true);
  await expect(a.locator('#ranked')).toBeVisible();
  await expect(b.locator('#casual')).toBeVisible();
  await a.locator('#create').click();
  await expect(a.locator('#waiting')).toBeVisible({timeout:45000});
  const code=await a.locator('#room-code').textContent();
  expect(code).toMatch(/^[A-F0-9]{12}$/);
  await b.locator('#room-input').fill(code);
  await b.locator('#join').click();
  await Promise.all([a,b].map(p=>expect(p.locator('#battle')).toBeVisible({timeout:30000})));
  for(let round=1;round<=10;round++){
   await Promise.all([a,b].map(p=>expect(p.locator('#round-label')).toHaveText('ROUND '+round+' / 10',{timeout:30000})));
   await expect(a.locator('#question')).toHaveText(await b.locator('#question').textContent());
   await expect(a.locator('#name-a')).toHaveText(await b.locator('#name-a').textContent());
   await expect(a.locator('#name-b')).toHaveText(await b.locator('#name-b').textContent());
   await expect(a.locator('#value-a')).toHaveText('?');
   await expect(b.locator('#value-b')).toHaveText('?');
   await a.locator('#pick-a').click();
   await expect(a.locator('#round-status')).toContainText('Answer locked');
   if(round===1){
    await a.reload({waitUntil:'domcontentloaded'});
    await expect(a.locator('#round-status')).toContainText('Answer locked',{timeout:15000});
   }
   await b.locator('#pick-b').click();
   await Promise.all([a,b].map(p=>expect(p.locator('#phase-label')).toHaveText('ANSWER REVEALED',{timeout:12000})));
   const scores=await Promise.all([a,b].map(p=>p.locator('#your-score').textContent()));
   expect(Number(scores[0])+Number(scores[1])).toBe(round);
   await expect(a.locator('#opponent-score')).toHaveText(scores[1]);
   await expect(b.locator('#opponent-score')).toHaveText(scores[0]);
  }
  await Promise.all([a,b].map(p=>expect(p.locator('#result-title')).toHaveText('DRAW',{timeout:30000})));
  for(const p of [a,b]){
   await expect(p.locator('#final-you')).toHaveText('5');
   await expect(p.locator('#final-other')).toHaveText('5');
  }
  const [drawA,drawB]=await Promise.all([profile(a),profile(b)]);
  expect(drawA.profile.casual_draws).toBe(beforeA.profile.casual_draws+1);
  expect(drawB.profile.casual_draws).toBe(beforeB.profile.casual_draws+1);
  expect(drawA.profile.rating).toBe(beforeA.profile.rating);
  await a.locator('#rematch').click();
  await expect(a.locator('#rematch-status')).toContainText('Rematch requested',{timeout:30000});
  await expect(b.locator('#rematch-status')).toContainText('opponent wants a rematch',{timeout:30000});
  await b.locator('#rematch').click();
  await Promise.all([a,b].map(p=>expect(p.locator('#battle')).toBeVisible({timeout:45000})));
  await expect(a.locator('#round-label')).toHaveText('ROUND 1 / 10');
  b.once('dialog',dialog=>dialog.accept());
  await b.locator('#forfeit').click();
  await expect(a.locator('#result-title')).toHaveText('YOU WIN!',{timeout:30000});
  await expect(b.locator('#result-title')).toHaveText('YOU LOSE',{timeout:30000});
  const [afterA,afterB]=await Promise.all([profile(a),profile(b)]);
  expect(afterA.profile.casual_wins).toBe(beforeA.profile.casual_wins+1);
  expect(afterB.profile.casual_losses).toBe(beforeB.profile.casual_losses+1);
  expect(afterA.profile.rating).toBe(beforeA.profile.rating);
  expect(afterB.profile.rating).toBe(beforeB.profile.rating);
 }finally{await Promise.all(contexts.map(c=>c.close()))}
});


test('ranked and casual matchmaking, simultaneous answers and isolated ratings',async({browser})=>{
 test.setTimeout(260000);
 const contexts=[];
 async function open(email,password,mobile){
  const ctx=await browser.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:900}});contexts.push(ctx);
  const page=await ctx.newPage();
  await page.goto(base+'/account.html',{waitUntil:'domcontentloaded'});
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#auth-submit').click();
  await expect(page.locator('#account-panel')).toBeVisible({timeout:30000});
  await page.goto(base+'/player-battle-online.html?audit=1',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#lobby')).toBeVisible({timeout:30000});
  await expect(page.locator('#ranked')).toBeEnabled({timeout:30000});
  return page;
 }
 try{
  const [a,b]=await Promise.all([open(process.env.BATTLE_TEST_EMAIL_A,process.env.BATTLE_TEST_PASSWORD_A,false),open(process.env.BATTLE_TEST_EMAIL_B,process.env.BATTLE_TEST_PASSWORD_B,true)]);
  const profile=(page,audit)=>page.evaluate(audit=>window.SchriftScoreAuth.callFunction('player-battle-online',{action:'profile',audit}),audit);
  const [publicA,publicB,beforeA,beforeB]=await Promise.all([profile(a,false),profile(b,false),profile(a,true),profile(b,true)]);
  // Public matchmaking uses the same server path, but the audit pool cannot pair with customers.
  await Promise.all([a.locator('#ranked').click(),b.locator('#ranked').click()]);
  await Promise.all([a,b].map(p=>expect(p.locator('#battle')).toBeVisible({timeout:45000})));
  const code=await a.evaluate(()=>state.code);
  expect(await b.evaluate(()=>state.code)).toBe(code);
  let pointsA=0,pointsB=0;
  for(let round=1;round<=10;round++){
   await Promise.all([a,b].map(p=>expect(p.locator('#round-label')).toHaveText('ROUND '+round+' / 10',{timeout:30000})));
   const q=await a.evaluate(()=>state.question);
   expect(await b.evaluate(()=>state.question)).toEqual(q);
   expect(q.correct).toBeUndefined();
   expect(q.value_a).toBeUndefined();
   // Independent browsers submit at the same time. Exactly one of these opposing choices scores.
   await Promise.all([a.locator('#pick-a').click(),b.locator('#pick-b').click()]);
   await Promise.all([a,b].map(p=>expect(p.locator('#phase-label')).toHaveText('ANSWER REVEALED',{timeout:15000})));
   const answer=await a.evaluate(()=>state.reveal.correct);
   pointsA+=answer==='a'?1:0;pointsB+=answer==='b'?1:0;
   await expect(a.locator('#your-score')).toHaveText(String(pointsA));
   await expect(b.locator('#your-score')).toHaveText(String(pointsB));
   if(round===1){
    // Repeated concurrent reads must preserve the match and not score a round twice.
    const results=await a.evaluate(async code=>Promise.all(Array.from({length:4},()=>window.SchriftScoreAuth.callFunction('player-battle-online',{action:'state',code,audit:true}))),code);
    for(const result of results){expect(result.code).toBe(code);expect(result.your_score).toBe(pointsA);}
   }
  }
  await Promise.all([a,b].map(p=>expect(p.locator('#result')).toBeVisible({timeout:30000})));
  await expect(a.locator('#final-you')).toHaveText(String(pointsA));
  await expect(b.locator('#final-you')).toHaveText(String(pointsB));
  const expectedA=pointsA>pointsB?1:pointsA<pointsB?0:0.5;
  const delta=Math.round(32*(expectedA-1/(1+10**((beforeB.profile.rating-beforeA.profile.rating)/400))));
  const [rankedA,rankedB]=await Promise.all([profile(a,true),profile(b,true)]);
  expect(rankedA.profile.rating).toBe(Math.max(0,beforeA.profile.rating+delta));
  expect(rankedB.profile.rating).toBe(Math.max(0,beforeB.profile.rating-delta));
  const sum=p=>p.ranked_wins+p.ranked_losses+p.ranked_draws;
  expect(sum(rankedA.profile)).toBe(sum(beforeA.profile)+1);
  expect(sum(rankedB.profile)).toBe(sum(beforeB.profile)+1);
  expect(rankedA.recent_matches[0].match_type).toBe('ranked');
  expect(rankedA.recent_matches[0].your_score).toBe(pointsA);
  expect(rankedA.recent_matches[0].opponent_score).toBe(pointsB);
  expect(rankedA.leaderboard.some(row=>row.alias===rankedA.profile.alias)).toBe(true);
  await Promise.all([a.locator('#again').click(),b.locator('#again').click()]);
  await Promise.all([a,b].map(p=>expect(p.locator('#lobby')).toBeVisible()));
  await a.locator('#casual').click();
  await expect(a.locator('#waiting')).toBeVisible({timeout:45000});
  await a.locator('#cancel').click();
  await expect(a.locator('#lobby')).toBeVisible({timeout:30000});
  await Promise.all([a.locator('#casual').click(),b.locator('#casual').click()]);
  await Promise.all([a,b].map(p=>expect(p.locator('#battle')).toBeVisible({timeout:45000})));
  await b.reload({waitUntil:'domcontentloaded'});
  await expect(b.locator('#battle')).toBeVisible({timeout:30000});
  b.once('dialog',d=>d.accept());
  await b.locator('#forfeit').click();
  await expect(a.locator('#result-title')).toHaveText('YOU WIN!',{timeout:30000});
  await expect(b.locator('#result-title')).toHaveText('YOU LOSE',{timeout:30000});
  const [casualA,casualB,finalPublicA,finalPublicB]=await Promise.all([profile(a,true),profile(b,true),profile(a,false),profile(b,false)]);
  expect(casualA.profile.rating).toBe(rankedA.profile.rating);
  expect(casualB.profile.rating).toBe(rankedB.profile.rating);
  expect(casualA.profile.casual_wins).toBe(rankedA.profile.casual_wins+1);
  expect(casualB.profile.casual_losses).toBe(rankedB.profile.casual_losses+1);
  expect(finalPublicA.profile).toEqual(publicA.profile);
  expect(finalPublicB.profile).toEqual(publicB.profile);
 }finally{await Promise.all(contexts.map(c=>c.close()))}
});
