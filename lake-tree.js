"use strict";
// Silver Lake: a broad, short-trunked tree beside a lake.
// Branches are damped springs carried by their parents. Leaves hang on the branch
// nodes, wear loose in gusts, fall, gather on the ground and blow away again.
// The lake is a JONSWAP wave spectrum turned into a surface by an FFT each frame.
// World units match the other scenes: y points down and the crown is about 900 wide.

// "site" can replace the bank with another piece of land. Forest uses it for an island.
const lakeTree=(site={})=>{
  const WATER=392, PIVOT=site.pivot||[10,132,0], UNIT=260;
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const ease=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x);};
  const {sin,cos,PI,sqrt,exp,abs,floor,hypot}=Math;
  function generator(seed){
    let a=seed>>>0;
    return ()=>{
      a=a+0x6D2B79F5|0;
      let t=Math.imul(a^a>>>15,1|a);
      t=t+Math.imul(t^t>>>7,61|t)^t;
      return ((t^t>>>14)>>>0)/4294967296;
    };
  }
  const norm=v=>{const l=hypot(v[0],v[1],v[2])||1;return [v[0]/l,v[1]/l,v[2]/l];};
  const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

  // ---------------------------------------------------------------- wind
  // Swells carry the crown, gusts cross it, flurries and eddies stir single sprays.
  // The same function runs in the leaf shader as windGLSL.
  const air=new Float64Array(3), breeze={c:1,s:0};
  function wind(x,y,z,t){
    // Work in the wind's own direction, then turn the result back.
    const {c,s}=breeze, along=x*c+z*s;
    z=-x*s+z*c;x=along;
    x/=UNIT;y/=-UNIT;z/=UNIT;
    const swell=sin(.61*t-.7*x+.4*z), gust=sin(1.33*t-1.6*x-.5*y+1), flurry=sin(2.87*t-2.9*x+2.2*z+4);
    const power=.5+.5*sin(.52*t-.6*x-1.9);
    const blow=.03+.12*swell+power*(.12+.15*gust+.06*flurry);
    air[0]=blow+.02*(sin(3.1*y+1.3*t)+cos(2.7*z-t));
    air[1]=-.12*blow+.02*(sin(2.9*z+.9*t)+cos(3.3*x-1.1*t));
    air[2]=.025+.1*sin(.43*t+.9*x)+.03*swell+.02*(sin(3.2*x+t)+cos(2.6*y-.8*t));
    const ax=air[0], az=air[2];
    air[0]=ax*c-az*s;air[2]=ax*s+az*c;
    return air;
  }
  const windGLSL=`
    vec3 windAt(vec3 p,float t){
      p*=vec3(1.,-1.,1.)/${UNIT}.;
      float swell=sin(.61*t-.7*p.x+.4*p.z),gust=sin(1.33*t-1.6*p.x-.5*p.y+1.),flurry=sin(2.87*t-2.9*p.x+2.2*p.z+4.);
      float power=.5+.5*sin(.52*t-.6*p.x-1.9);
      float blow=.03+.12*swell+power*(.12+.15*gust+.06*flurry);
      return vec3(blow+.02*(sin(3.1*p.y+1.3*t)+cos(2.7*p.z-t)),
        -.12*blow+.02*(sin(2.9*p.z+.9*t)+cos(3.3*p.x-1.1*t)),
        .025+.1*sin(.43*t+.9*p.x)+.03*swell+.02*(sin(3.2*p.x+t)+cos(2.6*p.y-.8*t)));
    }`;

  // ---------------------------------------------------------------- land
  // The bank ends in front of the tree and curves away to the right.
  function shoreline(x){
    return 292+24*sin(x*.011+1)+12*sin(x*.027)-1500*ease(430,1250,x)+60*ease(300,1200,-x);
  }
  const inland=site.inland||function(x,z){
    const s=(shoreline(x+4)-shoreline(x-4))/8;
    const front=(shoreline(x)-z)/sqrt(1+s*s);
    // The bank is a tongue of land: more lake lies behind it.
    const back=z+455+30*sin(x*.008+2)+14*sin(x*.021)+240*ease(500,1500,-x);
    return Math.min(front,back);
  };
  const land=site.land||function(x,z){
    const d=inland(x,z);
    const rise=d>0?24*(1-exp(-d/95)):Math.max(-70,d*.3);
    const dry=ease(0,120,d);
    return WATER-rise-dry*(9*exp(-(x*x+z*z)/70000)
      +2.6*sin(x*.017+z*.009)+2.1*sin(z*.023-x*.007+2));
  };

  // ---------------------------------------------------------------- tree
  // Each level: how many children, where they leave the parent, length, stiffness.
  // hertz, damping and give follow the rule that finer wood moves faster and further.
  const LEVELS=[
    {nodes:34,hertz:.42,damping:.24,give:.05},
    {nodes:18,hertz:.55,damping:.2,give:.17},
    {nodes:11,hertz:.82,damping:.17,give:.34},
    {nodes:7,hertz:1.25,damping:.15,give:.6},
    {nodes:5,hertz:1.9,damping:.13,give:.95}
  ];
  const BASE_LEAVES=170000;
  function grow(seed,factor,banyan=false){
    const rnd=generator(seed*7919+17), span=(a,b)=>a+(b-a)*rnd();
    const rest=[], radii=[], branches=[], owner=[];
    const base=land(0,0);
    function add(level,parent,path,r0,r1){
      const {nodes,hertz,damping,give}=LEVELS[level], start=rest.length/3;
      const tip=path[nodes-1], origin=path[0];
      const b={level,parent,start,nodes,tip,
        heading:norm([tip[0]-origin[0],tip[1]-origin[1],tip[2]-origin[2]]),
        rate:2*PI*hertz*span(.75,1.3),damping,give:give*(banyan&&level<3?.55:1),angle:[0,0,0],speed:[0,0,0]};
      path.forEach((p,i)=>{rest.push(...p);radii.push(r0+(r1-r0)*(i/(nodes-1))**.85);owner.push(b);});
      branches.push(b);
      return b;
    }
    // Aim new growth at points spread through a broad dome. Each branch leaves the closest
    // suitable parent, follows it briefly and then curves toward its own point.
    const crown=banyan?[0,base-262,0]:[12,base-352,0], reach=banyan?[640,232,560]:[500,318,430];
    const dirAt=i=>{
      const b=owner[i], j=Math.max(b.start+1,i);
      return norm([0,1,2].map(k=>rest[j*3+k]-rest[j*3-3+k]));
    };
    function toward(level,parents,target,lean,thick,thin,from,until=1){
      let best=-1,score=Infinity;
      for(const b of parents)for(let i=b.start+Math.ceil(from*(b.nodes-1));i<=b.start+until*(b.nodes-1);i++){
        const v=[0,1,2].map(k=>target[k]-rest[i*3+k]), l=hypot(...v), d=dirAt(i);
        const along=(v[0]*d[0]+v[1]*d[1]+v[2]*d[2])/(l||1);
        const cost=l*(1.45-.45*along)+(uses[i]||0)*40;
        if(cost<score){score=cost;best=i;}
      }
      uses[best]=(uses[best]||0)+1;
      const p=[0,1,2].map(k=>rest[best*3+k]), d=dirAt(best);
      const l=hypot(...[0,1,2].map(k=>target[k]-p[k]));
      const knee=[0,1,2].map(k=>p[k]+d[k]*l*lean+(k===1?-l*.07:0));
      const bow=[span(-1,1),span(-.6,.6),span(-1,1)].map(v=>v*l*.07), nodes=LEVELS[level].nodes;
      const path=Array.from({length:nodes},(_,i)=>{
        const u=i/(nodes-1), q=1-u;
        return [0,1,2].map(k=>q*q*p[k]+2*q*u*knee[k]+u*u*target[k]+bow[k]*sin(u*PI)*sin(u*4+k));
      });
      return add(level,best,path,Math.min(radii[best]*.84,thick),thin);
    }
    const uses={};
    // Points at even spacing over the dome. "low" sets how far the skirt hangs.
    function dome(n,i,low,r,twist){
      const up=1-(1-low)*(i+.5)/n, q=sqrt(1-up*up), a=i*2.39996+twist;
      return [crown[0]+reach[0]*r*q*cos(a),crown[1]-reach[1]*r*up,crown[2]+reach[2]*r*q*sin(a)];
    }
    const trunk=add(0,-1,Array.from({length:LEVELS[0].nodes},(_,i)=>{
      const u=i/(LEVELS[0].nodes-1);
      return [-6+13*u+9*sin(u*3.4),base+16-(banyan?138:172)*u,4*sin(u*4)];
    }),banyan?104:74,banyan?92:56);
    // Round the top off inside the fork, where the limbs take over.
    for(let i=0;i<trunk.nodes;i++){
      const u=clamp((i/(trunk.nodes-1)-.86)/.14,0,1);
      radii[trunk.start+i]*=sqrt(1-.8*u*u);
    }
    // Roots spread over the bank and never move.
    const roots=[];
    for(let i=0;i<9;i++){
      const a=i*2*PI/9+span(-.22,.22), n=LEVELS[2].nodes, start=rest.length/3;
      const length=span(105,190);
      for(let j=0;j<n;j++){
        const u=j/(n-1), d=30+u*length, twist=a+.35*sin(u*3+i);
        const x=-6+d*cos(twist), z=d*sin(twist)*.92;
        rest.push(x,land(x,z)-46*(1-u)**3+7*u,z);
        radii.push(25*(1-u)**.8+2.5);owner.push(null);
      }
      roots.push({level:0,start,nodes:n,root:true});
    }
    const limbs=[],boughs=[],sprigs=[],twigs=[], twist=span(0,6.28), LIMBS=banyan?14:10, BOUGHS=banyan?104:82;
    for(let i=0;i<LIMBS;i++)limbs.push(toward(1,[trunk],dome(LIMBS,i,-.12,span(.52,.62),twist),.4,banyan?56:45,9.5,.5,.86));
    for(let i=0;i<BOUGHS;i++){
      const r=i%5===4?span(.42,.55):span(.74,.88);
      boughs.push(toward(2,limbs,dome(BOUGHS,i,-.42,r,twist+1),.26,13,3.6,.3));
    }
    // Every bough ends in its own cloud of sprigs, which gives the crown its lumps.
    const around=(c,near,far)=>{
      const out=norm([(c[0]-crown[0])/reach[0],(c[1]-crown[1])/reach[1],(c[2]-crown[2])/reach[2]]);
      const y=span(-1,1),a=span(0,6.28),q=sqrt(1-y*y), v=norm([q*cos(a)+out[0]*.55,y+out[1]*.55,q*sin(a)+out[2]*.55]), d=span(near,far);
      return [c[0]+v[0]*d*1.12,c[1]+v[1]*d*.8,c[2]+v[2]*d*1.08];
    };
    for(const b of boughs)for(let k=0;k<6;k++)sprigs.push(toward(3,[b],around(b.tip,38,88),.24,4.6,1.7,.35));
    for(const b of sprigs)for(let k=0;k<5;k++)twigs.push(toward(4,[b],around(b.tip,18,44),.2,1.8,.8,.25));

    if(banyan){
      // Aerial roots drop from the limbs. Some hang free and some have reached the ground,
      // where they thicken into new trunks and stay put.
      const hosts=[...limbs,...boughs], n=LEVELS[2].nodes;
      for(let tries=0,made=0;tries<900&&made<58;tries++){
        const b=hosts[floor(rnd()*(made<30?limbs.length:hosts.length))], i=b.start+floor(span(.35,1)*(b.nodes-1));
        const p=[0,1,2].map(k=>rest[i*3+k]), r=hypot(p[0],p[2]);
        if(r<135||r>520||inland(p[0],p[2])<26||p[1]>base-70)continue;
        const start=rest.length/3, thick=made<20?span(9,19):span(2.2,7), drift=[span(-22,22),span(-22,22)], phase=span(0,6);
        const foot=[p[0]+drift[0],p[2]+drift[1]], bottom=land(foot[0],foot[1])+9;
        for(let j=0;j<n;j++){
          const u=j/(n-1);
          rest.push(p[0]+drift[0]*u+4*sin(u*7+phase),p[1]+(bottom-p[1])*u,p[2]+drift[1]*u+4*cos(u*6+phase));
          radii.push(thick*(.62+.38*u+.5*Math.max(0,u-.86)/.14));
          owner.push(null);
        }
        roots.push({level:0,start,nodes:n,root:true});
        made++;
      }
      for(let k=0;k<230;k++){
        const b=hosts[floor(rnd()*hosts.length)], i=b.start+floor(span(.25,1)*(b.nodes-1));
        const p=[0,1,2].map(j=>rest[i*3+j]), length=Math.min(span(45,190),base-p[1]-34);
        if(length<25)continue;
        add(4,i,Array.from({length:LEVELS[4].nodes},(_,j)=>{
          const u=j/(LEVELS[4].nodes-1);
          return [p[0]+5*sin(u*5+k),p[1]+length*u,p[2]+5*cos(u*4+k)];
        }),span(1.1,2.3),.5);
      }
    }

    // Leaves grow as five-part rosettes facing away from their twig, in a shuffled order
    // so that any smaller count still covers the whole crown.
    const count=Math.round(BASE_LEAVES*factor/5)*5, stride=13;
    const leaves=new Float32Array(count*stride), place=new Float32Array(count*3);
    const L=norm([-.5,-.78,.42]), GX=60,GY=44,GZ=54, S=banyan?23:17;
    const dense=new Float32Array(GX*GY*GZ);
    const voxel=(x,y,z)=>{
      const i=floor((x-crown[0])/S+GX/2),j=floor((y-crown[1])/S+GY/2),k=floor((z-crown[2])/S+GZ/2);
      return i<0||j<0||k<0||i>=GX||j>=GY||k>=GZ?-1:i+GX*(j+GY*k);
    };
    const pick=generator(seed*31+5), pickSpan=(a,b)=>a+(b-a)*pick();
    for(let i=0;i<count;i+=5){
      const twig=twigs[floor(pick()*twigs.length)];
      const node=twig.start+1+floor(pick()**.7*(twig.nodes-1)), n=node*3;
      const y=pickSpan(-1,1), a=pickSpan(0,6.283), q=sqrt(1-y*y);
      const out=norm([q*cos(a)+twig.heading[0]*.5,y-.18,q*sin(a)+twig.heading[2]*.5]);
      const d=pickSpan(4,21), hub=[out[0]*d,out[1]*d*.86,out[2]*d];
      const side=norm(cross3(out,[.31,.2,.93])), other=cross3(out,side), size=pickSpan(3.5,6.1);
      for(let k=0;k<5;k++){
        const b=k*1.2566+a*3+pickSpan(-.2,.2), at=(i+k)*stride;
        const along=norm([0,1,2].map(m=>side[m]*cos(b)+other[m]*sin(b)+out[m]*pickSpan(.1,.6)));
        const flat=norm(cross3(along,out));
        for(let m=0;m<3;m++){
          leaves[at+1+m]=hub[m]+along[m]*size*.3;
          leaves[at+4+m]=along[m];
          leaves[at+7+m]=flat[m];
          place[(i+k)*3+m]=rest[n+m]+hub[m]+along[m]*size;
        }
        leaves[at]=node;
        leaves[at+10]=size*pickSpan(.82,1.18);
        leaves[at+12]=pick();
      }
      const v=voxel(place[i*3],place[i*3+1],place[i*3+2]);
      if(v>=0&&i<BASE_LEAVES)dense[v]+=5/Math.min(1,factor);
    }
    // March toward the light through the leaf density to shade the inside of the crown.
    for(let i=0;i<count;i+=5){
      let depth=0, x=place[i*3],y=place[i*3+1],z=place[i*3+2];
      for(let s=1;s<=13;s++){
        const v=voxel(x+L[0]*S*s,y+L[1]*S*s,z+L[2]*S*s);
        if(v>=0)depth+=dense[v]*(s===1?.5:1);
      }
      const tone=pick();
      const light=.075+.98*exp(-depth*.02);
      for(let k=0;k<5;k++)leaves[(i+k)*stride+11]=light*(.34+.9*tone*tone+.28*pick());
    }

    // Bark tubes. Every ring belongs to one node, so it turns with the branch.
    const bark=[], faces=[];
    for(const b of [...roots,...branches]){
      const n=b.nodes, big=b.level<2||b.root;
      const sides=b.root?12:[34,16,9,6,4][b.level];
      let axis=[.31,.2,.93], travel=0;
      const mid=radii[b.start+(n>>1)], columns=Math.max(2,Math.round(2*PI*mid/5.4));
      const first=bark.length/10;
      for(let i=0;i<n;i++){
        const c=b.start+i, p=rest.slice(c*3,c*3+3);
        const from=Math.max(b.start,c-1)*3, to=Math.min(b.start+n-1,c+1)*3;
        const d=norm([0,1,2].map(k=>rest[to+k]-rest[from+k]));
        const e=norm(cross3(d,axis)), f=cross3(e,d);
        axis=f;
        if(i)travel+=hypot(...[0,1,2].map(k=>p[k]-rest[c*3-3+k]));
        // The trunk swells into its roots.
        const flare=b.level===0&&!b.root?1+.72*exp(-travel/26):b.level===1?1+.5*exp(-travel/30):1;
        for(let s=0;s<=sides;s++){
          const a=2*PI*s/sides;
          const ridge=banyan&&big&&!(b.root)?1+(b.level?.05:.15)*sin(a*(b.level?4:7)+travel*.01+1.1*sin(travel*.021))+.05*sin(a*13-travel*.03):big?1+.055*sin(a*(b.level?5:9)+travel*.012+(b.level?0:.8*sin(travel*.03))):1;
          const r=radii[c]*flare*ridge;
          const nx=e.map((v,k)=>v*cos(a)+f[k]*sin(a));
          const shade=b.root?.8:clamp(1.05-.16*b.level-(b.level===0?0:.1),.3,1);
          bark.push(c,nx[0]*r,nx[1]*r,nx[2]*r,nx[0],nx[1],nx[2],columns*s/sides,travel/7.2,shade);
          if(i<n-1&&s<sides){
            const q=first+i*(sides+1)+s;
            faces.push(q,q+1,q+sides+1,q+1,q+sides+2,q+sides+1);
          }
        }
      }
    }
    return {rest:new Float32Array(rest),branches,leaves,count,stride,
      bark:new Float32Array(bark),faces:new Uint32Array(faces)};
  }

  // ---------------------------------------------------------------- leaf life
  const FREE=0,FALL=1,REST=2,ROLL=3,FLOAT=4,FADE=5;
  const CAP=64000, FW=142, FH=92, CELL=11, FX=-FW*CELL/2, FZ=-FH*CELL/2-40;
  // Height added to one cell by one leaf, before the kernel spreads it over nine cells.
  const REPOSE=.42, BULK=5, KERNEL=[.0625,.125,.0625,.125,.25,.125,.0625,.125,.0625];
  function litter(){
    const f=()=>new Float32Array(CAP);
    const x=f(),y=f(),z=f(),vx=f(),vy=f(),vz=f(),spin=f(),whirl=f(),age=f(),span=f(),seed=f(),size=f(),flat=f(),fade=f(),level=f();
    const state=new Uint8Array(CAP), free=new Int32Array(CAP);
    const height=new Float32Array(FW*FH), hidden=new Uint16Array(FW*FH);
    const out=new Float32Array(CAP*8);
    const rnd=generator(4711);
    let spare=0, high=0, cursor=0, resting=0, owed=0;
    const rates={fall:0,clear:0};
    let dropped=0,cleared=0,clock=0;
    function clear(){
      state.fill(FREE);height.fill(0);hidden.fill(0);
      for(let i=0;i<CAP;i++)free[i]=CAP-1-i;
      spare=CAP;high=0;resting=0;owed=0;
      rates.fall=rates.clear=0;
    }
    clear();
    const cellAt=(px,pz)=>{
      const i=floor((px-FX)/CELL),j=floor((pz-FZ)/CELL);
      return i<1||j<1||i>=FW-1||j>=FH-1?-1:i+FW*j;
    };
    function pile(px,pz,amount){
      const c=cellAt(px,pz);
      if(c<0)return;
      for(let j=0;j<3;j++)for(let i=0;i<3;i++){
        const k=c+(i-1)+FW*(j-1);
        height[k]=Math.max(0,height[k]+amount*KERNEL[j*3+i]);
      }
    }
    const heightAt=(px,pz)=>{const c=cellAt(px,pz);return c<0?0:height[c];};
    function release(i){state[i]=FREE;free[spare++]=i;}
    function take(){
      if(!spare){
        // The pool is full. Reuse a buried leaf and leave its bulk in the mound,
        // or let one of the oldest visible leaves shrink away.
        for(let n=0;n<4000&&!spare;n++){
          cursor=(cursor+1)%CAP;
          if(state[cursor]!==REST)continue;
          const c=cellAt(x[cursor],z[cursor]);
          if(c>=0&&height[c]-level[cursor]>9&&hidden[c]<65000){
            hidden[c]++;resting--;release(cursor);
          }
        }
        if(!spare)return -1;
      }
      const i=free[--spare];
      if(i>=high)high=i+1;
      return i;
    }
    function settle(i){
      state[i]=REST;age[i]=0;resting++;
      // Tumble down any slope steeper than loose leaves can hold.
      for(let n=0;n<14;n++){
        const c=cellAt(x[i],z[i]);
        if(c<0)break;
        let to=c,low=height[c]-REPOSE*CELL;
        for(const k of [1,-1,FW,-FW])if(height[c+k]<low){low=height[c+k];to=c+k;}
        if(to===c)break;
        const nx=x[i]+(to-c===1?CELL:to-c===-1?-CELL:0), nz=z[i]+(to-c===FW?CELL:to-c===-FW?-CELL:0);
        if(inland(nx,nz)<4||hypot(nx+4,nz)<80)break;
        x[i]=nx;z[i]=nz;
      }
      pile(x[i],z[i],BULK);
      level[i]=heightAt(x[i],z[i]);
      y[i]=land(x[i],z[i]);
    }
    function lift(i){
      const c=cellAt(x[i],z[i]);
      if(c>=0&&hidden[c]>0){
        // Another leaf lies directly below: keep this place covered and send a new one.
        const j=take();
        if(j>=0){
          hidden[c]--;
          x[j]=x[i];y[j]=y[i];z[j]=z[i];seed[j]=rnd();size[j]=size[i];level[j]=level[i];
          flat[j]=1;fade[j]=1;spin[j]=spin[i];
          i=j;resting++;
        }
      }
      resting--;
      pile(x[i],z[i],-BULK);
      state[i]=ROLL;age[i]=0;span[i]=1.2+rnd()*4;
      whirl[i]=5+rnd()*5;vx[i]=vz[i]=0;
    }
    function drop(px,py,pz,s,k){
      const i=take();
      if(i<0)return;
      x[i]=px;y[i]=py;z[i]=pz;vx[i]=vy[i]=vz[i]=0;
      spin[i]=rnd()*6.283;whirl[i]=(rnd()<.5?-1:1)*(1.5+rnd()*2.6);
      age[i]=0;span[i]=.8+rnd()*1.3;seed[i]=k;size[i]=s;flat[i]=0;fade[i]=1;state[i]=FALL;
      dropped++;
    }
    // Leave a thin first scatter so the ground is never empty.
    function scatter(n){
      for(let k=0;k<n;k++){
        const i=take(), a=rnd()*6.283, r=sqrt(rnd());
        x[i]=30+r*cos(a)*520;z[i]=-20+r*sin(a)*270;
        if(inland(x[i],z[i])<8||hypot(x[i],z[i])<80){release(i);continue;}
        spin[i]=rnd()*6.283;seed[i]=rnd();size[i]=3.6+rnd()*2.6;flat[i]=1;fade[i]=1;
        whirl[i]=2;settle(i);
      }
    }
    function step(dt,t,o){
      clock+=dt;
      const lifted=1-exp(-dt*3.2);
      for(let i=0;i<high;i++){
        const s=state[i];
        if(s===FREE||s===REST)continue;
        age[i]+=dt;
        if(s===FALL){
          // A leaf lying flat on the air sinks more slowly.
          spin[i]+=whirl[i]*ease(0,1.2,age[i])*dt;
          const c=cos(spin[i]), sink=(74+34*seed[i])*(1-.45*c*c)*ease(-.2,span[i],age[i]);
          const a=wind(x[i],y[i],z[i],t), sail=(125+125*(seed[i]*7%1))*o.wind, phase=seed[i]*40;
          vx[i]+=(a[0]*sail+30*sin(1.9*age[i]+phase)*ease(0,1,age[i])-vx[i])*lifted;
          vy[i]+=(sink+a[1]*sail-vy[i])*lifted;
          vz[i]+=(a[2]*sail+26*cos(1.5*age[i]+phase)*ease(0,1,age[i])-vz[i])*lifted;
          x[i]+=vx[i]*dt;y[i]+=vy[i]*dt;z[i]+=vz[i]*dt;
          // Slide around the trunk.
          const away=hypot(x[i]+4,z[i])||1, bark=y[i]>190?52+34*exp(-Math.max(0,360-y[i])/26)+12:0;
          if(away<bark){const push=Math.min(bark-away,120*dt)/away;x[i]+=(x[i]+4)*push;z[i]+=z[i]*push;}
          const wet=inland(x[i],z[i])<0, floorY=wet?WATER:land(x[i],z[i])-o.mound*heightAt(x[i],z[i]);
          flat[i]=ease(26,2,floorY-y[i]);
          if(y[i]>=floorY-1){
            flat[i]=1;
            if(wet){state[i]=FLOAT;age[i]=0;span[i]=10+rnd()*13;cleared++;}
            else settle(i);
          }
        }else if(s===ROLL){
          // Close to the ground a leaf skips along in short hops and turns over.
          const a=wind(x[i],y[i],z[i],t), push=430*o.wind*(.75+.5*seed[i]);
          const soft=1-exp(-dt*4.5), end=ease(span[i],span[i]-.6,age[i]);
          vx[i]+=((a[0]*1.1+.035*breeze.c-.02*breeze.s)*push*end-vx[i])*soft;
          vz[i]+=((a[2]*1.1+.02*breeze.c+.035*breeze.s)*push*end-vz[i])*soft;
          x[i]+=vx[i]*dt;z[i]+=vz[i]*dt;
          const away=hypot(x[i]+4,z[i])||1;
          if(away<84){x[i]+=(x[i]+4)*(84-away)/away*.3;z[i]+=z[i]*(84-away)/away*.3;}
          const speed=hypot(vx[i],vz[i]), hop=abs(sin(age[i]*whirl[i]*.5))*Math.min(13,speed*.13)*end;
          spin[i]+=Math.sign(whirl[i])*speed*.09*dt;
          flat[i]=1-.9*ease(0,7,hop);
          y[i]=land(x[i],z[i])-o.mound*heightAt(x[i],z[i])-hop;
          const d=inland(x[i],z[i]);
          if(d<-3){state[i]=FLOAT;age[i]=0;span[i]=10+rnd()*13;flat[i]=1;y[i]=WATER;cleared++;}
          else if(cellAt(x[i],z[i])<0){state[i]=FADE;age[i]=0;cleared++;}
          else if(age[i]>span[i])settle(i);
        }else if(s===FLOAT){
          const a=wind(x[i],WATER,z[i],t), soft=1-exp(-dt*.8);
          vx[i]+=((a[0]*.6+.05*breeze.c-.06*breeze.s)*95*o.wind-vx[i])*soft;
          vz[i]+=((a[2]*.6+.06*breeze.c+.05*breeze.s)*95*o.wind-vz[i])*soft;
          x[i]+=vx[i]*dt;z[i]+=vz[i]*dt;y[i]=WATER;
          if(inland(x[i],z[i])>-4){
            if(site.inland){const l=hypot(x[i],z[i])||1;x[i]+=x[i]/l*12*dt;z[i]+=z[i]/l*12*dt;}
            else{z[i]+=9*dt;x[i]+=5*dt;}
          }
          fade[i]=ease(span[i],span[i]-5,age[i]);
          if(age[i]>span[i])release(i);
        }else{
          fade[i]=1-age[i]/.8;
          if(age[i]>.8)release(i);
        }
      }
      // Look at a share of the resting leaves each step. Only the top layer feels the wind,
      // so clearance has a ceiling and a heavier fall builds mounds.
      const share=24, later=dt*share, from=floor(clock*120)%share;
      for(let i=from;i<high;i+=share){
        if(state[i]!==REST)continue;
        const c=cellAt(x[i],z[i]);
        if(c<0)continue;
        const cover=height[c]-level[i];
        if(cover>5.5)continue;
        const a=wind(x[i],y[i],z[i],t), force=(a[0]*a[0]+a[2]*a[2])*o.wind*o.wind*o.sweep*32;
        if(rnd()<1-exp(-force*later*.042)){lift(i);continue;}
        // Past the angle of repose a leaf slides one cell downhill and takes its bulk along.
        const gx=(height[c+1]-height[c-1])/(2*CELL), gz=(height[c+FW]-height[c-FW])/(2*CELL), g=hypot(gx,gz);
        if(g>REPOSE+.1&&rnd()<.6){
          pile(x[i],z[i],-BULK);
          x[i]-=gx/g*CELL;z[i]-=gz/g*CELL;
          if(inland(x[i],z[i])<2||cellAt(x[i],z[i])<0){resting--;state[i]=FADE;age[i]=0;cleared++;}
          else{pile(x[i],z[i],BULK);level[i]=heightAt(x[i],z[i]);y[i]=land(x[i],z[i]);}
        }
      }
      const mix=1-exp(-dt/2.5);
      rates.fall+=(dropped/dt-rates.fall)*mix;
      rates.clear+=(cleared/dt-rates.clear)*mix;
      dropped=cleared=0;
    }
    function pack(){
      let n=0;
      for(let i=0;i<high;i++){
        const s=state[i];
        if(s===FREE)continue;
        const k=n*8;
        out[k]=x[i];out[k+1]=y[i];out[k+2]=z[i];out[k+3]=flat[i];
        out[k+4]=spin[i];out[k+5]=seed[i];out[k+6]=size[i]*fade[i];
        // -1 marks a leaf in the air, -2 one on the water.
        out[k+7]=s===REST?level[i]:s===FLOAT?-2:-1;
        n++;
      }
      return n;
    }
    return {clear,scatter,step,pack,drop,out,height,rates,
      get resting(){let n=resting;for(let i=0;i<hidden.length;i++)n+=hidden[i];return n;},
      owe(n){owed+=n;const k=floor(owed);owed-=k;return k;}};
  }

  // ---------------------------------------------------------------- shaders
  const camera=`
    uniform mat3 turn;
    uniform vec2 lens,lensShift;
    uniform float eyeDistance;
    const vec3 pivot=vec3(${PIVOT.map(v=>v.toFixed(1)).join()});
    vec3 toView(vec3 p){return turn*(p-pivot);}
    vec4 project(vec3 q){
      float d=eyeDistance-q.z;
      return vec4(q.xy*lens+lensShift*d,1.004*d-40.,d);
    }`;
  const noiseGLSL=`
    float hash(vec2 p){
      vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }`;
  // One sky for the background and for every reflection that leaves the picture.
  const skyGLSL=`
    uniform float starGain,starSize,clock,sharpness;
    vec3 skyGlow(vec3 dir){
      float up=-dir.y;
      float side=.72+.28*dir.x;
      return vec3(.052,.06,.125)*exp(-abs(up)*5.8)*side*.7+vec3(.05,.045,.075)*exp(-abs(up)*24.)*side+vec3(.002,.003,.007);
    }
    vec3 starField(vec3 dir){
      vec2 a=vec2(atan(dir.x,-dir.z)*41.,asin(clamp(-dir.y,-1.,1.))*41.);
      vec3 sum=vec3(0.);
      for(int k=0;k<2;k++){
        vec2 q=a*(1.+float(k)*.87)+float(k)*17.3,i=floor(q);
        float h=hash(i),pick=hash(i+51.7);
        if(pick>.42*starGain)continue;
        vec2 d=(fract(q)-.2-.6*vec2(hash(i+3.1),hash(i+9.4)));
        float twinkle=.68+.24*sin(clock*(.4+h)+h*40.)+.08*sin(clock*(1.1+2.7*h)+h*90.);
        float r=(.018+.03*h*h)*starSize;
        sum+=mix(vec3(.66,.72,1.),vec3(1.,.93,.86),hash(i+7.))*smoothstep(r,r*.35,length(d))*(.25+.8*h*h)*twinkle;
      }
      return sum*smoothstep(-.005,.09,-dir.y);
    }`;
  const lightGLSL=`
    const vec3 sun=vec3(-.4911,-.7661,.4125);
    uniform float inkGain,fill,rimGain,shineGain,fog,typeScale;
    uniform sampler2D letters;
    float letter(float column,float row,vec2 inside,vec2 dx,vec2 dy){
      vec2 tile=vec2(64.,ROWS.);
      return textureGrad(letters,(vec2(mod(column,64.),row)+inside)/tile,dx*.7/tile,dy*.7/tile).a;
    }
    float inked(float ink){return 2.*(inkGain<0.?-inkGain*(1.-ink):inkGain*ink);}
    float haze(float d){return clamp(.9142-(d-1180.)*.00031*fog,.34/max(1.,sqrt(abs(fog))),1.1);}`;

  return {WATER,PIVOT,UNIT,CAP,FW,FH,CELL,FX,FZ,BASE_LEAVES,wind,windGLSL,land,inland,grow,litter,
    camera,noiseGLSL,skyGLSL,lightGLSL,generator,clamp,ease,air,breeze,meter:""};
};
const silverLake=lakeTree();
