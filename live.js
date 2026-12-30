"use strict";
const screenCanvas=document.querySelector("canvas");
const display=glyphRenderer(screenCanvas);
const durations=[24,24,0,23,25,0,24,20,20,60,90];
const mouse={x:.5,y:.5,cx:.5,cy:.5,strength:0,wave:2};
let scene=0, elapsed=0, dwell=0, last=0, paused=false, touring=true;
let arrival=1;
let pitch=0,targetPitch=0,spin=0;
let turn=0, targetTurn=0, zoom=1, targetZoom=1, resized=true, due=0;
let aimX=.5, aimY=.5, active=false, drag=null;
const view={bloom:true,streak:true,points:false,mounds:false,colors:true,banyan:false,timePass:true};
function resize(){
  resized=false;
  const native=Math.min(devicePixelRatio,2);
  const scale=Math.min(native,tune.detail*Math.min(native,Math.sqrt(5400000/(innerWidth*innerHeight))));
  screenCanvas.width=Math.round(innerWidth*scale);
  screenCanvas.height=Math.round(innerHeight*scale);
  const base=Math.min(innerWidth*native,2048,2048*innerWidth/innerHeight);
  // 16 million pixels keeps the buffers near 150 MB.
  view.width=Math.round(Math.min(tune.detail>1?base*tune.detail:Math.min(screenCanvas.width,base),
    Math.max(base,Math.sqrt(16e6*innerWidth/innerHeight)),8192,8192*innerWidth/innerHeight));
  // Stars are sized in pixels, so they follow the render resolution.
  view.sharpness=tune.detail===1?1:view.width/base;
  view.height=Math.round(view.width*innerHeight/innerWidth);
}
addEventListener("resize",()=>resized=true);
function advance(direction,auto=false){
  const choices=controls.images();
  const next=(choices.indexOf(scene)+direction+choices.length)%choices.length;
  select(choices[next],auto);
}
function select(i,auto=false){
  scene=i;
  elapsed=dwell=0;
  arrival=auto?0:1;
  touring=auto;
  targetZoom=1;
  targetTurn=0;
  targetPitch=0;
  controls.enter();
}
function point(e){
  aimX=e.clientX/innerWidth;
  aimY=e.clientY/innerHeight;
  active=true;
}
screenCanvas.onpointerdown=e=>{
  point(e);
  drag={x:e.clientX,y:e.clientY,turn:targetTurn,pitch:targetPitch};
  screenCanvas.setPointerCapture(e.pointerId);
};
screenCanvas.onpointermove=e=>{
  point(e);
  if(drag){
    targetTurn=drag.turn-tau*(e.clientX-drag.x)/innerWidth;
    targetPitch=Math.max(-1.48,Math.min(1.48,drag.pitch-PI*(e.clientY-drag.y)/innerHeight));
  }
};
screenCanvas.onpointerup=e=>{
  if(drag && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6){
    mouse.cx=aimX;
    mouse.cy=aimY;
    mouse.wave=0;
  }
  drag=null;
};
screenCanvas.onpointercancel=()=>drag=null;
screenCanvas.onpointerleave=()=>active=false;
screenCanvas.ondblclick=()=>{
  targetZoom=1;
  targetTurn=0;
  targetPitch=0;
  spin=0;
  aimX=aimY=.5;
};
screenCanvas.onwheel=e=>{
  e.preventDefault();
  point(e);
  targetZoom=Math.min(3.5,Math.max(.62,targetZoom*Math.exp(-e.deltaY*.0016)));
};
addEventListener("keydown",e=>{
  if(e.metaKey||e.ctrlKey||e.altKey||controls.busy(e))return;
  const key=e.key.toLowerCase();
  if(key==="arrowright") advance(1);
  if(key==="arrowleft") advance(-1);
  if(/^[124589]$/.test(key))select(Number(key)-1);
  if(key==="0")select(9);
  if(key==="w")select(10);
  if(key===" ") paused=!paused;
  if(key==="a"){touring=!touring;dwell=0;}
  if(key==="f") document.fullscreenElement?document.exitFullscreen():screenCanvas.requestFullscreen();
  if(key==="+"||key==="=")controls.nudge("density",-15);
  if(key==="-")controls.nudge("density",15);
});
function paint(now){
  requestAnimationFrame(paint);
  const interval=controls.limit?1000/controls.limit:0;
  if(now<due-1)return;
  due=Math.max(due+interval,now);
  const dt=Math.min(Math.max(.075,interval*.0015),(now-last)/1000);
  last=now;
  if(resized)resize();
  if(!paused){
    elapsed+=dt*tune.speed;
    // Backward playback loops. 64 seconds is a whole number of aurora cycles.
    if(elapsed<0)elapsed+=64;
    dwell+=dt;
    arrival=Math.min(1,arrival+dt);
    spin+=dt*tune.spin*PI/180;
  }
  const duration=(durations[scene]||24)*tune.dwell;
  if(touring&&dwell>=duration)advance(1,true);
  const follow=1-Math.exp(-dt*8);
  mouse.x+=(aimX-mouse.x)*follow;
  mouse.y+=(aimY-mouse.y)*follow;
  mouse.strength+=((active?1:0)-mouse.strength)*follow;
  mouse.wave+=dt*.68;
  turn+=(targetTurn-turn)*follow;
  zoom+=(targetZoom-zoom)*follow;
  view.mx=(mouse.x-.5)*2;
  view.my=(mouse.y-.5)*2;
  view.turn=turn+spin;
  pitch+=(targetPitch-pitch)*follow;
  view.pitch=pitch;
  view.zoom=zoom;
  const fade=touring?Math.min(smooth(0,1,arrival),smooth(0,1.2,duration-dwell)):1;
  display(scene,elapsed,view,mouse,fade);
  controls.sync(now);
}
controls.start();
const chosen=controls.hashes.indexOf(location.hash.slice(1).replace(/^tree-2$/,"silver-lake"));
if(chosen>=0&&chosen!==6)select(chosen);
requestAnimationFrame(paint);
