// 在有 Playwright 和 Chrome 的開發環境執行 node tests/sky.cjs，部署檔本身無相依套件。
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const p=await browser.newPage({viewport:{width:1180,height:820},deviceScaleFactor:2,hasTouch:true,timezoneId:'America/New_York'});
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    await p.route('https://**',r=>r.abort());
    p.setDefaultTimeout(4000);
    await p.goto(pathToFileURL(resolve(__dirname,'../index.html')).href);
    const tab=i=>p.click('button[data-screen="'+i+'"]');
    const stateOfSky=()=>p.evaluate(()=>state.pages[4]);
    async function search(q){
      await p.fill('#skyFind',q);
      await p.press('#skyFind','Enter');
    }
    const lookup=id=>p.textContent('#'+id);
    const drawer=()=>p.evaluate(()=>['btnPlay','btnReset','segSpeed','timeline'].map(id=>{
      const {x,y,width,height}=document.getElementById(id).getBoundingClientRect();
      return [x,y,width,height];
    }));
    const clock=async()=>{
      if(await p.isVisible('#skyClockBtn'))await p.click('#skyClockBtn');
    };
    const setParts=async(...parts)=>{
      await clock();
      for(const [i,val] of parts.entries()){
        await p.fill('#skyPart'+i,String(val));
        await p.press('#skyPart'+i,'Enter');
      }
    };
    // 分頁順序與預設頁
    assert.deepEqual(await p.locator('.navtab').allTextContents(),['星空','晝夜與四季','月相','日食與月食','潮汐']);
    assert.equal(await p.locator('.screen.active').getAttribute('id'),'screen4');
    assert.equal(await p.locator('.navtab[aria-selected="true"]').textContent(),'星空');
    await tab(0);
    const original=await drawer();
    await tab(4);
    assert.deepEqual(await drawer(),original);
    assert.equal(await p.locator('#screen4 .panel .card').count(),2);
    assert.equal(await p.locator('#screen4 .panel :is(#skySiteBtn,#skyViewBtn,#skyClockBtn)').count(),0);
    assert.equal(await p.locator('#screen4 .panel .btn-resetall').count(),1);
    await setParts(2026,12,24);
    assert.match(await lookup('skyStamp'),/2026\/12\/24.*20:00:00/);
    assert.deepEqual(await p.evaluate(()=>[skyStars.length,new Set(skyFigures.map(x=>x[0])).size,skyMessier.length]),[5044,88,110]);
    await p.tap('#skyQuick [data-id="11767"]');
    assert.match(await lookup('skyPosition'),/仰角 24\.1°/);
    assert.equal(await p.isVisible('#skyNote'),false);
    await p.click('#skySiteBtn');
    await p.click('#skyPresets >> text=赤道');
    assert.match(await lookup('skyPosition'),/仰角 0\.[0-9]°/);
    await p.click('#skyPresets >> text=北回歸線');
    assert.deepEqual(await p.evaluate(()=>[state.pages[4].lat,state.pages[4].lon]),[23.5,120]);
    await search('Moon');
    assert.match(await lookup('skyPosition'),/71\.8°.*29\.1°/);
    await search('北斗七星');
    assert.match(await lookup('skyVisibility'),/地平線下/);
    assert.match(await lookup('skyNote'),/北斗七星現在有一部分在地平線下/);
    assert.equal(await p.isVisible('#skyNote'),true);
    await p.click('#skyBest');
    assert.equal((await stateOfSky()).track,true);
    assert.equal(await lookup('skyVisibility'),'');
    assert.match(await lookup('skyStamp'),/^2026\/12\/25/);
    await p.click('#btnReset');
    assert.match(await lookup('skyStamp'),/^2026\/12\/24/);
    await search('M42');
    assert.match(await lookup('skyObject'),/獵戶座大星雲/);
    await search('HIP 32349');
    assert.match(await lookup('skyObject'),/天狼星/);
    await search('獵戶座');
    assert.equal((await stateOfSky()).selected,'Ori');
    await p.click('#skyTrack');
    await p.click('#skyViewBtn');
    await p.click('#skyIn');
    const {fov}=await stateOfSky();
    assert(fov<126);
    const box=await p.locator('#skyMap').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+45,y-20);await p.mouse.up();
    assert.equal((await stateOfSky()).track,false);
    await p.click('#skyClose');
    // 時間軸是中午到隔天中午：從 20:00 往右拖會跨過午夜換日，往回拖日期還原
    await setParts(2026,12,24,20,0,0);
    const drag=v=>p.evaluate(x=>{const t=document.getElementById('timeline');t.value=x;t.dispatchEvent(new Event('input'));},v);
    assert.equal(await p.evaluate(()=>Math.round(+document.getElementById('timeline').value*100)/100),8);
    await drag(14);assert.match(await lookup('skyStamp'),/^2026\/12\/25.*02:00:00/);
    await drag(24);assert.match(await lookup('skyStamp'),/^2026\/12\/25.*11:59/);
    await drag(0);assert.match(await lookup('skyStamp'),/^2026\/12\/24.*12:00:00/);
    await drag(8);assert.match(await lookup('skyStamp'),/^2026\/12\/24.*20:00:00/);
    await p.click('#screen4 .adv-head');
    for(const k of ['lines','grid','deep','ground','ecliptic','air','names']){
      const old=(await stateOfSky())[k];
      await p.click('input[data-p="4"][data-k="'+k+'"]+.box');
      assert.equal((await stateOfSky())[k],!old);
    }
    await setParts(2024,2,28,23,59,59);
    await p.click('#screen4 [aria-label="增加一日"]');
    assert.match(await lookup('skyStamp'),/^2024\/02\/29/);
    await p.click('#screen4 [aria-label="增加一秒"]');
    assert.match(await lookup('skyStamp'),/^2024\/03\/01.*00:00:00/);
    await p.click('#screen4 [aria-label="減少一秒"]');
    await p.click('#screen4 [aria-label="增加一年"]');
    assert.match(await lookup('skyStamp'),/^2025\/02\/28/);
    await setParts(2024,2,29,23,59,0);
    await p.click('#btnPlay');
    await p.waitForFunction(()=>document.getElementById('skyStamp').textContent.startsWith('2024/03/01'));
    await p.click('#btnReset');
    assert.match(await lookup('skyStamp'),/23:59:00/);
    await p.click('#btnHelp');
    assert.equal(await p.locator('.help-page:visible').getAttribute('data-screen'),'4');
    await p.click('#btnCloseHelp');
    await p.click('#skySensor');
    await p.waitForFunction(()=>state.pages[4].sensor);
    await p.evaluate(()=>window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute',{alpha:270,beta:120,gamma:0,absolute:true})));
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));   // 方向在下一格畫面才套用
    const sensor=await stateOfSky();
    // 羅盤讀數 90°，扣掉臺灣磁偏角 4.5°
    assert(Math.abs(sensor.az-85.5)<.01 &&Math.abs(sensor.alt-30)<.01);
    for(const n of [0,1,2,3,4]){
      await tab(n);
      assert.equal(await p.locator('.screen.active').getAttribute('id'),'screen'+n);
      assert.equal(await p.evaluate(()=>running),false);
      await p.click('#btnPlay');await p.waitForTimeout(80);await p.click('#btnReset');
    }
    assert.equal((await stateOfSky()).sensor,false);
    assert.equal((await stateOfSky()).fov,fov);
    await p.click('#skyResetAll');
    assert.equal((await stateOfSky()).selected,null);
    assert.equal((await stateOfSky()).air,true);
    // 窄畫面：左欄收在「設定」裡，選完天體自動收起
    await p.setViewportSize({width:600,height:1000});
    await p.tap('#tabSettings');
    await p.tap('#skyQuick [data-id="Ori"]');
    assert.equal(await p.locator('#screen4 .panel').isVisible(),false);
    assert.equal((await stateOfSky()).selected,'Ori');
    // 平板直式：左欄一直顯示
    await p.setViewportSize({width:820,height:1180});
    assert.equal(await p.locator('#screen4 .panel').isVisible(),true);
    await p.tap('#skyQuick [data-id="Moon"]');
    assert.equal(await p.locator('#screen4 .panel').isVisible(),true);
    assert.equal((await stateOfSky()).selected,'Moon');
    const rect=await p.locator('#skyMap').boundingBox();
    const midX=rect.x+rect.width/2,midY=rect.y+rect.height/2;
    const session=await p.context().newCDPSession(p);
    const touch=(type,dx)=>session.send('Input.dispatchTouchEvent',{type,
      touchPoints:dx?[-1,1].map((sign,id)=>({id,x:midX+sign*dx,y:midY})):[]});
    await touch('touchStart',60);
    await touch('touchMove',120);
    await touch('touchEnd');
    await p.waitForFunction(()=>state.pages[4].fov<80);
    await p.click('#skyClose');
    await p.tap('#skyViewBtn');
    await p.tap('#skyWide');
    await p.touchscreen.tap(midX,midY);
    assert.equal((await stateOfSky()).selected,'Moon');
    assert.deepEqual(errors,[]);
    console.log('星空與五頁切換測試通過');
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

