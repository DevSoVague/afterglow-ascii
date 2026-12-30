"use strict";
// The Forest world. A small island stands at one focus of an elliptical lake. Forest covers
// the shore and mountains close three sides. The fourth side opens toward the viewer.
// Everything here is plain geometry; forest-render.js lights and draws it.
const forest=(()=>{
  const {sin,cos,PI,sqrt,exp,abs,floor,hypot,atan2}=Math;
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const ease=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x);};
  const WATER=392;

  // ---------------------------------------------------------------- noise
  const table=new Float32Array(65536);
  {
    let a=20261;
    for(let i=0;i<65536;i++){a=(a*48271)%2147483647;table[i]=a/2147483647*2-1;}
  }
  function noise(x,z){
    const i=floor(x),j=floor(z),fx=x-i,fz=z-j;
    const u=fx*fx*fx*(fx*(fx*6-15)+10),v=fz*fz*fz*(fz*(fz*6-15)+10);
    const at=(p,q)=>table[((p&255)|((q&255)<<8))];
    const a=at(i,j),b=at(i+1,j),c=at(i,j+1),d=at(i+1,j+1);
    return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
  }

  // ---------------------------------------------------------------- lake and island
  // Half axes of the lake. The island sits at the origin, which is one focus.
  const LONG=4200, WIDE=3300, FOCUS=sqrt(LONG*LONG-WIDE*WIDE), AXIS=[.36,.933];
  function shoreDistance(x,z){
    const px=x-AXIS[0]*FOCUS,pz=z-AXIS[1]*FOCUS;
    const u=px*AXIS[0]+pz*AXIS[1],v=pz*AXIS[0]-px*AXIS[1];
    const r=hypot(u/LONG,v/WIDE)||1e-6, slope=hypot(u/LONG**2,v/WIDE**2)/r;
    return (r-1)/slope+90*noise(x/700+9,z/700)+38*noise(x/210,z/210+5);
  }
  const RX=690, RZ=455;
  function islandDistance(x,z){
    const a=atan2(z,x), r=hypot(x/RX,z/RZ)||1e-6, slope=hypot(x/RX**2,z/RZ**2)/r;
    return (1-r)/slope+30*sin(a*3+1.1)+16*sin(a*5+2.7)+58*noise(x/240+4,z/240)+22*noise(x/85,z/85+6);
  }
  function island(x,z){
    const d=islandDistance(x,z), rise=d>0?27*(1-exp(-d/100)):Math.max(-80,d*.32), dry=ease(0,130,d);
    return WATER-rise-dry*(11*exp(-(x*x+z*z)/70000)+3.4*sin(x*.017+z*.009)+2.7*sin(z*.023-x*.007+2)+5*noise(x/95,z/95));
  }
  const world=lakeTree({pivot:[0,132,0],inland:islandDistance,land:island});

  // ---------------------------------------------------------------- mountains
  // Where the evening sun goes down, a valley opens between the peaks.
  const SUNSET=27*PI/180;
  function ridges(x,z){
    let sum=0,gain=.5,last=1,f=1;
    for(let i=0;i<7;i++){
      // Rounded crests, so no peak turns into a needle.
      const v=noise(x*f+i*17.3,z*f-i*9.1);
      let n=1.05-sqrt(v*v+.0025+i*.004);
      n*=n;
      sum+=n*gain*last;
      last=clamp(n*1.35,0,1);
      gain*=.45;f*=2.03;
    }
    return sum;
  }
  function ground(x,z){
    const d=shoreDistance(x,z);
    if(d<0)return Math.max(-90,d*.16);
    const low=12*(1-exp(-d/50))+d*.03+ease(100,1500,d)*(70+95*noise(x/820,z/820)+34*noise(x/260,z/260));
    if(d<900)return low;
    // Bearing from the default view: 0 is straight ahead, positive to the right.
    const bearing=atan2(x,-z), open=1-.93*ease(1.75,2.5,abs(bearing));
    const valley=1-.93*exp(-(((bearing-SUNSET)/.155)**2))*ease(900,3500,d);
    const wx=x/5200+.35*noise(x/3900,z/3900+3),wz=z/5200+.35*noise(x/3900+7,z/3900);
    const r=ridges(wx,wz);
    // Broad summits with saddles between them.
    const high=1-abs(noise(x/2700+2,z/2700+8)), summit=.62+.85*high*high*high;
    const front=ease(900,4200,d)*560*r, back=ease(3300,9800,d)*(700+5600*Math.max(0,r-.16)**1.35)*summit;
    return low+(front+back)*open*valley;
  }
  // Rings around the lake grow wider with distance.
  function mountains(){
    const A=1100,R=210,v=new Float32Array((A+1)*(R+1)*7),f=new Uint32Array(A*R*6);
    const cx=AXIS[0]*FOCUS,cz=AXIS[1]*FOCUS;
    let k=0;
    for(let j=0;j<=R;j++)for(let i=0;i<=A;i++){
      const a=i/A*2*PI, t=j/R;
      // Distance outward from the ellipse along the ray from its center.
      const ca=cos(a),sa=sin(a), edge=1/hypot(ca/LONG,sa/WIDE);
      const r=edge-260+t*900+t**2.2*15500, u=ca*r,w=sa*r;
      const x=cx+AXIS[0]*u-AXIS[1]*w,z=cz+AXIS[1]*u+AXIS[0]*w;
      const at=k*7;
      v[at]=x;v[at+1]=WATER-ground(x,z);v[at+2]=z;
      v[at+6]=shoreDistance(x,z);
      k++;
    }
    const W=A+1;
    // Wear down towers that stand far above the land around them.
    for(let pass=0;pass<2;pass++){
      const h=Float32Array.from({length:W*(R+1)},(_,i)=>WATER-v[i*7+1]);
      for(let j=4;j<=R;j++)for(let i=0;i<=A;i++){
        const at=(p,q)=>h[((p+A)%A)+Math.min(R,q)*W];
        const around=(at(i-4,j)+at(i+4,j)+at(i,j-4)+at(i,j+4))/4;
        v[(i+j*W)*7+1]=WATER-Math.min(h[i+j*W],around+380);
      }
    }
    for(let j=0;j<=R;j++)for(let i=0;i<=A;i++){
      const at=(i+j*W)*7,l=(((i+A-1)%A)+j*W)*7,r=(((i+1)%A)+j*W)*7,d=(i+Math.max(0,j-1)*W)*7,u=(i+Math.min(R,j+1)*W)*7;
      const ax=v[r]-v[l],ay=v[r+1]-v[l+1],az=v[r+2]-v[l+2],bx=v[u]-v[d],by=v[u+1]-v[d+1],bz=v[u+2]-v[d+2];
      let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
      const s=(ny>0?-1:1)/(hypot(nx,ny,nz)||1);
      v[at+3]=nx*s;v[at+4]=ny*s;v[at+5]=nz*s;
    }
    k=0;
    for(let j=0;j<R;j++)for(let i=0;i<A;i++){const a=i+j*W;f[k++]=a;f[k++]=a+1;f[k++]=a+W;f[k++]=a+1;f[k++]=a+W+1;f[k++]=a+W;}
    return {vertices:v,faces:f};
  }
  // A height map lets the light pass find mountain shadows.
  const REACH=17000, MAP=256;
  function heightMap(){
    const h=new Float32Array(MAP*MAP);
    for(let j=0;j<MAP;j++)for(let i=0;i<MAP;i++)
      h[i+j*MAP]=Math.max(0,ground((i+.5)/MAP*2*REACH-REACH,(j+.5)/MAP*2*REACH-REACH));
    return h;
  }

  // ---------------------------------------------------------------- forest
  // Species of the western and central Himalaya, each built from lettered cards.
  const SPECIES=[
    {name:"deodar",shape:"cone",tall:[330,520],width:.17,tiers:13},
    {name:"blue pine",shape:"cone",tall:[270,440],width:.14,tiers:9},
    {name:"larch",shape:"cone",tall:[230,360],width:.13,tiers:11},
    {name:"oak",shape:"round",tall:[170,265],width:.4},
    {name:"rhododendron",shape:"round",tall:[95,185],width:.46},
    {name:"birch",shape:"tall",tall:[170,285],width:.24},
    {name:"maple",shape:"round",tall:[140,235],width:.42},
    {name:"wild cherry",shape:"round",tall:[130,220],width:.45}
  ];
  function cards(species,count,size,seed){
    const rnd=world.generator(seed), span=(a,b)=>a+(b-a)*rnd(), out=[];
    const lobes=Array.from({length:7},(_,i)=>{
      const a=i*2.4+span(0,.8), r=i?span(.35,.62)*species.width:0;
      return species.shape==="tall"?[r*cos(a)*.7,span(.34,.86),r*sin(a)*.7,span(.1,.16)]
        :[r*cos(a),i?span(.5,.74):.76,r*sin(a),span(.17,.26)*(species.width/.42)];
    });
    for(let i=0;i<count;i++){
      let x,y,z,n,shade,part=0,s=size*span(.8,1.25);
      if(i<count*.05+3){
        // Trunk
        const t=i/(count*.05+3);
        x=span(-.006,.006);z=span(-.006,.006);y=t*(species.shape==="cone"?.4:.55);
        n=[0,0,1];shade=.55;part=1;s=.021*(1.2-t);
      }else if(species.shape==="cone"){
        const t=rnd()**.78, h=.1+.9*t, tier=(t*species.tiers+rnd()*.15)%1;
        const reach=species.width*(1-t)**.82*(.56+.5*(1-tier))+.006, a=span(0,6.283), r=sqrt(span(.22,1));
        x=reach*r*cos(a);z=reach*r*sin(a);y=h-reach*r*.42;
        n=[cos(a)*.86,.5,sin(a)*.86];
        shade=(.24+.76*r*r)*(.55+.45*t)*(.72+.34*(1-tier));
        s*=.62+.6*(1-t);
      }else{
        const l=lobes[floor(rnd()*lobes.length)], u=span(-1,1),a=span(0,6.283),q=sqrt(1-u*u),r=l[3]*span(.72,1.04);
        x=l[0]+q*cos(a)*r;y=l[1]+u*r*.84;z=l[2]+q*sin(a)*r;
        n=[q*cos(a)*.8+x*.7,u*.8+(y-.55)*.8,q*sin(a)*.8+z*.7];
        shade=clamp(.36+.5*(u*.5+.5)+.55*(y-.5),.14,1.1);
      }
      const l=hypot(...n)||1;
      out.push([x,y,z,s,n[0]/l,-n[1]/l,n[2]/l,shade,rnd(),part]);
    }
    const v=new Float32Array(count*4*12),f=new Uint32Array(count*6);
    out.forEach((c,i)=>{
      for(let k=0;k<4;k++){
        v.set(c,(i*4+k)*12);
        v[(i*4+k)*12+10]=k&1?1:-1;v[(i*4+k)*12+11]=k&2?1:-1;
      }
      f.set([0,1,2,1,3,2].map(k=>i*4+k),i*6);
    });
    return {vertices:v,faces:f};
  }
  const TREES=5200, MOST=5;
  // Trees are planted in random order, so any smaller count thins the forest evenly.
  function plant(){
    const rnd=world.generator(77123), near=SPECIES.map(()=>[]), far=SPECIES.map(()=>[]);
    const total=TREES*MOST;
    let made=0;
    for(let tries=0;made<total&&tries<total*6;tries++){
      const a=rnd()*2*PI, out=24+3300*rnd()**1.75, ca=cos(a),sa=sin(a), r=1/hypot(ca/LONG,sa/WIDE)+out;
      const x=AXIS[0]*(FOCUS+ca*r)-AXIS[1]*sa*r,z=AXIS[1]*(FOCUS+ca*r)+AXIS[0]*sa*r, d=shoreDistance(x,z);
      if(d<16)continue;
      const h=ground(x,z), steep=hypot(ground(x+30,z)-h,ground(x,z+30)-h)/30;
      if(steep>1.15||h>1500)continue;
      // Groves: one noise chooses conifer or broadleaf, another the kind.
      const grove=noise(x/520+3,z/520)+(rnd()-.5)*.8+ease(500,1900,d)*.7-.28, kind=noise(x/330,z/330+8)*.5+.5+(rnd()-.5)*.5;
      let s;
      if(grove>0)s=kind<.5?0:kind<.78?1:2;
      else s=kind<.27?3:kind<.47?4:kind<.66?5:kind<.82?6:7;
      const [lo,hi]=SPECIES[s].tall, tall=(lo+(hi-lo)*rnd())*(d<70?.72:1);
      const tree=[x,WATER-h+4,z,tall,rnd(),rnd()*6.283,rnd(),made];
      // Close to the shore every tree gets its full set of leaves.
      (d<620?near:far)[s].push(tree);
      made++;
    }
    return {near,far,total};
  }
  // Grass and alpine flowers on the island.
  function meadow(count){
    const rnd=world.generator(991), v=new Float32Array(count*8);
    for(let i=0;i<count;){
      const x=(rnd()*2-1)*RX,z=(rnd()*2-1)*RZ, d=islandDistance(x,z);
      if(d<9||hypot(x,z)<82)continue;
      const patch=noise(x/70+4,z/70), flower=rnd()<.05+.3*ease(.05,.55,patch);
      const kind=flower?1+floor(clamp(noise(x/110,z/110+9)*.5+.5+(rnd()-.5)*.3,0,.999)*4):0;
      v.set([x,island(x,z),z,flower?3.2+rnd()*2.4:6+rnd()*8*(.6+.5*patch),rnd(),kind,rnd(),d],i*8);
      i++;
    }
    return v;
  }
  return {world,WATER,LONG,WIDE,FOCUS,AXIS,RX,RZ,SUNSET,SPECIES,TREES,MOST,REACH,MAP,
    noise,ground,shoreDistance,islandDistance,island,mountains,heightMap,cards,plant,meadow,meter:"",
    // Hours the day has moved on by itself.
    passed:0};
})();
