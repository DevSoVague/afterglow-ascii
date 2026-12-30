"use strict";
// Each material has a persistent sequence. Coordinates are measured along the
// mesh so rotation, opening petals and zoom all move the same ink with the part.
const lettering = [
  "root.branch.twig.seed. ",
  "o*x+o:a%*o+x.:*+oO+x:vs;u*c+e.",
  "stem.leaf.vein.vine... ",
  "oO@8o+*@xo.rosae+oO** ",
  "00:01:02:03:04:05:06:07:08:09:10:11:12:13:14:15:16:17:18:19:20:21:22:23:",
  "escapement.balance.wheel.spring.pinion.barrel.",
  "/|/|/||/|/|/||/|/",
  "peony.glow.silk.**+o+*"
];
function materialAtlas(gl){
  const canvas=document.createElement("canvas");
  canvas.width=2048;
  canvas.height=lettering.length*48;
  const pen=canvas.getContext("2d");
  pen.fillStyle="white";
  pen.font="bold 41px Menlo, monospace";
  pen.textAlign="center";
  pen.textBaseline="middle";
  lettering.forEach((text,row)=>{
    for(let i=0;i<64;i++)pen.fillText(text[i%text.length],i*32+16,row*48+24);
  });
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.activeTexture(gl.TEXTURE0);
}

// Average three sections to avoid stretching text at tapered tips.
function patchLayout(grid,m,n,material){
  const stride=m+1;
  function span(start,step,count){
    let sum=0;
    for(let k=0;k<count;k++){
      const a=grid[start][0],b=grid[start+step][0];
      sum+=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      start+=step;
    }
    return sum;
  }
  let across=0,along=0;
  for(const fraction of [.2,.5,.8]){
    across+=span(Math.round(n*fraction)*stride,1,m)/3;
    along+=span(Math.round(m*fraction),stride,n)/3;
  }
  const size=[5,7,5,5.5,5,5.5,5.5,4.4][material];
  return [Math.max(1,Math.round(across/size)),Math.max(1,Math.round(along/(size*1.34)))];
}
