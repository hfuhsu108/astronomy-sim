// 「對準天空」：用模擬的定位、羅盤、陀螺儀資料測。執行方式同 sky.cjs；實機的感測器行為仍要在 iPad 上看。
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), { resolve } = require('node:path');
const { chromium } = require('playwright');
const shots = process.argv[2];

(async()=>{
  const html=fs.readFileSync(resolve(__dirname,'../index.html'));
  const server=http.createServer((q,r)=>{r.setHeader('content-type','text/html; charset=utf-8');r.end(html);}).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  const url='http://localhost:'+server.address().port+'/';
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[];
  // hour：假裝現在是臺灣 2026-12-25 幾點，結果才不隨執行時間改變
  async function open({geo=true,ask='granted',width=1080,height=736,touch=true,hour=10}={}){
    const c=await browser.newContext({viewport:{width,height},deviceScaleFactor:touch?2:1,hasTouch:touch,isMobile:touch,timezoneId:'Asia/Taipei',
      geolocation:{latitude:23.5694,longitude:119.5664},permissions:geo?['geolocation']:[]});
    const p=await c.newPage();p.setDefaultTimeout(4000);p.on('pageerror',e=>errors.push(e.message));
    await p.route('https://**',r=>r.abort());
    await p.addInitScript(([ask,hour])=>{
      const real=Date.now.bind(Date),shift=Date.UTC(2026,11,25,hour-8)-real();
      Date.now=()=>real()+shift;
      window.asked=0;window.turn=0;
      Object.defineProperty(window,'orientation',{get:()=>window.turn,configurable:true});
      if('DeviceOrientationEvent' in window)DeviceOrientationEvent.requestPermission=async()=>{window.asked++;return ask;};
      // iPad 事件：alpha 起點任意，另給羅盤讀數
      window.pose=(alpha,beta,gamma,compass,accuracy=10)=>{
        const e=new DeviceOrientationEvent('deviceorientation',{alpha,beta,gamma,absolute:false});
        if(compass!==undefined){Object.defineProperty(e,'webkitCompassHeading',{value:compass});Object.defineProperty(e,'webkitCompassAccuracy',{value:accuracy});}
        window.dispatchEvent(e);
      };
    },[ask,hour]);
    await p.goto(url);
    const st=()=>p.evaluate(()=>({...state.pages[4],now:skyNow(),running}));
    // 同一姿勢多送幾次，等防抖收斂
    const hold=async(...a)=>{for(let i=0;i<22;i++){await p.evaluate(a=>pose(...a),a);await p.waitForTimeout(25);}return st();};
    return {c,p,st,hold};
  }
  const near=(a,b,t=.6)=>assert(Math.abs(((a-b+540)%360)-180)<t,a+' 應接近 '+b);
  const D=-4.5;
  try{
    const jobs=[async()=>{
      // 平放校正 → 舉起：位置、時刻、方向
      const {p,st,hold}=await open();
      assert.equal(await p.textContent('#skySensorText'),'對準天空');
      await p.tap('#skySensor');await p.waitForFunction(()=>state.pages[4].sensor);
      assert.equal(await p.evaluate(()=>asked),1);
      // 白天自動關大氣，勾選框同步
      assert.equal((await st()).air,false);assert.equal(await p.evaluate(()=>document.querySelector('#screen4 [data-k="air"]').checked),false);
      // alpha 起點偏 100°：羅盤 30°、alpha 70 → 北方偏移 100
      let s=await hold(70,20,0,30);
      near(s.az,30+D);assert.equal(s.alt,0);
      await p.waitForFunction(()=>state.pages[4].located);s=await st();
      assert.equal(s.lat,23.57);near(s.lon,119.5664,.001);assert(Math.abs(s.T-s.now)<3/86400);
      assert.equal(await p.textContent('#skyPlaceName'),'目前位置 北緯 23.6°');
      // 直立過頭 30°（仰角 30°），羅盤此時反向 180°：不得採用
      s=await hold(70,120,0,210);near(s.az,30+D);near(s.alt,30);near(s.roll*180/Math.PI,0);
      // 轉動 90°，只有陀螺儀知道
      s=await hold(340,120,0,300);near(s.az,120+D);near(s.alt,30);
      if(shots)await p.screenshot({path:shots+'/live-up.png',scale:'css'});
      // 左右歪 20°：平板順時針歪，中心方向不變，星圖要反向轉
      const tilt=await p.evaluate(()=>{
        const a=40*D2R,b=120*D2R,r=20*D2R;   // 由矩陣反推歪著拿的 alpha、beta、gamma
        const c=Math.cos,s=Math.sin,X=V(c(a),s(a),0),Y=V(-s(a)*c(b),c(a)*c(b),s(b)),Z=V(s(a)*s(b),-c(a)*s(b),c(b));
        const x=add(mul(X,c(r)),mul(Y,-s(r))),y=add(mul(X,s(r)),mul(Y,c(r)));
        const beta=Math.asin(y.z),m=Z.z<0?-1:1,cb=m*Math.cos(beta);
        return [Math.atan2(-y.x/cb,y.y/cb)/D2R,(m<0?Math.PI-beta:beta)/D2R,Math.atan(-x.z/Z.z)/D2R];
      });
      s=await hold(...tilt);near(s.alt,30);near(Math.abs(s.roll)*180/Math.PI,20);
      if(shots)await p.screenshot({path:shots+'/live-tilt.png',scale:'css'});
      // 過天頂：中心附近的星在畫面上不得瞬間換邊
      await hold(340,176,0,300);
      const at=()=>p.evaluate(()=>{const g=state.pages[4];return [g.az,g.alt,g.roll*180/Math.PI];});
      const heading=v=>((v[0]+v[2])%360+360)%360;   // 天頂附近，方位＋傾斜才是畫面朝向
      const before=await at();await hold(340,184,0,300);const after=await at();
      assert(before[1]>85&&after[1]>85);
      near(heading(before)+(Math.abs(((before[0]-after[0]+540)%360)-180)>90?0:0),heading(after),12);
      if(shots)await p.screenshot({path:shots+'/live-zenith.png',scale:'css'});
      // 時鐘繼續走
      const t0=(await st()).T;await p.waitForTimeout(1300);assert((await st()).T>t0);
      // 兩指縮放不中斷；明確拖曳才停
      const cdp=await p.context().newCDPSession(p),touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],id)=>({x,y,id}))});
      const m=await p.locator('#skyMap').boundingBox(),x=m.x+m.width/2,y=m.y+m.height/2,fov=(await st()).fov;
      await touch('touchStart',[[x-50,y],[x+50,y]]);for(let i=1;i<6;i++)await touch('touchMove',[[x-50-i*10,y],[x+50+i*10,y]]);
      await touch('touchEnd',[[x-100,y]]);await touch('touchMove',[[x-160,y+40]]);await touch('touchEnd',[]);
      s=await st();assert(s.sensor,'縮放後應繼續對準');assert(s.fov<fov);
      await touch('touchStart',[[x,y]]);for(let i=1;i<6;i++)await touch('touchMove',[[x+i*20,y]]);await touch('touchEnd',[]);
      s=await st();assert.equal(s.sensor,false);assert.equal(s.roll,0);assert.equal(await p.textContent('#skySensorText'),'對準天空');
      await p.waitForTimeout(600);   // 緊接在拖曳後的點按會被 Chrome 當成慣性滑動吃掉
      await p.tap('#skySiteBtn');await p.tap('#skyPresets [data-lat="0"]');s=await st();assert.equal(s.located,false);assert.equal(s.lon,120);
    },async()=>{
      // 橫拿：螢幕上緣是裝置右側（window.orientation 90）
      const {p,hold}=await open();
      await p.tap('#skySensor');await p.waitForFunction(()=>state.pages[4].sensor);
      await hold(0,0,0,0);
      await p.evaluate(()=>{window.turn=90;});
      const s=await hold(0,0,-60);   // 右側抬高 60°，機背朝東偏下
      near(s.roll*180/Math.PI,0);near(s.az,90+D,1);
      const u=await hold(0,0,60,undefined);near(Math.abs(u.roll)*180/Math.PI,180);
      // 慢慢轉（每秒 8°）也要跟得上：落後不得超過 0.9°（約 0.11 秒）
      await p.evaluate(()=>{window.turn=0;});await hold(0,120,0);
      const lag=await p.evaluate(()=>new Promise(done=>{
        const t0=performance.now(),off=[];
        (function step(){
          const t=(performance.now()-t0)/1000;
          if(t>.6)off.push(((8*t-4.5-state.pages[4].az+540)%360)-180);
          if(t>2)return done(off.sort((a,b)=>a-b)[off.length>>1]);
          pose(360-8*t,120,0);setTimeout(step,16);
        })();
      }));
      assert(lag<.9,'落後 '+lag.toFixed(2)+'°');
    },async()=>{
      // 舉著按：先提示放平，放平後校正
      const {p,hold}=await open();
      await p.tap('#skySensor');await p.waitForFunction(()=>state.pages[4].sensor);
      await hold(70,120,0,210);
      assert.match(await p.textContent('#skyNote'),/放平/);
      await hold(70,10,0,30);assert.match(await p.textContent('#skyNote'),/校正好了/);
      const s=await hold(70,120,0,210);near(s.az,30+D);
      // 播放、改時刻都會停
      await p.tap('#btnPlay');await p.waitForFunction(()=>!state.pages[4].sensor);assert.equal(await p.evaluate(()=>running),true);await p.tap('#btnPlay');
      await p.tap('#skySensor');await p.waitForFunction(()=>state.pages[4].sensor);await hold(70,10,0,30);
      await p.tap('#skyClockBtn');await p.tap('#skyParts [aria-label="減少一日"]');assert.equal((await p.evaluate(()=>state.pages[4].sensor)),false);
      // 換頁停止、回來不自動開
      await p.tap('#skyFold');await p.tap('#skySensor');await p.waitForFunction(()=>state.pages[4].sensor);await p.tap('.navtab[data-screen="1"]');await p.tap('.navtab[data-screen="4"]');
      assert.equal(await p.evaluate(()=>state.pages[4].sensor),false);
      await p.tap('#skyResetAll');assert.equal(await p.textContent('#skyPlaceName'),'北回歸線');
    },async()=>{
      // 不給位置：方向照樣能用
      const {p,hold}=await open({geo:false,width:810,height:1006,hour:21});
      await p.tap('#skySensor');await p.waitForFunction(()=>/沒有取得位置/.test(document.getElementById('skyNote').textContent));
      const s=await hold(0,30,0,0);assert(s.sensor);assert.equal(s.lat,23.5);assert.equal(s.located,false);assert.equal(s.air,true,'晚上不動大氣');
    },async()=>{
      // 不給感測、沒有感測、一般電腦
      const no=await open({ask:'denied'});await no.p.tap('#skySensor');await no.p.waitForFunction(()=>/動作與方向/.test(document.getElementById('skyNote').textContent));
      assert.equal((await no.st()).sensor,false);
      const none=await open({width:375,height:812});await none.p.tap('#skySensor');await none.p.waitForFunction(()=>/沒有提供方位/.test(document.getElementById('skyNote').textContent),null,{timeout:6000});
      assert.equal((await none.st()).sensor,false);
      if(shots)await none.p.screenshot({path:shots+'/live-375.png',scale:'css'});
      const pc=await open({touch:false,width:1366,height:768});assert.equal(await pc.p.isVisible('#skySensor'),false);
    }];
    const done=await Promise.allSettled(jobs.map(f=>f()));
    done.forEach((r,i)=>console.log('第 '+(i+1)+' 組',r.status==='fulfilled'?'通過':'失敗：'+String(r.reason.stack).slice(0,500)));
    assert.deepEqual(errors,[]);
    if(done.some(r=>r.status!=='fulfilled'))process.exitCode=1;
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
