const byId=id=>document.getElementById(id);
const sheetStops=['peek','half','full'];
const popups=[
  ['shell-more','shell-overflow'],['mode-trigger','mobile-mode'],['walk-teleport','walk-destinations']
];

function setPopup(triggerId, panelId, open) {
  const trigger=byId(triggerId),panel=byId(panelId);
  if(!trigger||!panel)return;
  trigger.setAttribute('aria-expanded',String(open));
  if(panelId==='walk-destinations')panel.classList.toggle('open',open);
  else panel.hidden=!open;
}

export function closeShellPopup() {
  for(const [trigger,panel] of popups) {
    if(byId(trigger)?.getAttribute('aria-expanded')!=='true')continue;
    setPopup(trigger,panel,false);
    byId(trigger)?.focus({preventScroll:true});
    return true;
  }
  return false;
}

function setTheme(theme) {
  const dark=theme==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#17262d':'#fbfdfc');
  const button=byId('theme-toggle');
  if(button){
    button.setAttribute('aria-pressed',String(dark));
    button.title=dark?'切换浅色主题':'切换深空主题';
    button.setAttribute('aria-label',button.title);
  }
}

// Chromium occasionally treats a short tap immediately after a drawer fling as
// a request to stop the fling. It delivers the touch pointer pair to the fixed
// button but omits click. Keep ordinary, keyboard and assistive clicks native.
function bindEnvironmentTaps(mobile) {
  const bar=document.querySelector('.env-control');
  let press=null,released=null;
  window.addEventListener('pointerdown',e=>{
    press=null;released=null;
    const button=e.target.closest?.('button[data-environment]');
    if(mobile.matches&&e.pointerType==='touch'&&e.isPrimary&&bar.contains(button)&&!button.disabled)
      press={button,id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp};
  },{capture:true,passive:true});
  window.addEventListener('pointermove',e=>{
    if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)press=null;
  },{capture:true,passive:true});
  window.addEventListener('pointercancel',()=>{press=null;},{capture:true,passive:true});
  window.addEventListener('pointerup',e=>{
    const p=press;press=null;
    if(!p||e.pointerId!==p.id||e.timeStamp-p.time>400||Math.hypot(e.clientX-p.x,e.clientY-p.y)>8||
      !p.button.contains(document.elementFromPoint(e.clientX,e.clientY)))return;
    released=p;
    setTimeout(()=>{
      if(released!==p||!p.button.isConnected||p.button.disabled)return;
      // Use the existing semantic action so confirmation and routing stay
      // identical to the native path. A late compatibility click is deduped.
      p.used=true;p.button.click();
    },350);
  },{capture:true,passive:true});
  window.addEventListener('click',e=>{
    if(!released||!e.isTrusted||!released.button.contains(e.target)||
      !(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents))return;
    if(released.used){e.preventDefault();e.stopImmediatePropagation();}
    released=null;
  },true);
}

