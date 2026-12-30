"use strict";
const {sin,cos,PI,sqrt,abs}=Math, tau=PI*2,starCount=3400;
function smooth(a,b,t){
  const x=Math.min(1,Math.max(0,(t-a)/(b-a)));
  return x*x*(3-2*x);
}
function random(i){
  const n=sin(i*123.412+17.27)*47382.11;
  return n-Math.floor(n);
}
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mul=(a,s)=>a.map(x=>x*s);
const unit=a=>mul(a,1/(Math.hypot(...a)||1));
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const mix=(a,b,f)=>add(mul(a,1-f),mul(b,f));
const white=[1,.89,.74],green=[.19,.65,.45],gold=[1,.62,.21];
const still=[0,0,0,0];
function buildScene(index){
  const vertices=[],faces=[],layout=[],timing=[];
  let watchTiming;
  // Sample a parametric patch and derive smooth normals from its two tangents.
  function patch(m,n,sample,motion=still,material=0){
    const start=vertices.length/13, stride=m+1;
    const grid=[];
    for(let j=0;j<=n;j++)for(let i=0;i<=m;i++)grid.push(sample(i/m,j/n));
    const [cols,rows]=patchLayout(grid,m,n,material);
    let distance=0;
    const first=Math.floor(random(start)*64);
    for(let j=0;j<=n;j++){
      if(j) distance+=Math.hypot(...sub(grid[j*stride][0],grid[(j-1)*stride][0]));
      for(let i=0;i<=m;i++){
        const k=j*stride+i, a=start+k;
        const du=sub(grid[k+(i<m?1:0)][0],grid[k-(i?1:0)][0]);
        const dv=sub(grid[k+(j<n?stride:0)][0],grid[k-(j?stride:0)][0]);
        vertices.push(...grid[k][0],...unit(cross(du,dv)),...grid[k][1],...motion);
        const column=material===1?i/m:cols*i/m;
        const row=material===4?distance/7.7:material===1?j/n:rows*j/n;
        layout.push(column,row,material,first);
        if(watchTiming){
          const sweep=motion[0]===25 ? (Math.abs(grid[k][0][1])-363)/430
            : motion[0]===24 ? j/n : motion[0]===23 ? i/m : .8*i/m+.2*j/n;
          timing.push(...watchTiming,sweep);
        }
        if(i<m&&j<n)faces.push(a,a+1,a+stride,a+1,a+stride+1,a+stride);
      }
    }
  }
  function tube(path,radius,color,motion=still,steps=18,sides=7,material=(index===2||index===7||index===8)?5:0){
    const centers=Array.from({length:steps+1},(_,i)=>path(i/steps));
    let axis=[0,0,1];
    const frames=centers.map((p,i)=>{
      const dir=unit(sub(centers[Math.min(i+1,steps)],centers[Math.max(i-1,0)]));
      if(Math.abs(dir.reduce((s,x,k)=>s+x*axis[k],0))>.998)axis=[0,1,0];
      const other=unit(cross(dir,axis));
      axis=unit(cross(other,dir));
      return [axis,other];
    });
    patch(sides,steps,(u,v)=>{
      const i=Math.round(v*steps),[a,b]=frames[i];
      const offset=add(mul(a,cos(tau*u)),mul(b,sin(tau*u)));
      return [add(centers[i],mul(offset,typeof radius==="function"?radius(v):radius)),color];
    },motion,material);
  }
  function flower(center,r,seed,paint,bunch){
    const motion=bunch?[7,seed*.17,0,0]:[1,1,seed,0];
    const [x,y,z]=center;
    const stem=u=>{
      const reach=bunch?u*u:u;
      const sway=bunch?14:42;
      return [x*reach+sway*sin(u*PI+seed)*sin(PI*u),510+(y-510)*u,
              z*reach+(bunch?-84:60)*sin(PI*u)];
    };
    tube(stem,6,green,motion);
    for(let j=0;j<(bunch?1:4);j++){
      const p=stem(.23+j*.15), a=seed+j*2.4;
      patch(8,16,(u,v)=>{
        const w=(u-.5)*68*sin(PI*v), d=v*148;
        return [add(p,[d*cos(a)-w*sin(a),-d*.67+32*sin(PI*v)+abs(w)*.52,d*sin(a)+w*cos(a)]),
                mul(green,1-.44*abs(2*u-1)+.27*cos(v*48+u*6))];
      },motion,2);
    }
    const normal=unit([x/690,-.22+.12*sin(seed),.9+z/480]);
    const right=unit(cross([0,1,0],normal)),down=cross(normal,right);
    const local=(a,b,c)=>add(center,add(mul(right,a),add(mul(down,b),mul(normal,c))));
    for(let layer=0;layer<7;layer++){
      const f=1-layer/7, count=[7,7,8,8,7,6,4][layer];
      for(let i=0;i<count;i++){
        const id=seed+layer*12+i*31;
        const angle=tau*i/count+layer*2.399+seed+.22*random(id);
        const len=r*(.52+.48*f)*(.92+.13*random(id+3));
        const spine=[];
        let d=.025*r,h=0;
        for(let j=0;j<=16;j++){
          const s=j/16, bend=.08+f*1.04+(.76-.19*f)*s*s+.11*sin(id+4*s);
          d+=len*sin(bend)/17;
          h+=len*cos(bend)/17;
          spine.push([d,h,bend]);
        }
        patch(22,16,(u,s)=>{
          const v=2*u-1, [radial,height,bend]=spine[Math.round(s*16)];
          const wave=sin(5*v+id)+.48*sin(11*v+id*3)+.25*sin(21*v+id);
          const width=len*(.12+.36*sin(s*2.18));
          const fold=len*(.14*v*v+.057*wave*s*s);
          const a=radial-fold*cos(bend)-len*.16*v*v*s;
          const b=width*v+.094*len*s*s;
          const c=height+fold*sin(bend)+.038*len*wave*s**3;
          const edge=smooth(.91,1,s)+.34*abs(v)**8;
          const tint=mix(paint,white,Math.min(1,(bunch?.27:.55)*edge+.19*(1-f)));
          const light=(.18+.92*s**3+.95*edge+.19*cos(v*36+s*5)**8)*(1-.36*v*v);
          return [local(a*cos(angle)-b*sin(angle),a*sin(angle)+b*cos(angle),c),mul(tint,light)];
        },bunch?[12,x,y,z]:motion,bunch?3:7);
      }
    }
    if(!bunch)for(let j=0;j<9;j++){
      tube(u=>{
        const a=seed+j*.87+u*3.1+.34*sin(11*u+j);
        const d=r*(.7+.49*sin(PI*u)+.13*sin(j+u*16));
        return local(d*cos(a),d*sin(a),r*(.18+.37*sin(u*9+j)));
      },2.1,mix(paint,white,.59),motion,64,4);
    }
  }
  function garden(bunch){
    const poses=bunch?[[0,-315,-70,115],[-146,-211,24,115],[144,-214,10,120],
      [-162,-27,123,111],[168,-27,125,104],[0,-108,183,103],[-279,60,35,87],[276,61,31,93],
      [-305,-113,13,98],[304,-118,-4,103],[-19,44,141,100]]:
      [[38,-222,-102,203],[-218,-5,129,161],[181,88,-49,182]];
    const colors=bunch?[[.88,.025,.12],[1,.25,.54],[1,.67,.73],[.93,.045,.17],[1,.49,.65],[1,.91,.87]]:
      [[1,.24,.44],[1,.46,.66],[1,.48,.41]];
    poses.forEach(([x,y,z,r],i)=>flower([x,y,z],r,i,colors[i%colors.length],bunch));
    if(bunch)patch(96,24,(u,v)=>{
      const a=u*tau,r=43+v*(260+17*cos(a*13));
      return [[r*cos(a),302-v*(228+21*sin(a*5)),.41*r*sin(a)],
              mul([1,.69,.78],1.34+.48*cos(13*a+v))];
    },[13,9,0,0],6);
    if(bunch)for(const side of [-1,1]){
      tube(u=>[side*141*sin(u*PI),305+37*sin(u*tau),100+24*cos(u*tau)],14,colors[0],[13,10.3,0,0],36);
      tube(u=>[side*92*u,312+166*u,90+25*sin(u*6)],13,colors[0],[13,10.6,0,0]);
    }
  }

  function tree(){
    let left=Infinity,right=-Infinity;
    function branch(p,dir,len,level,id){
      const end=add(p,[dir[0]*len*.81,dir[1]*len,dir[2]*len*.84]);
      const curve=u=>add(mix(p,end,u),[sin(PI*u)*len*.12,0,sin(tau*u)*len*.046]);
      const radius=u=>(1-.53*u)*2**level*1.03+.64;
      tube(curve,radius,[.49,.47,.63],[1,0,0,0],14,14);
      if(level>=3)for(let j=0;j<13;j++){
        tube(u=>{
          const a=tau*j/13+u*1.4, r=radius(u);
          return add(curve(u),[r*cos(a),0,r*sin(a)]);
        },1.1,[.76,.75,.87],[1,0,0,0],12,4);
      }
      if(level){
        const count=level>3?4:3;
        for(let j=0;j<count;j++){
          const a=tau*j/count+id*2.4;
          const reach=.45+.93*random(id+j);
          const next=unit(add(mul(dir,.84),[reach*cos(a),-.55+random(id+j*3)*.75,reach*sin(a)]));
          const leader=level===5 && j===1;
          branch(end,leader ? unit([-.16,-1,.13]) : next,
            len*(leader ? .94 : .62+.18*random(id*7+j)),level-1,id*4+j);
        }
      }else{
        // Layer small sprays around a twig, including a lower skirt of hanging leaves.
        const cluster=30+31*random(id+112);
        for(let i=0;i<80;i++){
          const seed=id*80+i, angle=seed*2.4;
          const spray=id*5+i%5, az=spray*2.4;
          const reach=cluster*(.32+.5*random(spray));
          const r=cluster*.55*sqrt(random(seed));
          const pos=add(end,[cos(az)*reach+cos(angle)*r,
            cluster*(1.6*random(spray+42)-.63)+r*(random(seed+1)-.5)*2,
            sin(az)*reach+sin(angle)*r]);
          left=Math.min(left,pos[0]);
          right=Math.max(right,pos[0]);
          const size=4.2+random(seed+4)*4.7;
          const exposure=(.29+.81*random(spray+73)**2)*(.58+.42*smooth(130,-230,pos[1]));
          const color=mul(mix([.24,.26,.34],[1.85,1.87,2.],random(seed+8)**1.35),exposure);
          const motion=[3,...pos];
          patch(1,1,(u,v)=>{
            const a=(2*u-1)*size,b=(2*v-1)*size;
            return [add(pos,[a*cos(.96*sin(angle)),b+a*.3*sin(angle),a*sin(.96*sin(angle))+b*.26]),color];
          },motion,1);
        }
      }
    }
    branch([64,378,0],[-.35,-1,0],232,5,1);
    // Keep a margin on either side of the crown, even as its shape changes.
    const halfWidth=(right-left)*.56, center=(left+right)/2;
    for(let i=0;i<2550;i++){
      const a=i*2.4, r=sqrt(random(i+87));
      const x=center+halfWidth*r*cos(a), z=halfWidth*.52*r*sin(a);
      const shade=(1-.68*smooth(.7,1,r))*(.08+.39*random(i+521)**2);
      patch(1,1,(u,v)=>[[x+9*u,378+4*v-3*random(i),z+8*v],mul([.77,.8,.99],shade)],still,1);
    }
  }
  function classicWatch(){
    function wheel(x,y,z,r,teeth,speed){
      const motion=[2,speed,x,y];
      const rings=teeth?[[r-21,r,14],[5,19,24],[r-30,r-26,10]]:[[303,361,53],[278,293,11],[297,302,9],[357,370,12]];
      for(const [inner,outer,height] of rings){
        const count=teeth?teeth*8:176;
        patch(count,4,(u,v)=>{
          const a=u*tau;
          const tooth=teeth&&outer===r?10*smooth(-.25,.25,cos(a*teeth)):0;
          const d=(v===0||v>=.75)?inner:outer+tooth;
          const finish=teeth?gold:mul(gold,.72+.19*cos(44*a));
          const base=z+(!teeth&&inner!==303?42:0);
          return [[x+d*cos(a),y+d*sin(a),base+(v===.5||v===.75?-height:height)],v===0?white:finish];
        },!teeth&&inner===303?[14,0,0,0]:motion,teeth?5:4);
      }
      for(let j=0;j<(teeth?6:60);j++){
        const a=j*tau/(teeth?6:60);
        tube(u=>{
          const d=teeth?u*(r-31)+16:310+u*(j%5?16:37);
          return [x+d*cos(a),y+d*sin(a),z+(teeth?0:57)];
        },teeth?6:j%5?2:5,teeth?gold:white,motion,2);
      }
      if(teeth){
        tube(u=>[x+10*cos(u*tau),y+10*sin(u*tau),z+27],4,white,motion,22);
      }
    }
    wheel(0,0,0,0,0,0);
    patch(156,22,(u,v)=>{
      const a=u*tau,d=304*v;
      const grain=.17+.075*cos(d*.73)+.065*sin(a*56);
      return [[d*cos(a),d*sin(a),-76],mul(gold,grain)];
    },[14,0,0,0],4);
    wheel(-113,-77,-27,137,24,.45);
    wheel(108,-30,-12,82,15,-.72);
    wheel(39,150,3,110,20,.54);
    wheel(-126,92,26,56,10,-1.08);
    wheel(102,-177,26,55,10,1.08);
    wheel(-25,35,-4,56,10,-1.08);
    wheel(182,113,-21,47,9,-1.2);
    wheel(-211,46,-11,43,8,1.35);
    tube(u=>{
      const a=u*tau*5,r=7+u*41;
      return [102+r*cos(a),-177+r*sin(a),58];
    },2.6,white,[2,1.08,102,-177],160,5);
    tube(u=>[372+u*42,0,0],32,gold,[14,0,0,0],4,18);
    for(let j=0;j<6;j++)tube(u=>[375+j*7,34*cos(u*tau),34*sin(u*tau)],2.4,white,[14,0,0,0],24);
    for(let i=0;i<3;i++){
      const a=[-1.05,.84,2.9][i];
      const movement=[2,[.001,.016,1.3][i],0,0];
      tube(u=>{const d=u*[213,289,318][i]-27;return [d*sin(a),-d*cos(a),66+i*12];},
           u=>i===2?3:3+14*(1-u),i===2?gold:mul(white,1.65),movement,12);
      tube(u=>[17*cos(u*tau),17*sin(u*tau),70+i*12],6,gold,movement,22);
    }
    for(let j=0;j<=36;j++){
      const a=j*1.5*PI/36-PI*.25;
      for(let k=-1;k<=1;k++){
        const center=k*75;
        tube(u=>[center+(u-.5)*(k?46:96),548*cos(a),-246-348*sin(a)],24,
             k?mul(gold,.5):[.52,.44,.32],still,2,10);
      }
    }
  }
  function softWatch(){
    const soft=index===8;
    const brass=[1.18,.79,.34], steel=[1.22,1.18,1.06], bronze=[.66,.38,.17];
    const fixed=[22,0,0,0];
    // Each part has an engraving time, a sweep duration and a height above the movement.
    function layer(start,duration,lift=0){
      watchTiming=[start,duration,lift];
    }
    function ring(x,y,z,inner,outer,depth,color,motion=fixed,teeth=0,offset=0){
      const steps=teeth?teeth*12:240;
      const profile=[[inner,0],[outer,0],[outer,-depth],[inner,-depth],[inner,0]];
      patch(steps,4,(u,v)=>{
        const a=u*tau+offset;
        const [radius,h]=profile[v*4];
        const tooth=teeth && radius===outer ? 3.6*smooth(-.38,.45,cos(u*tau*teeth)) : 0;
        const d=radius+tooth;
        const metal=mul(color,v===0?1.24:v===.25?1:.58);
        return [[x+d*cos(a),y+d*sin(a),z+h],metal];
      },motion,teeth?5:4);
    }
    function wire(x,y,z,r,width,color,motion=fixed){
      tube(u=>[x+r*cos(tau*u),y+r*sin(tau*u),z],width,color,motion,120,6);
    }
    // Pitch radii are proportional to tooth count. Set the next axle and its
    // tooth phase from the preceding wheel, with a tooth facing a gap.
    const train=[[30,0,0],[18,0,1.35],[12,1.16,2.1],[22,2.25,2.75],
                 [14,3.24,3.36],[10,3.7,3.92]];
    let x=-87,y=-32,previous=0,phase=0,speed=-.14;
    for(const [teeth,line,start] of train){
      const r=teeth*3.6;
      if(previous){
        const distance=(previous+teeth)*3.6;
        x+=distance*cos(line);
        y+=distance*sin(line);
        phase=line+PI+(PI-previous*(line-phase))/teeth;
        speed*=-previous/teeth;
      }
      const motion=[20,speed,x,y];
      const metal=teeth>20?mul(brass,1.45):mul(gold,1.65);
      layer(start,1.46);
      const rimWidth=soft?17:Math.min(24,r*.46);
      ring(x,y,0,r-rimWidth,r-1.9,15,metal,motion,teeth,phase);
      layer(start+.18,1.25);
      wire(x,y,1,r-rimWidth,1.35,steel,motion);
      for(let i=0;i<6;i++){
        layer(start+.2+i*.155,.45);
        const a=phase+tau*i/6;
        patch(22,3,(u,v)=>{
          const d=12+(r-26)*u;
          const w=(v-.5)*(soft?17-4*u:Math.min(23-5*u,r*.4));
          return [[x+d*cos(a)-w*sin(a),y+d*sin(a)+w*cos(a),-1],metal];
        },motion,5);
      }
      layer(start+.48,.86);
      ring(x,y,4,5,19,14,metal,motion);
      wire(x,y,6,13,2,steel,motion);
      wire(x,y,8,6,3,steel,motion);
      previous=teeth;
    }

    // The outer end of the hairspring is pinned to the bridge.
    const bx=101,by=-146;
    const balance=[21,0,bx,by];
    layer(4.45,1.45,52);
    ring(bx,by,30,soft?53:51,59,8,brass,balance);
    wire(bx,by,33,57,2,steel,balance);
    for(let i=0;i<3;i++){
      const a=tau*i/3;
      tube(u=>[bx+55*u*cos(a),by+55*u*sin(a),24],3,bronze,balance,12);
    }
    tube(u=>{
      const a=tau*4.5*u, r=7+44*u;
      return [bx+r*cos(a),by+r*sin(a),36];
    },2.05,mul(steel,1.65),[24,0,bx,by],360,6);
    wire(bx,by,38,7,3,steel,balance);
    tube(u=>[bx-51,by,24+16*u],4,brass,fixed,8);

    layer(4.25,2.15,-60);
    ring(0,0,-29,0,329,12,soft?[.27,.16,.09]:[.15,.095,.06]);
    ring(0,0,-23,224,331,5,bronze);
    for(let i=0;i<3;i++)wire(0,0,-21,231+7*i,1,brass);
    layer(5.2,2.45,-45);
    ring(0,0,29,325,352,70,brass);
    ring(0,0,37,331,356,12,bronze);
    for(const side of [-1,1]){
      for(const end of [-1,1]){
        tube(u=>[side*108,end*(322+100*u),-8],14,brass,fixed,14,10);
      }
    }
    tube(u=>[350+u*45,0,0],27,brass,fixed,8,24);
    for(let i=0;i<7;i++){
      const x=354+i*6;
      tube(u=>[x,28*cos(tau*u),28*sin(tau*u)],1.7,steel,fixed,36);
    }

    layer(5.65,2.4,188);
    ring(0,0,44,221,330,10,[.94,.86,.68]);
    wire(0,0,46,224,2,brass);
    wire(0,0,46,314,2,brass);
    for(let i=0;i<60;i++){
      const a=i*tau/60;
      const major=i%5===0;
      layer(5.9+i*.03,.4,188);
      tube(u=>{
        const r=304-u*(major?57:18);
        return [r*cos(a),r*sin(a),50];
      },major?6:2.3,major?mul(steel,1.75):mul(brass,1.5),fixed,6);
    }
    layer(6.65,2.05,337);
    ring(0,0,83,318,354,46,brass);
    wire(0,0,84,322,2,steel);
    wire(0,0,84,348,3,bronze);
    wire(0,0,86,352,1.5,brass);

    // Hands set to 10:10, then advance from a common escapement clock.
    for(let i=0;i<3;i++){
      layer(7.15+i*.28,1.25,196+i*13);
      const motion=[23,i,0,0], z=55+i*10;
      const length=[186,279,306][i];
      const color=i===2?[2.1,.84,.32]:mul(steel,1.55);
      patch(48,4,(u,v)=>{
        const width=i===2?3.5:2+14*sin(PI*u)**.62;
        return [[(v-.5)*2*width,(length+36)*u-36,z],color];
      },motion,5);
      wire(0,0,z+1,16-i*3,4,i===2?steel:brass,motion);
      if(i===2)wire(0,-33,z+1,11,3,steel,motion);
    }

    layer(9.4,2.75);
    for(const end of [-1,1]){
      for(let row=0;row<18;row++){
        const y=end*(363+row*24);
        for(let link=-1;link<=1;link++){
          const width=link?46:88;
          const z=-34-row*3;
          const color=link?[.71,.65,.51]:[1.06,.92,.77];
          patch(18,6,(u,v)=>[[link*69+width*(u-.5),y+end*22*v,z+5*sin(PI*v)],color],
                [25,0,0,0],5);
        }
      }
    }
  }
  [()=>garden(false),tree,null,()=>garden(true),null,null,null,classicWatch,softWatch][index]();
  const starStart=vertices.length/13;
  for(let i=0;i<starCount*5;i++){
    layout.push(0,0,0,0);
    if(watchTiming)timing.push(0,0,0,0);
    const a=i*2.4,d=880+random(i)*1060;
    vertices.push(d*cos(a),1840*(random(i+3)-.5),d*sin(a),0,0,1,.82,.78,1,6,i,1.6+random(i)*3.2,0);
  }
  return {vertices,faces,starStart,layout,timing};
}
