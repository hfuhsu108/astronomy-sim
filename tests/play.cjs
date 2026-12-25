// 長週期播放（一年、一月）、公轉圖讓位、潮汐時間軸。執行方式同 sky.cjs；可帶截圖資料夾。
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');
const shots = process.argv[2];

(async()=>{
  const browser=await chromium.launch({channel:'chrome'}),errors=[];
  async function open(width,height,screen){
    const p=await browser.newPage({viewport:{width,height}});
    p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
    await p.route('https://**',r=>r.abort());
    await p.goto(pathToFileURL(resolve(__dirname,'../index.html')).href);
    await p.click('.navtab[data-screen="'+screen+'"]');
    return p;
  }
  // 播放一段時間，逐格記錄
  const record=(p,ms)=>p.evaluate(ms=>new Promise(done=>{
    const out=[],t0=performance.now();
    (function step(){
      const g=state.pages[state.screen];out.push({T:g.T,orb:g.orb,d:state.screen===0?seasonsModel(g).d:0});
      performance.now()-t0<ms?requestAnimationFrame(step):done(out);
    })();
  }),ms);
  const sum=a=>a.reduce((x,y)=>x+y,0);
  const jobs={
    async 一年公轉連續且地球自轉(){
      const p=await open(1366,768,0),start=await p.evaluate(()=>state.pages[0].T);
      await p.click('#yearSwitch button:last-child');await p.click('#btnPlay');
      const run=(await record(p,2500)).filter(r=>r.orb!==undefined);
      const days=run.slice(1).map((r,i)=>r.orb-run[i].orb),spin=run.slice(1).map((r,i)=>((r.T-run[i].T)%1+1)%1);
      assert(run.length>15);   // 只確認有在播；格數隨電腦忙碌程度變
      assert(Math.max(...days)<1.2&&Math.min(...days)>=0,'公轉每格應小於 1.2 天');
      assert(run.slice(1).every((r,i)=>((r.d-run[i].d+365)%365)<1.3),'畫面上的公轉位置不得跳格');
      assert(Math.max(...spin)<.05,'自轉每格應小於 18°');
      assert(Math.abs(sum(days)/sum(spin)-30)<.5,'約 30 天自轉一圈');
      await p.click('#btnPlay');
      assert.equal(await p.evaluate(()=>'orb' in state.pages[0]),false);
      await p.click('#btnReset');assert.equal(await p.evaluate(()=>state.pages[0].T),start);
      // 拖時間軸換日期、時刻不變；切回「一天」照常
      await p.evaluate(()=>{elTimeline.value=10;elTimeline.dispatchEvent(new Event('input'));});
      assert.equal(await p.textContent('#ssStamp'),await p.evaluate(()=>yearInfo(state.pages[0].T).y)+'/01/11　12:00:00');
      await p.click('#yearSwitch button:first-child');await p.click('#btnPlay');
      const day=await record(p,800);await p.click('#btnPlay');
      assert(day.at(-1).T>day[0].T&&day.at(-1).T-day[0].T<.4);
    },
    async 公轉圖讓出時間與緯度視窗(){
      for(const [w,h] of [[1366,768],[1080,736],[744,1059],[1920,1080],[375,812]]){
        const p=await open(w,h,0);
        for(const [btn,box] of [['#ssClockBtn','#ssTimeBox'],['#ssSiteBtn','#ssLocation']]){
          await p.click(btn);await p.waitForTimeout(650);
          const hit=await p.evaluate(box=>{
            const pop=document.querySelector(box).getBoundingClientRect(),root=document.getElementById('seasonHost').shadowRoot;
            return [...root.querySelectorAll('.badge')].filter(b=>b.offsetParent).filter(b=>{
              const r=b.getBoundingClientRect();
              return r.left<pop.right&&r.right>pop.left&&r.top<pop.bottom&&r.bottom>pop.top;
            }).map(b=>b.textContent);
          },box);
          if(shots)await p.screenshot({path:`${shots}/play-season-${w}-${box.slice(3)}.png`});
          assert.deepEqual(hit,[],w+'×'+h+' '+box+' 蓋到節氣按鈕');
          await p.keyboard.press('Escape');await p.waitForTimeout(450);
        }
        await p.close();
      }
    },
    async 日月食觀察圖不能放大(){
      const p=await open(1366,768,2),size=()=>p.evaluate(()=>{const r=document.getElementById('eclObserver').getBoundingClientRect();return [r.width,r.height];});
      await p.waitForTimeout(500);const before=await size();
      assert.equal(await p.locator('#eclZoom').count(),0);
      await p.click('#eclPreview');await p.waitForTimeout(500);assert.deepEqual(await size(),before);
      await p.click('#eclClose');await p.waitForTimeout(400);assert.equal(   // 淡出 0.24 秒
await p.isVisible('#eclObserver'),false);
      await p.click('#eclViewSwitch');assert.equal(await p.isVisible('#eclObserver'),true);
    },
    async 潮汐時間軸標出時刻(){
      for(const [w,h] of [[1366,768],[744,1059],[375,812]]){
        const p=await open(w,h,3);
        for(const day of [1,5,8,12,15,23,28])for(const sun of [false,true]){
          const r=await p.evaluate(([day,sun])=>{
            const g=state.pages[3];g.sun=sun;g.T=day-1+.4;syncControls();syncDrawer();renderActive();
            const axis=document.querySelector('.dr-tl').getBoundingClientRect();
            const marks=[...document.querySelectorAll('.tl-mark')].map(b=>{const q=b.getBoundingClientRect();return {text:b.textContent,l:q.left,r:q.right};});
            const ok=marks.every(m=>{
              const [,hh,mm]=m.text.match(/^[滿乾]潮 (\d\d):(\d\d)$/),t=day-1+hh/24+mm/1440,s=m.text[0]==='滿'?1:-1;
              return s*tideAt(t,sun)>=s*tideAt(t-.03,sun)&&s*tideAt(t,sun)>=s*tideAt(t+.03,sun);
            });
            return {marks,ok,l:axis.left,r:axis.right};
          },[day,sun]);
          const at=w+' 初'+day+(sun?' 加太陽 ':' ')+JSON.stringify(r.marks);
          assert(r.marks.length>=3&&r.ok,at);
          assert(r.marks.every(m=>m.l>=r.l-1&&m.r<=r.r+1),'字超出時間軸 '+at);
          assert(r.marks.slice(1).every((m,i)=>m.l>=r.marks[i].r),'字互相重疊 '+at);
        }
        // 每個標記都點得到，包括靠兩端、對齊方式不同的
        for(let i=0,n=await p.locator('.tl-mark').count();i<n;i++){
          await p.locator('.tl-mark').nth(i).click();
          const [text,stamp]=await p.evaluate(i=>[document.querySelectorAll('.tl-mark')[i].textContent,document.getElementById('tiStamp').textContent],i);
          assert(stamp.includes(text.slice(3)),stamp+' 應為 '+text);
        }
        // 把手跟著海面：滿潮比乾潮高
        const ride=t=>p.evaluate(t=>{tideUI.setTime(t);return parseFloat(elTimeline.style.getPropertyValue('--ride'));},t);
        assert(await ride(0)+10<await ride(6.2/24));
        if(shots)await p.screenshot({path:`${shots}/play-tide-${w}.png`});
        await p.close();
      }
    },
    async 潮汐一月連續播放(){
      const p=await open(1366,768,3);
      await p.click('#yearSwitch button:last-child');
      assert.equal(await p.locator('.tl-mark').count(),0);assert.equal(await p.getAttribute('#timeline','max'),'30');
      await p.evaluate(()=>tideUI.setTime(28.5));await p.click('#btnPlay');
      const run=await record(p,2500),step=run.slice(1).map((r,i)=>((r.T-run[i].T)%30+30)%30);
      await p.click('#btnPlay');
      assert(Math.max(...step)<.08,'每格應小於 0.08 天');assert(step.filter(s=>s>0).length>step.length*.9);
      assert(run.some(r=>r.T>29)&&run.at(-1).T<3,'月底接回初一');
      await p.click('#btnReset');assert.equal(await p.evaluate(()=>state.pages[3].T),28.5);
      await p.evaluate(()=>{elTimeline.value=14.25;elTimeline.dispatchEvent(new Event('input'));});
      assert.equal(await p.textContent('#tiStamp'),'農曆十五　06:00:00');
      await p.click('#yearSwitch button:first-child');assert(await p.locator('.tl-mark').count()>=3);
      // 月相的「一月」維持每天同一時刻
      await p.click('.navtab[data-screen="1"]');await p.click('#yearSwitch button:last-child');
      const T=await p.evaluate(()=>state.pages[1].T);await p.click('#btnPlay');await p.waitForTimeout(1700);await p.click('#btnPlay');
      const T2=await p.evaluate(()=>state.pages[1].T);assert(T2>T&&Number.isInteger(Math.round((T2-T)*1e6)/1e6));
    },
  };
  try{
    const names=Object.keys(jobs),done=await Promise.allSettled(names.map(n=>jobs[n]()));
    done.forEach((r,i)=>console.log(names[i],r.status==='fulfilled'?'通過':'失敗：'+String(r.reason.stack).slice(0,500)));
    assert.deepEqual(errors,[]);
    if(done.some(r=>r.status!=='fulfilled'))process.exitCode=1;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