export function initUIShell() {
  if(document.documentElement.dataset.shellReady)return;
  document.documentElement.dataset.shellReady='true';
  let saved;
  try{saved=localStorage.getItem('737ng-theme');}catch{}
  setTheme(saved);
  byId('theme-toggle')?.addEventListener('click',()=>{
    const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    setTheme(next);
    try{localStorage.setItem('737ng-theme',next);}catch{}
  });
  if(!byId('workbench'))return;
  const body=document.body,bench=byId('workbench'),benchHead=bench.querySelector('.bench-head');
  const mobile=matchMedia('(max-width:640px)');
  bindEnvironmentTaps(mobile);
  const mode=document.querySelector('.mode'),views=document.querySelector('.view-buttons'),options=byId('view-options');
  const viewDock=document.querySelector('.view-bottom'),inspectCard=byId('ata-inspect-card');
  let drag=null,skipClick=false;

  function sheet(next) {
    body.dataset.sheet=next;
    byId('sheet-handle').setAttribute('aria-expanded',String(next!=='peek'));
    byId('sheet-handle').title={peek:'半开工作台',half:'展开工作台',full:'收起工作台'}[next];
    bench.querySelector('.bench-scroll').inert=mobile.matches&&next==='peek';
  }
  function resetPopover() {
    for(const [trigger,panel] of popups)setPopup(trigger,panel,false);
  }
  function arrange() {
    resetPopover();sheet('peek');
    if(mobile.matches) {
      byId('mobile-mode').append(mode);
      byId('mobile-tools').append(options);
      byId('mobile-views').append(views);
    }else{
      byId('desktop-mode').append(mode);
      byId('tools-dock').append(options);
      viewDock.prepend(views);
    }
  }
  arrange();
  mobile.addEventListener('change',arrange);
  function modeLabel() {
    const current=mode.querySelector('[aria-pressed=true]');
    byId('mode-trigger').querySelector('span').textContent=current?.textContent||'整机';
  }
  modeLabel();
  new MutationObserver(modeLabel).observe(mode,{subtree:true,characterData:true,childList:true,attributes:true,attributeFilter:['aria-pressed']});
  for(const [trigger,panel] of popups) {
    byId(trigger).addEventListener('click',()=>{
      const open=byId(trigger).getAttribute('aria-expanded')!=='true';
      resetPopover();setPopup(trigger,panel,open);
    });
  }
  document.addEventListener('click',event=>{
    for(const [trigger,panel] of popups){
      if(byId(trigger).getAttribute('aria-expanded')!=='true')continue;
      if(byId(trigger).contains(event.target))continue;
      const inside=byId(panel).contains(event.target);
      if(!inside||event.target.closest('[data-station],[data-view],[data-mode],#classroom-mode'))setPopup(trigger,panel,false);
    }
  });
  benchHead.addEventListener('click',event=>{
    if(!mobile.matches)return;
    if(skipClick){skipClick=false;return;}
    const current=body.dataset.sheet;
    if(event.target.closest('#sheet-handle'))sheet(sheetStops[(sheetStops.indexOf(current)+1)%3]);
    else if(event.target.closest('[data-bench]')&&event.isTrusted&&current==='peek')sheet('half');
    bench.querySelector('.bench-scroll').scrollTop=0;
  });
  // Capture only after the gesture has become a drag, leaving tap/click targets intact.
  benchHead.addEventListener('pointerdown',event=>{
    if(!mobile.matches||event.button!==0||drag)return;
    drag={id:event.pointerId,y:event.clientY,h:bench.getBoundingClientRect().height,state:body.dataset.sheet,moved:false};
    skipClick=false;
  });
  function pull(event) {
    if(!drag||event.pointerId!==drag.id)return;
    const delta=drag.y-event.clientY;
    if(!drag.moved&&Math.abs(delta)<6)return;
    if(!drag.moved){drag.moved=true;benchHead.setPointerCapture(event.pointerId);}
    bench.classList.add('dragging');
    const h=Math.min(window.innerHeight*.82,Math.max(56,drag.h+delta));
    bench.style.setProperty('--sheet-drag-height',h+'px');
  }
  function settle(event) {
    if(!drag||event.pointerId!==drag.id)return;
    const {state,y,moved}=drag;drag=null;
    bench.style.removeProperty('--sheet-drag-height');bench.classList.remove('dragging');
    if(moved){
      const delta=y-event.clientY,idx=sheetStops.indexOf(state);
      const travel=Math.abs(delta),height=window.innerHeight;
      let next=idx;
      if(event.type!=='pointercancel'&&travel>=20){
        const steps=travel>height*.55?2:1;
        next=Math.min(2,Math.max(0,idx+Math.sign(delta)*steps));
      }
      sheet(sheetStops[next]);
      skipClick=true;setTimeout(()=>{skipClick=false;},0);
    }
  }
  window.addEventListener('pointermove',pull,{passive:true});
  window.addEventListener('pointerup',settle);
  window.addEventListener('pointercancel',settle);
  const expand=byId('inspect-expand');
  function expandCard(on) {
    inspectCard.classList.toggle('expanded',on);expand.setAttribute('aria-expanded',String(on));
    expand.setAttribute('aria-label',on?'收起检查说明':'展开检查说明');
  }
  expand.addEventListener('click',()=>expandCard(!inspectCard.classList.contains('expanded')));
  let previousInspection='';
  new MutationObserver(()=>{
    const selected=inspectCard.hidden?'':inspectCard.dataset.inspectId||'';
    if(selected!==previousInspection){previousInspection=selected;expandCard(false);}
  }).observe(inspectCard,{attributes:true,attributeFilter:['data-inspect-id','hidden']});
  const collapse=byId('bench-collapse');
  collapse.addEventListener('click',()=>{
    const folded=body.classList.toggle('bench-collapsed');
    collapse.setAttribute('aria-expanded',String(!folded));
    collapse.title=folded?'展开工作台':'收起工作台';collapse.setAttribute('aria-label',collapse.title);
  });
  function clean(on) {
    resetPopover();body.classList.toggle('clean-view',on);
    byId('clean-view').setAttribute('aria-pressed',String(on));
    if(on)byId('viewport').focus({preventScroll:true});
  }
  byId('clean-view').addEventListener('click',()=>clean(!body.classList.contains('clean-view')));
  byId('exit-clean').addEventListener('click',()=>clean(false));
  window.addEventListener('keydown',event=>{
    if(event.code!=='KeyH'||event.repeat||event.ctrlKey||event.altKey||event.metaKey||event.target.closest?.('input,textarea,select,[contenteditable=true]'))return;
    event.preventDefault();clean(!body.classList.contains('clean-view'));
  });
}
