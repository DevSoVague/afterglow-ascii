"use strict";
// The browser keeps a single photo. A depth provider can return an aligned image Blob.
const photo = {cloud:null, source:null, depth:null, provider:null, invert:false};
let loadVersion=0;
const notice=document.querySelector("output");
let noticeTimer;
function announce(message){
  notice.textContent=message;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>notice.textContent="",2800);
}

async function pixels(blob,w,h){
  const bitmap=await createImageBitmap(blob,{imageOrientation:"from-image"});
  try{
    const canvas=document.createElement("canvas");
    const ratio=Math.min(1,780/Math.max(bitmap.width,bitmap.height));
    canvas.width=w||Math.max(1,Math.round(bitmap.width*ratio));
    canvas.height=h||Math.max(1,Math.round(bitmap.height*ratio));
    const pen=canvas.getContext("2d",{willReadFrequently:true});
    pen.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return pen.getImageData(0,0,canvas.width,canvas.height);
  }finally{bitmap.close();}
}

// Broad tone and a center bias give a soft relief when no distance data is available.
function estimateDepth(image){
  const {width:w,height:h}=image;
  const canvas=document.createElement("canvas");
  canvas.width=w;
  canvas.height=h;
  const pen=canvas.getContext("2d",{willReadFrequently:true});
  pen.putImageData(image,0,0);
  pen.filter="blur("+Math.max(1,Math.min(w,h)/36)+"px)";
  pen.drawImage(canvas,0,0);
  const blurred=pen.getImageData(0,0,w,h).data;
  const depth=new Float32Array(w*h);
  for(let i=0;i<depth.length;i++){
    const u=(i%w+.5)/w-.5, v=(Math.floor(i/w)+.5)/h-.5;
    const tone=(blurred[i*4]*.3+blurred[i*4+1]*.59+blurred[i*4+2]*.11)/255;
    depth[i]=.15+.39*Math.exp(-6*(u*u+v*v))+.35*tone+.1*v;
  }
  return depth;
}

function photoCloud(image,depth){
  const {width:w,height:h,data}=image;
  const maxThreads=450;
  const xyz=new Float32Array((w*h+maxThreads*48)*13);
  const anchors=[];
  let cursor=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x, k=i*4;
    if(data[k+3]<20)continue;
    const u=(x+.5)/w-.5,v=(y+.5)/h-.5;
    const right=x+1<w?k+4:k, bottom=y+1<h?k+w*4:k;
    let edge=0;
    for(let j=0;j<3;j++)edge+=Math.abs(data[k+j]-data[right+j])+Math.abs(data[k+j]-data[bottom+j]);
    const seed=random(i+3);
    const contour=Math.min(1,edge/210);
    // Structure arrives first. Finer details settle from the center toward the edges.
    const delay=.08+.84*Math.hypot(u,v)+.19*seed-.19*contour+.07*v;
    if(contour>.25&&seed>.92)anchors.push(cursor);
    xyz[cursor++]=u;
    xyz[cursor++]=v;
    xyz[cursor++]=depth[i]-.5;
    xyz[cursor++]=contour;
    xyz[cursor++]=seed;
    xyz[cursor++]=delay;
    for(let j=0;j<3;j++)xyz[cursor++]=data[k+j]/255*data[k+3]/255;
    xyz[cursor++]=10;
    xyz[cursor++]=random(i+71);
    xyz[cursor++]=random(i+41);
    xyz[cursor++]=random(i+91);
  }
  if(!cursor)throw Error("The image is transparent.");
  // Sample edge anchors across the whole image. Each strand stays attached to its point.
  const strands=Math.min(maxThreads,anchors.length);
  for(let i=0;i<strands;i++){
    const from=anchors[Math.floor(i*anchors.length/strands)];
    for(let j=1;j<=48;j++){
      xyz.copyWithin(cursor,from,from+13);
      xyz[cursor+9]=11;
      xyz[cursor+11]=j/48;
      cursor+=13;
    }
  }
  return {vertices:xyz.subarray(0,cursor),faces:[],starStart:0,width:w,height:h};
}

async function loadPhoto(source,map=null){
  const version=++loadVersion;
  if(!source){announce("Open a photo first with O");return;}
  announce("Building point cloud…");
  try{
    const image=await pixels(source);
    const {width,height}=image;
    let fallback=false;
    if(!map&&photo.provider){
      try{map=await photo.provider(source);}
      catch(error){console.warn(error);fallback=true;}
    }
    if(version!==loadVersion)return;
    const depth=map?await pixels(map,width,height):null;
    if(version!==loadVersion)return;
    const values=depth?Float32Array.from({length:width*height},(_,i)=>depth.data[4*i]/255):estimateDepth(image);
    const cloud=photoCloud(image,values);
    Object.assign(photo,{cloud,source,depth:map,invert:false});
    paused=false;
    select(6);
    announce(fallback?"Depth provider failed · using relief":map?"Depth map loaded":"Photo loaded · D adds a depth map");
  }catch(error){
    if(version===loadVersion)announce("Could not load image. Try JPEG or PNG.");
    console.warn(error);
  }
}

function importFiles(files){
  const images=Array.from(files).filter(f=>f.type.startsWith("image/")||/\.(png|webp|jpe?g)$/i.test(f.name));
  const depth=images.find(f=>/[._-]depth\./i.test(f.name));
  const source=images.find(f=>f!==depth);
  if(source||depth)loadPhoto(source||photo.source,depth);
  else announce("Choose an image file");
}
const picker=document.querySelector("#photo");
const mapPicker=document.querySelector("#depth");
picker.onchange=()=>{importFiles(picker.files);picker.value="";};
mapPicker.onchange=()=>{
  if(mapPicker.files[0])loadPhoto(photo.source,mapPicker.files[0]);
  mapPicker.value="";
};
addEventListener("dragover",e=>e.preventDefault());
addEventListener("drop",e=>{e.preventDefault();importFiles(e.dataTransfer.files);});
addEventListener("paste",e=>{if(e.clipboardData.files.length)importFiles(e.clipboardData.files);});

const camera=document.querySelector("video");
let cameraVersion=0;
function stopCamera(){
  cameraVersion++;
  camera.srcObject?.getTracks().forEach(track=>track.stop());
  camera.srcObject=null;
  camera.hidden=true;
}
async function capture(){
  if(camera.srcObject){
    if(!camera.videoWidth)return;
    const canvas=document.createElement("canvas");
    canvas.width=camera.videoWidth;
    canvas.height=camera.videoHeight;
    canvas.getContext("2d").drawImage(camera,0,0);
    stopCamera();
    canvas.toBlob(blob=>loadPhoto(blob));
    return;
  }
  const id=++cameraVersion;
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1920}},audio:false});
    if(id!==cameraVersion){stream.getTracks().forEach(track=>track.stop());return;}
    camera.srcObject=stream;
    camera.hidden=false;
    await camera.play();
    announce("C or click to capture · Esc to cancel");
  }catch(error){
    if(id===cameraVersion){stopCamera();announce("Camera unavailable · O opens a photo");}
  }
}
camera.onclick=capture;
addEventListener("pagehide",stopCamera);
addEventListener("keydown",e=>{
  if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||controls.busy(e))return;
  const key=e.key.toLowerCase();
  if(key==="escape")stopCamera();
  if(key==="c")capture();
  if(key==="o"||key==="d"){
    stopCamera();
    (key==="o"?picker:mapPicker).click();
  }
  if(key==="7"&&photo.cloud)select(6);
  if(key==="r"){elapsed=0;paused=false;}
  if(key==="b")view.bloom=!view.bloom;
  if(key==="s")view.streak=!view.streak;
  if(key==="p")view.points=!view.points;
  if(scene===6){
    if(key==="i")photo.invert=!photo.invert;
    if(key==="["||key==="]")controls.nudge("depth",key==="]"?15:-15);
  }
});
window.Afterglow={
  loadPhoto,
  setDepthProvider(provider){photo.provider=provider;},
  replay(){elapsed=0;paused=false;}
};
