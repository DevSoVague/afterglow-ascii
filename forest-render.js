"use strict";
// Lights and draws the Forest world. Order of a frame:
//   1 sky      Rayleigh and Mie scattering into a sky map, then the soft light it casts
//   2 shadows  tree depth seen from the sun, and mountain shadows over the whole valley
//   3 waves    a wind-driven spectrum turned into a surface by an FFT
//   4 mirror   the world drawn upside down, for the planar reflection
//   5 world    color and reflection buffers
//   6 air      fog marched through both shadow maps, which makes the sun rays
//   7 join     reflections, distance haze, fog, characters, exposure
function forestRenderer(gl){
  const F=forest, T=F.world, W=F.WATER;
  const N=256, PATCH=1150, SHADE=2048, WIDER=.82;
  if(!gl.getExtension("EXT_color_buffer_float"))throw Error("Forest needs float render targets");

  // ---------------------------------------------------------------- small helpers
  function program(vertex,fragment){
    const p=gl.createProgram();
    for(const [type,body] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const s=gl.createShader(type);
      gl.shaderSource(s,"#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n"+body);
      gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){
        const log=gl.getShaderInfoLog(s), line=Number(/0:(\d+)/.exec(log)?.[1]);
        throw Error(log+"\n"+("\n\n\n\n"+body).split("\n").slice(line-2,line+1).join("\n"));
      }
      gl.attachShader(p,s);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    const places={};
    return {use(){gl.useProgram(p);},
      at(name){return name in places?places[name]:places[name]=gl.getUniformLocation(p,name);},
      f(name,...v){const l=this.at(name);if(l)gl["uniform"+v.length+"f"](l,...v);},
      i(name,v){const l=this.at(name);if(l)gl.uniform1i(l,v);}};
  }
  // Units 0–2 belong to the shared renderer.
  function bind(unit,tex){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);}
  function texture(format,w,h,source,type,data,filter,wrap=gl.CLAMP_TO_EDGE,wrapT=wrap){
    const tex=gl.createTexture();
    bind(3,tex);
    gl.texImage2D(gl.TEXTURE_2D,0,format,w,h,0,source,type,data);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter===gl.NEAREST?gl.NEAREST:gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrapT);
    return tex;
  }
  const hdr=(w,h,filter=gl.LINEAR,wrap,wrapT)=>texture(gl.RGBA16F,w,h,gl.RGBA,gl.HALF_FLOAT,null,filter,wrap,wrapT);
  const depthMap=(w,h)=>texture(gl.DEPTH_COMPONENT24,w,h,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null,gl.NEAREST);
  function frame(textures,depth){
    const fbo=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    textures.forEach((t,i)=>gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0));
    if(depth)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
    gl.drawBuffers(textures.length?textures.map((_,i)=>gl.COLOR_ATTACHMENT0+i):[gl.NONE]);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error("Forest buffer is incomplete");
    return fbo;
  }
  const empty=gl.createVertexArray();
  const full=()=>{gl.bindVertexArray(empty);gl.drawArrays(gl.TRIANGLES,0,3);};
  const into=(fbo,w,h)=>{gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,w,h);};
  const cover=`
    out vec2 uv;
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      uv=p;
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`;
  function buffer(data,use=gl.STATIC_DRAW,target=gl.ARRAY_BUFFER){
    const b=gl.createBuffer();
    gl.bindBuffer(target,b);
    gl.bufferData(target,data,use);
    return b;
  }
  function attribute(index,size,stride,offset,divisor=0){
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index,size,gl.FLOAT,false,stride*4,offset*4);
    gl.vertexAttribDivisor(index,divisor);
  }
  function mesh(vertices,faces,sizes){
    const vao=gl.createVertexArray(), stride=sizes.reduce((a,b)=>a+b);
    gl.bindVertexArray(vao);
    buffer(vertices);
    let at=0;
    sizes.forEach((n,i)=>{attribute(i,n,stride,at);at+=n;});
    buffer(faces,gl.STATIC_DRAW,gl.ELEMENT_ARRAY_BUFFER);
    return {vao,count:faces.length};
  }

  // Repeating noise: two smooth fields, a ridged one and a grain.
  const grain=(()=>{
    const S=512, data=new Uint8Array(S*S*4), rnd=T.generator(555);
    const field=(first,octaves,ridge)=>{
      const out=new Float32Array(S*S);
      for(let o=0,amp=.5,p=first;o<octaves;o++,amp*=.52,p*=2){
        const g=Float32Array.from({length:p*p},()=>rnd()*2-1), step=p/S;
        for(let j=0;j<S;j++)for(let i=0;i<S;i++){
          const x=i*step,y=j*step,a=Math.floor(x),b=Math.floor(y),q=(x-a)**2*(3-2*(x-a)),r=(y-b)**2*(3-2*(y-b));
          const A=a%p,B=(a+1)%p,C=(b%p)*p,D=((b+1)%p)*p;
          let v=(g[A+C]*(1-q)+g[B+C]*q)*(1-r)+(g[A+D]*(1-q)+g[B+D]*q)*r;
          if(ridge)v=1-2*Math.abs(v);
          out[i+j*S]+=v*amp;
        }
      }
      let lo=9,hi=-9;
      for(const v of out){if(v<lo)lo=v;if(v>hi)hi=v;}
      return out.map(v=>(v-lo)/(hi-lo));
    };
    const all=[field(6,6),field(7,6),field(8,5,true),field(256,1)];
    for(let i=0;i<S*S;i++)for(let k=0;k<4;k++)data[i*4+k]=all[k][i]*255;
    const t=texture(gl.RGBA8,S,S,gl.RGBA,gl.UNSIGNED_BYTE,data,gl.LINEAR_MIPMAP_LINEAR,gl.REPEAT);
    gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  })();

  // ---------------------------------------------------------------- sky
  const skyPlace=`
    vec2 skyPlace(vec3 d){
      float e=asin(clamp(-d.y,-1.,1.))/1.570796;
      return vec2(atan(d.x,-d.z)/6.2831853+.5,.5+.5*sign(e)*sqrt(abs(e)));
    }
    vec3 skyDirection(vec2 uv){
      float t=2.*uv.y-1.,e=sign(t)*t*t*1.570796,a=(uv.x-.5)*6.2831853;
      return vec3(sin(a)*cos(e),-sin(e),-cos(a)*cos(e));
    }`;
  const SKY=[384,192], skyMap=hdr(...SKY,gl.LINEAR_MIPMAP_LINEAR,gl.REPEAT,gl.CLAMP_TO_EDGE), skyFrame=frame([skyMap]);
  const skyLight=hdr(32,16,gl.LINEAR,gl.REPEAT,gl.CLAMP_TO_EDGE), skyLightFrame=frame([skyLight]);
  // Light is scattered once along each sight line, by air molecules and by haze.
  // A small even term stands in for light that bounces more than once.
  const RAYLEIGH=[5.8e-6,13.5e-6,33.1e-6], OZONE=[.65e-6,1.88e-6,.085e-6], GROUND=6360e3, TOP=6440e3, HIGH=1800;
  const skyProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    uniform vec3 sun;
    uniform vec4 moon;
    uniform float rayleigh,haze;
    ${skyPlace}
    const vec3 blue=vec3(${RAYLEIGH.join()}),ozone=vec3(${OZONE.join()});
    float leave(vec3 o,vec3 d,float r){
      float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c;
      return h<0.?-1.:-b+sqrt(h);
    }
    bool blocked(vec3 o,vec3 d){
      float b=dot(o,d),h=b*b-dot(o,o)+${GROUND}.*${GROUND}.;
      return h>0.&&-b-sqrt(h)>0.;
    }
    void main(){
      vec3 d=skyDirection(uv);
      float below=max(0.,d.y);
      // The lower half stands for lake and forest, which return a dim, greener sky.
      d.y=-abs(d.y);
      vec3 v=vec3(d.x,max(-d.y,.004),d.z),s=vec3(sun.x,-sun.y,sun.z);
      v=normalize(v);
      vec3 o=vec3(0.,${GROUND+HIGH}.,0.);
      float far=leave(o,v,${TOP}.),t=0.;
      float m=dot(v,s),g=.76;
      float pr=.0597*(1.+m*m),pm=.1194*(1.-g*g)*(1.+m*m)/((2.+g*g)*pow(1.+g*g-2.*g*m,1.5));
      vec3 sumR=vec3(0.),sumM=vec3(0.),even=vec3(0.);
      float dR=0.,dM=0.,dO=0.;
      for(int i=0;i<20;i++){
        float a=float(i)/20.,b=float(i+1)/20.;
        float t0=far*a*a,t1=far*b*b,l=t1-t0;
        vec3 p=o+v*(t0+t1)*.5;
        float h=length(p)-${GROUND}.;
        float r=exp(-h/8000.)*l,k=exp(-h/1300.)*l,z=max(0.,1.-abs(h-25000.)/15000.)*l;
        dR+=r;dM+=k;dO+=z;
        float up=leave(p,s,${TOP}.)/7.,lR=0.,lM=0.,lO=0.;
        for(int j=0;j<7;j++){
          float q=length(p+s*up*(float(j)+.5))-${GROUND}.;
          lR+=exp(-q/8000.)*up;lM+=exp(-q/1300.)*up;lO+=max(0.,1.-abs(q-25000.)/15000.)*up;
        }
        vec3 tau=blue*rayleigh*(dR+lR)+4.4e-6*haze*(dM+lM)+ozone*(dO+lO);
        vec3 reach=exp(-tau)*(blocked(p,s)?0.:1.);
        sumR+=reach*r;sumM+=reach*k;
        even+=exp(-tau*.42)*(blue*rayleigh*r+4e-6*haze*k)*smoothstep(-.18,.12,s.y);
      }
      vec3 c=22.*(sumR*blue*rayleigh*pr+sumM*4e-6*haze*pm+even*.021);
      // Moonlight colors the night the same way, far weaker.
      float n=dot(vec3(d.x,-d.y,d.z),vec3(moon.x,-moon.y,moon.z));
      c+=moon.w*(vec3(.010,.017,.042)*(1.+.7*exp(-v.y*5.))+vec3(.02,.026,.04)*pow(max(0.,n),24.));
      if(below>0.)c*=mix(vec3(.5,.55,.5),vec3(.13,.19,.15),smoothstep(0.,.3,below));
      result=vec4(c,1.);
    }`);
  const skyLightProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    uniform sampler2D skyMap;
    ${skyPlace}
    void main(){
      vec3 n=skyDirection(uv),sum=vec3(0.);
      for(int j=0;j<14;j++)for(int i=0;i<26;i++){
        float y=1.-(float(j)+.5)/7.,a=(float(i)+.5)/26.*6.2831853,r=sqrt(1.-y*y);
        vec3 d=vec3(r*cos(a),y,r*sin(a));
        sum+=min(textureLod(skyMap,skyPlace(d),3.5).rgb,vec3(6.))*max(0.,dot(n,d));
      }
      result=vec4(sum*4./(14.*26.),1.);
    }`);
  // The same air in JavaScript gives the color of direct sunlight.
  function sunColor(elevation,rayleigh,haze,height=HIGH){
    const e=elevation*Math.PI/180, sy=Math.sin(e), sx=Math.cos(e), o=GROUND+height;
    const b=o*sy, far=-b+Math.sqrt(b*b-o*o+TOP*TOP);
    const low=b*b-o*o+GROUND*GROUND;
    if(low>0&&-b-Math.sqrt(low)>0)return [0,0,0];
    let r=0,m=0,z=0;
    for(let i=0;i<40;i++){
      const l=far*(((i+1)/40)**2-(i/40)**2), t=far*(((i+1)/40)**2+(i/40)**2)/2;
      const h=Math.hypot(sx*t,o+sy*t)-GROUND;
      r+=Math.exp(-h/8000)*l;m+=Math.exp(-h/1300)*l;z+=Math.max(0,1-Math.abs(h-25000)/15000)*l;
    }
    return RAYLEIGH.map((k,i)=>22*Math.exp(-(k*rayleigh*r+4.4e-6*haze*m+OZONE[i]*z)));
  }

  // ---------------------------------------------------------------- shadows
  const treeShade=depthMap(SHADE,SHADE), treeShadeFrame=frame([],treeShade);
  const heights=texture(gl.R16F,F.MAP,F.MAP,gl.RED,gl.FLOAT,F.heightMap(),gl.LINEAR);
  const hillShade=texture(gl.R16F,F.MAP,F.MAP,gl.RED,gl.HALF_FLOAT,null,gl.LINEAR), hillFrame=frame([hillShade]);
  // For every spot: how high must you climb to see the sun over the mountains?
  const hillProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    uniform sampler2D heights;
    uniform vec3 toSun;
    void main(){
      vec2 l=normalize(toSun.xz);
      float rise=-toSun.y/max(length(toSun.xz),.02),s=190.,top=-20000.;
      for(int i=0;i<58;i++){
        vec2 q=uv+l*s/${2*F.REACH}.;
        if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)break;
        top=max(top,textureLod(heights,q,0.).r-s*rise);
        s*=1.081;
      }
      result=vec4(clamp(top,-20000.,20000.));
    }`);

  // ---------------------------------------------------------------- shared shader parts
  const camera=`
    uniform mat3 turn;
    uniform vec2 lens,lensShift;
    uniform float eyeDistance,flip;
    uniform vec3 eyeAt;
    const vec3 pivot=vec3(${T.PIVOT.map(v=>v.toFixed(1)).join()});
    vec4 project(vec3 p){
      // The mirrored world hangs below the water line.
      if(flip>.5)p.y=${2*W}.-p.y;
      vec3 q=turn*(p-pivot);
      float d=eyeDistance-q.z;
      return vec4(q.xy*lens+lensShift*d,1.0008*d-40.,d);
    }`;
  const lightGLSL=`
    uniform vec3 toSun,sunLight;
    uniform mat4 shadeView;
    uniform vec3 shadeRight,shadeUp;
    uniform vec2 shaftDrift;
    uniform float iblGain,shadowGain,shadowSoft,throughGain,shafts,displace,night;
    uniform float inkGain,fill,rimGain,shineGain,typeScale;
    uniform sampler2D skyMap,skyLight,treeShade,hillShade,grain,letters;
    ${skyPlace}
    vec3 fromSky(vec3 n){return textureLod(skyLight,skyPlace(n),0.).rgb*iblGain;}
    float hillLight(vec3 p){
      float s=textureLod(hillShade,p.xz/${2*F.REACH}.+.5,0.).r;
      return mix(1.,smoothstep(-110.,130.,${W}.-p.y-s),min(1.,shadowGain));
    }
    // Gaps between clouds let the light through in shafts that run along the sun's direction.
    float gaps(vec3 p){
      vec2 q=vec2(dot(p,shadeRight),dot(p,shadeUp));
      float a=textureLod(grain,q/4300.+shaftDrift,0.).r*.62+textureLod(grain,q/1500.-shaftDrift*1.7,0.).g*.38;
      return smoothstep(.44,.56,a);
    }
    float sharpShade(vec3 p,float bias){
      vec3 c=(shadeView*vec4(p,1.)).xyz;
      if(c.x<0.||c.y<0.||c.x>1.||c.y>1.)return 1.;
      float sum=0.;
      vec2 e=vec2(2.2/${SHADE}.,0.);
      for(int i=0;i<5;i++){
        vec2 o=i==0?vec2(0.):i==1?e:i==2?-e:i==3?e.yx:-e.yx;
        sum+=step(c.z-bias,textureLod(treeShade,c.xy+o,0.).r);
      }
      return mix(1.,sum*.2,min(1.,shadowGain));
    }
    // Shadows widen with the distance to whatever casts them.
    float softShade(vec3 p,float turn_){
      vec3 c=(shadeView*vec4(p,1.)).xyz;
      if(c.x<0.||c.y<0.||c.x>1.||c.y>1.)return 1.;
      float near=0.,n=0.;
      for(int i=0;i<10;i++){
        float r=sqrt((float(i)+.5)/10.),a=float(i)*2.4+turn_;
        float z=textureLod(treeShade,c.xy+vec2(cos(a),sin(a))*r*.022*max(.3,shadowSoft),0.).r;
        if(z<c.z-.004){near+=z;n++;}
      }
      if(n<1.)return 1.;
      float width=clamp((c.z-near/n)*.055*shadowSoft,.0007,.045),sum=0.;
      for(int i=0;i<20;i++){
        float r=sqrt((float(i)+.5)/20.),a=float(i)*2.4+turn_*1.7;
        sum+=step(c.z-.003-width*.12,textureLod(treeShade,c.xy+vec2(cos(a),sin(a))*r*width,0.).r);
      }
      return max(0.,1.-(1.-sum/20.)*shadowGain);
    }
    // Direct light, light from the whole sky, and light that soaks through thin leaves.
    vec3 lit(vec3 albedo,vec3 soak,vec3 n,vec3 v,float open,float seen,float passed){
      float d=dot(n,toSun);
      vec3 sun=sunLight*.32;
      // Past the original strength, shadows also hold back light from the sky.
      open*=1.-.8*(1.-seen)*clamp((shadowGain-1.)*.25,0.,1.);
      float behind=pow(max(0.,dot(v,-toSun)),4.)*1.5+max(0.,-d)*.42+.1;
      return albedo*(sun*seen*max(0.,d)+fromSky(n)*open)+soak*(sun*passed*behind+fromSky(-n)*open*.3)*throughGain;
    }
    vec3 lit(vec3 albedo,vec3 soak,vec3 n,vec3 v,float open,float seen){return lit(albedo,soak,n,v,open,seen,seen);}
    // Light also seeps through the crown and fades with the depth of leaves it has crossed.
    float seep(vec3 p){
      vec3 c=(shadeView*vec4(p,1.)).xyz;
      if(c.x<0.||c.y<0.||c.x>1.||c.y>1.)return 1.;
      float sum=0.;
      for(int i=0;i<4;i++){
        vec2 o=vec2(float(i&1)-.5,float(i>>1)-.5)*.009;
        float d=max(0.,c.z-textureLod(treeShade,c.xy+o,0.).r)*3000.;
        sum+=.62*exp(-d/75.)+.38*exp(-d/330.);
      }
      return mix(1.,sum*.25,min(1.,shadowGain));
    }
    float letter(float column,float row,vec2 inside,vec2 dx,vec2 dy){
      vec2 tile=vec2(64.,${lettering.length}.);
      return textureGrad(letters,(vec2(mod(column,64.),row)+inside)/tile,dx*.7/tile,dy*.7/tile).a;
    }
    float inked(float ink){return 2.*(inkGain<0.?-inkGain*(1.-ink):inkGain*ink);}`;
  const surfaceGLSL=`
    // Low hummocks on the island. Roots, leaves and grass all ride on them.
    float hummock(vec2 p){
      float r=length(p),edge=1.-length(p/vec2(${F.RX}.,${F.RZ}.));
      return ((textureLod(grain,p/610.,1.).r-.5)*20.+(textureLod(grain,p/170.+.3,1.).g-.5)*7.)
        *displace*smoothstep(90.,190.,r)*smoothstep(.02,.2,edge);
    }`;
  const airGLSL=`
    uniform float rayleighGain,hazeGain,fogGain,fogTall,distanceGain;
    uniform vec2 airDrift;
    // Air between the eye and a far surface removes blue light and adds sky.
    vec3 distant(vec3 color,vec3 dir,float d){
      vec3 tau=max(0.,d-900.)*(vec3(5.8,13.5,33.1)*1.5e-6*rayleighGain+7e-6*hazeGain)*max(0.,distanceGain);
      vec3 through=exp(-tau);
      vec3 low=normalize(vec3(dir.x,min(dir.y,-.03),dir.z));
      return color*through+textureLod(skyMap,skyPlace(low),1.).rgb*(1.-through);
    }`;
  const output=`
    layout(location=0) out vec4 result;
    layout(location=1) out vec4 mirror;
    uniform float flip;
    void waterline(float y){if(flip>.5&&y>${W}.)discard;}`;
  // Puddles gather in the same hollows for the soil and the grass around them.
  const poolGLSL=`
    uniform float wet;
    float poolAt(vec2 p,float shore){
      float hollow=noise(p*.0105+4.7)*.62+noise(p*.027)*.38;
      return smoothstep(.595,.68,hollow+.05*(wet-1.)+.1*exp(-max(shore,0.)/60.))*min(wet,1.);
    }`;
  const pileGLSL=`
    uniform sampler2D piles;
    uniform float mound;
    float pileAt(vec2 p){
      vec2 q=(p-vec2(${T.FX}.,${T.FZ}.))/vec2(${T.FW*T.CELL}.,${T.FH*T.CELL}.);
      if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return 0.;
      vec2 s=1./vec2(${T.FW}.,${T.FH}.);
      return .4*textureLod(piles,q,0.).r+.15*(textureLod(piles,q+vec2(s.x,0.),0.).r+textureLod(piles,q-vec2(s.x,0.),0.).r
        +textureLod(piles,q+vec2(0.,s.y),0.).r+textureLod(piles,q-vec2(0.,s.y),0.).r);
    }`;
  const windGLSL=T.windGLSL.replace("vec3 windAt(","vec3 windStraight(")+`
    uniform vec2 breeze;
    vec3 windAt(vec3 p,float t){
      vec3 a=windStraight(vec3(p.x*breeze.x+p.z*breeze.y,p.y,-p.x*breeze.y+p.z*breeze.x),t);
      return vec3(a.x*breeze.x-a.z*breeze.y,a.y,a.x*breeze.y+a.z*breeze.x);
    }`;
  const nodeGLSL=`
    uniform sampler2D nodes;
    void nodeAt(float index,out vec3 moved,out vec3 bend){
      int i=int(index+.5),w=textureSize(nodes,0).x;
      ivec2 c=ivec2(i%w,(i/w)*2);
      moved=texelFetch(nodes,c,0).xyz;
      bend=texelFetch(nodes,c+ivec2(0,1),0).xyz;
    }
    vec3 bent(vec3 v,vec3 w){
      float a=length(w);
      if(a<1e-5)return v;
      vec3 k=w/a;
      return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.-cos(a));
    }`;

  // ---------------------------------------------------------------- waves
  // The wind sets the direction, size and strength of the waves. Each wave keeps its own
  // random start, so when the wind turns, old waves die down while new ones grow.
  const start=(()=>{
    const rnd=T.generator(90210), g=new Float32Array(N*N*2), data=new Float32Array(N*N*4);
    for(let i=0;i<N*N;i++){
      const r=Math.sqrt(-2*Math.log(1-rnd()*.999999)), a=2*Math.PI*rnd();
      g[i*2]=r*Math.cos(a);g[i*2+1]=r*Math.sin(a);
    }
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){
      const a=i+N*j,b=((N-i)%N)+N*((N-j)%N);
      data.set([g[a*2],g[a*2+1],g[b*2],g[b*2+1]],a*4);
    }
    return texture(gl.RGBA32F,N,N,gl.RGBA,gl.FLOAT,data,gl.NEAREST);
  })();
  const energy=(k,peak)=>{
    const w=Math.sqrt(880*k), p=Math.sqrt(880*2*Math.PI/peak), s=w<=p?.07:.09;
    return Math.exp(-1.25*(p/w)**4)*3.3**Math.exp(-((w-p)**2)/(2*s*s*p*p))/w**5*440/w/k*Math.exp(-((k*4.6)**2));
  };
  // Scale the spectrum so its average slope is known.
  function waveScale(peak,slope){
    let sum=0;
    const dk=.004, cell=2*Math.PI/PATCH;
    for(let k=cell;k<.75;k+=dk)sum+=2*Math.PI*k*dk/(cell*cell)*energy(k,peak)*k*k*2*.29;
    return slope/Math.sqrt(sum);
  }
  const wavePair=()=>{
    const t=[0,1].map(()=>texture(gl.RGBA32F,N,N,gl.RGBA,gl.FLOAT,null,gl.NEAREST));
    return {t,fbo:frame(t)};
  };
  const waveA=wavePair(), waveB=wavePair();
  const surface=[0,1].map(()=>hdr(N,N,gl.LINEAR_MIPMAP_LINEAR,gl.REPEAT)), surfaceFrame=frame(surface);
  const evolve=program(cover,`
    uniform sampler2D start;
    uniform float time,peak,scale;
    uniform vec2 blow;
    layout(location=0) out vec4 one;
    layout(location=1) out vec4 two;
    vec2 times(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
    vec2 i(vec2 a){return vec2(-a.y,a.x);}
    void main(){
      ivec2 c=ivec2(gl_FragCoord.xy);
      vec2 n=vec2(c);
      n-=step(${N/2}.,n)*${N}.;
      vec2 k=n*${(2*Math.PI/PATCH).toFixed(9)};
      float l=max(length(k),1e-5),w=sqrt(880.*l),p=sqrt(880.*6.2831853/peak),s=w<=p?.07:.09;
      float e=exp(-1.25*pow(p/w,4.))*pow(3.3,exp(-(w-p)*(w-p)/(2.*s*s*p*p)))/pow(w,5.)*440./w/l*exp(-l*l*21.);
      float amp=dot(n,n)<.5?0.:scale*sqrt(e),along=dot(k,blow)/l;
      // Waves run with the wind. A few cross it and almost none run against it.
      vec2 spread=sqrt(vec2(pow(.5+.5*along,4.),pow(.5-.5*along,4.))+.018);
      vec4 g=texelFetch(start,c,0);
      vec2 h0=g.xy*amp*spread.x,h1=vec2(g.z,-g.w)*amp*spread.y;
      float turn=w*.62*time;
      // Waves with the wind travel along +k.
      vec2 r=vec2(cos(turn),-sin(turn));
      vec2 h=times(h0,r)+times(h1,vec2(r.x,-r.y)),ih=i(h);
      one=vec4(h+i(-ih*k.x/l),-ih*k.y/l);
      two=vec4(ih*k.x+i(ih*k.y),h*k.x*k.x/l+i(h*k.y*k.y/l));
    }`);
  const butterfly=program(cover,`
    uniform sampler2D a,b;
    uniform float size;
    uniform int across;
    layout(location=0) out vec4 one;
    layout(location=1) out vec4 two;
    void main(){
      ivec2 c=ivec2(gl_FragCoord.xy);
      int n=across==1?c.x:c.y,s=int(size),half_=s/2;
      int even=(n/s)*half_+n%half_,odd=even+${N/2};
      ivec2 p=across==1?ivec2(even,c.y):ivec2(c.x,even),q=across==1?ivec2(odd,c.y):ivec2(c.x,odd);
      float angle=6.283185307*float(n)/size;
      vec2 t=vec2(cos(angle),sin(angle));
      vec4 o=texelFetch(a,q,0);
      one=texelFetch(a,p,0)+vec4(t.x*o.xz-t.y*o.yw,t.x*o.yw+t.y*o.xz).xzyw;
      o=texelFetch(b,q,0);
      two=texelFetch(b,p,0)+vec4(t.x*o.xz-t.y*o.yw,t.x*o.yw+t.y*o.xz).xzyw;
    }`);
  const unpack=program(cover,`
    uniform sampler2D a,b;
    layout(location=0) out vec4 one;
    layout(location=1) out vec4 two;
    void main(){
      ivec2 c=ivec2(gl_FragCoord.xy);
      vec4 p=texelFetch(a,c,0),q=texelFetch(b,c,0);
      one=vec4(p.y,p.x,p.z,1.);
      two=vec4(q.xy,(1.-.9*q.z)*(1.-.9*q.w),1.);
    }`);
  function waves(time,peak,scale,blow){
    evolve.use();
    bind(3,start);
    evolve.i("start",3);
    evolve.f("time",time);evolve.f("peak",peak);evolve.f("scale",scale);evolve.f("blow",...blow);
    into(waveA.fbo,N,N);
    full();
    butterfly.use();
    butterfly.i("a",3);
    butterfly.i("b",4);
    let from=waveA,to=waveB;
    for(const across of [1,0]){
      butterfly.i("across",across);
      for(let size=2;size<=N;size*=2){
        butterfly.f("size",size);
        bind(3,from.t[0]);
        bind(4,from.t[1]);
        gl.bindFramebuffer(gl.FRAMEBUFFER,to.fbo);
        full();
        [from,to]=[to,from];
      }
    }
    unpack.use();
    unpack.i("a",3);
    unpack.i("b",4);
    bind(3,from.t[0]);
    bind(4,from.t[1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER,surfaceFrame);
    full();
    for(const s of surface){bind(3,s);gl.generateMipmap(gl.TEXTURE_2D);}
  }
  const waveGLSL=`
    uniform sampler2D waveMove,waveSlope;
    uniform float waveGain,waveSize,ruffle;
    const mat2 aslant=mat2(.9553,.2955,-.2955,.9553);
    vec3 waveOffset(vec2 p,float lod){
      vec2 q=p/(${PATCH}.*waveSize);
      vec3 a=textureLod(waveMove,q,lod).xyz,b=textureLod(waveMove,aslant*q*2.37+.31,lod).xyz;
      return (a*.86+b*.2)*waveGain*waveSize*vec3(-.9,1.,-.9);
    }
    // Large waves, a turned copy that hides the repeat, and fine moving ripples.
    vec3 waveFace(vec2 p,vec2 dx,vec2 dy){
      vec2 q=p/(${PATCH}.*waveSize);
      dx/=${PATCH}.*waveSize;dy/=${PATCH}.*waveSize;
      vec3 a=textureGrad(waveSlope,q,dx,dy).xyz,b=textureGrad(waveSlope,aslant*q*2.37+.31,aslant*dx*2.37,aslant*dy*2.37).xyz;
      vec2 fine=textureGrad(waveSlope,q*7.3+.17,dx*7.3,dy*7.3).xy;
      return vec3((a.xy*.86+(b.xy*aslant)*.5)*waveGain+fine*ruffle,min(a.z,b.z));
    }`;

  // ---------------------------------------------------------------- world programs
  const barkProgram=program(`
    layout(location=0) in float node;
    layout(location=1) in vec3 offset;
    layout(location=2) in vec3 normal;
    layout(location=3) in vec3 page;
    ${camera}${lightGLSL}${nodeGLSL}
    uniform float banyan;
    out vec3 world,n,sheet;
    void main(){
      vec3 moved,bend;
      nodeAt(node,moved,bend);
      // Push the bark out into ridges and hollows.
      float size=length(offset),r=textureLod(grain,vec2(page.x/22.,page.y/70.),0.).b-.45;
      vec3 out_=offset+normal*r*min(size*.24,9.)*displace;
      world=moved+bent(out_,bend);
      n=bent(normal,bend);
      sheet=page;
      gl_Position=project(world);
    }`,`
    in vec3 world,n,sheet;
    uniform vec3 eyeAt;
    uniform float banyan;
    ${lightGLSL}${output}
    float relief(vec2 q){return texture(grain,q*vec2(.043,.013)).b*.75+texture(grain,q*vec2(.13,.05)+.4).r*.4;}
    void main(){
      waterline(world.y);
      vec3 m=normalize(n),v=normalize(eyeAt-world);
      if(dot(m,v)<0.)m=-m;
      // Tilt the surface by the slope of the bark relief.
      float h=relief(sheet.xy);
      vec3 dx=dFdx(world),dy=dFdy(world),a=cross(dy,m),b=cross(m,dx);
      float det=dot(dx,a);
      vec3 slope=sign(det)*(dFdx(h)*a+dFdy(h)*b);
      m=normalize(abs(det)*m-slope*5.5*displace);
      float up=${W}.-world.y;
      float open=mix(1.,.34,smoothstep(150.,330.,up))*(.55+.6*h);
      vec3 albedo=mix(mix(vec3(.17,.115,.085),vec3(.27,.225,.19),h),mix(vec3(.2,.165,.13),vec3(.36,.31,.26),h),banyan);
      // Moss settles on the shaded side near the ground.
      float moss=smoothstep(.5,.75,texture(grain,sheet.xy*.021+.2).r+.12*m.z)*smoothstep(210.,40.,up);
      albedo=mix(albedo,vec3(.10,.17,.045),moss*.8)*(.7+.5*sheet.z);
      float seen=softShade(world,fract(dot(gl_FragCoord.xy,vec2(.7548,.5698)))*6.28)*hillLight(world);
      vec3 color=lit(albedo,vec3(0.),m,v,open,seen);
      float edge=pow(1.-abs(dot(m,v)),4.);
      color+=edge*fromSky(m)*.25*rimGain*open;
      color+=sunLight*seen*.05*shineGain*pow(max(0.,dot(m,normalize(v+toSun))),24.);
      if(typeScale>0.){
        vec2 c=sheet.xy/typeScale,in_=fract(c);
        in_.y=1.-in_.y;
        float ink=letter(floor(c.x)+7.*floor(c.y),0.,in_,dFdx(c),dFdy(c));
        float far=smoothstep(.42,1.6,length(fwidth(c)));
        color*=mix(.42,.6,far)*fill+.7*inked(ink);
      }
      result=vec4(color,1.);
      mirror=vec4(0.);
    }`);
  const palette=`
    uniform float season,banyan;
    vec3 leafColor(float seed,out vec3 soak){
      vec3 c;
      if(banyan>.5){
        // Leathery green, with bronze young leaves.
        c=mix(vec3(.045,.115,.022),vec3(.17,.30,.055),seed*seed);
        float young=step(.93,seed);
        c=mix(c,vec3(.44,.16,.05),young*.8);
        float turnd=smoothstep(1.,3.,season)*step(fract(seed*7.31),.22*season);
        c=mix(c,vec3(.62,.40,.05),turnd);
        soak=c*vec3(1.7,1.65,.6);
      }else{
        // Wild Himalayan cherry: pale to deep pink with a few coppery leaves.
        c=mix(vec3(.93,.52,.62),vec3(.97,.83,.85),smoothstep(.1,.9,seed));
        c=mix(c,vec3(.80,.20,.36),step(fract(seed*5.7),.2)*.75);
        c=mix(c,vec3(.36,.17,.075),step(.95,seed));
        c=mix(vec3(.14,.27,.06)*(.7+.8*seed),c,clamp(.4+season*.62-fract(seed*3.3)*.5,0.,1.));
        soak=c*vec3(1.,.62,.6);
      }
      return c;
    }`;
  const leafProgram=program(`
    layout(location=0) in vec2 corner;
    layout(location=1) in float node;
    layout(location=2) in vec3 offset;
    layout(location=3) in vec3 along;
    layout(location=4) in vec3 across;
    layout(location=5) in vec3 look;
    layout(location=6) in float gone;
    uniform float clock,windTime,windGain,leafSize,ripple;
    ${camera}${lightGLSL}${nodeGLSL}${windGLSL}${palette}
    out vec3 tint;
    out vec2 inside;
    out float high;
    flat out float glyph;
    void main(){
      vec3 moved,bend;
      nodeAt(node,moved,bend);
      float size=look.x*leafSize*(1.+.3*banyan),seed=look.z,phase=seed*6.283;
      float age=clock-gone;
      size*=age<0.?1.:max(1.-smoothstep(0.,.14,age),smoothstep(11.+seed*9.,19.+seed*9.,age));
      vec3 air=windAt(moved,windTime)*windGain;
      float force=length(air),lively=smoothstep(.05,.36,force)*ripple;
      float beat=windTime*(4.6+3.8*fract(seed*13.7));
      float quick=sin(beat+phase)+.45*sin(beat*1.73+phase*3.1)+.3*sin(beat*.41+phase*5.);
      float twist=(.07+.62*lively)*quick;
      float swing=(.03+.2*lively)*sin(beat*.77+phase*2.)+dot(air,cross(along,across))*1.5;
      vec3 a=normalize(along*cos(swing)+cross(across,along)*sin(swing)+air*.55);
      vec3 b=normalize(across-a*dot(across,a));
      b=b*cos(twist)+cross(a,b)*sin(twist);
      a=bent(a,bend);b=bent(b,bend);
      vec3 p=moved+bent(offset,bend)*mix(1.,leafSize,.35)+a*size*.72;
      vec3 v=normalize(eyeAt-p),n=cross(a,b);
      if(dot(n,v)<0.)n=-n;
      // Leaves deep in the crown see little sky and little sun.
      float open=clamp(.34+look.y*.95,0.,1.35);
      vec3 soak,albedo=leafColor(seed,soak);
      vec3 round_=normalize(p-vec3(0.,60.,0.));
      float hill=hillLight(p);
      tint=lit(albedo,soak*1.7,normalize(n+round_*.55),v,open,sharpShade(p,.012)*hill*min(1.,open),seep(p)*hill)*(.8+.35*lively*sin(twist*2.));
      tint+=albedo*fromSky(round_)*.35*(rimGain-1.)*pow(1.-abs(dot(round_,v)),2.);
      p+=(a*corner.y+b*corner.x*.92)*size;
      high=p.y;
      inside=vec2(corner.x*.5+.5,.5-corner.y*.5);
      glyph=floor(seed*64.);
      gl_Position=size<.02?vec4(2.,2.,2.,1.):project(p);
    }`,`
    in vec3 tint;
    in vec2 inside;
    in float high;
    flat in float glyph;
    ${lightGLSL}${output}
    void main(){
      waterline(high);
      vec3 c=tint;
      if(typeScale>0.){
        float ink=letter(glyph,1.,inside,dFdx(inside),dFdy(inside));
        if(ink<.2)discard;
        c*=.3*fill+.45*inked(ink);
      }else if(length((inside-.5)*vec2(2.4,2.))>1.)discard;
      result=vec4(c,1.);
      mirror=vec4(0.);
    }`);
  const litterProgram=program(`
    layout(location=0) in vec2 corner;
    layout(location=1) in vec4 spot;
    layout(location=2) in vec4 form;
    uniform float leafSize;
    ${camera}${lightGLSL}${surfaceGLSL}${pileGLSL}${waveGLSL}${palette}
    out vec3 tint;
    out vec2 inside;
    out float high;
    flat out float glyph;
    void main(){
      vec3 p=spot.xyz,up=vec3(0.,-1.,0.);
      float seed=form.y,size=form.z*leafSize*(1.+.3*banyan),phase=seed*6.283,open=1.;
      if(form.w>-.5){
        float h=pileAt(p.xz),e=8.;
        vec2 g=vec2(pileAt(p.xz+vec2(e,0.))-pileAt(p.xz-vec2(e,0.)),pileAt(p.xz+vec2(0.,e))-pileAt(p.xz-vec2(0.,e)))/(2.*e)*mound;
        p.y-=mound*min(form.w+1.5,h+1.5)+1.+hummock(p.xz);
        up=normalize(vec3(-g.x,-1.,-g.y));
        open=.75;
      }else if(form.w<-1.5){
        vec3 o=waveOffset(p.xz,2.);
        p+=vec3(o.x,-o.y-1.4,o.z);
      }else p.y-=hummock(p.xz)*spot.w;
      float s=form.x,yaw=phase*3.+s*.15;
      vec3 a0=vec3(cos(yaw),0.,sin(yaw)),b0=normalize(cross(a0,up));
      a0=cross(up,b0);
      vec3 axis=normalize(vec3(cos(phase*5.),.35*sin(phase*9.),sin(phase*5.)));
      vec3 b1=normalize(cross(axis,vec3(0.,1.,0.))),c1=cross(axis,b1);
      b1=b1*cos(s)+c1*sin(s);
      vec3 a=normalize(mix(axis,a0,spot.w)+1e-4),b=mix(b1,b0,spot.w);
      b=normalize(b-a*dot(a,b)+1e-4);
      vec3 v=normalize(eyeAt-p),n=cross(a,b);
      if(dot(n,v)<0.)n=-n;
      if(form.w>-1.5)b=normalize(b+up*.95*spot.w*(.25+seed)),p+=up*size*.35*spot.w;
      vec3 soak,albedo=leafColor(seed,soak);
      // Fallen leaves fade and brown a little.
      albedo=mix(albedo,mix(albedo,vec3(.36,.22,.09),.35+.35*banyan),spot.w);
      tint=lit(albedo,soak*(1.-.7*spot.w),n,v,open,sharpShade(p,.006)*hillLight(p));
      p+=(a*corner.y+b*corner.x*.92)*size;
      high=p.y;
      inside=vec2(corner.x*.5+.5,.5-corner.y*.5);
      glyph=floor(seed*64.);
      gl_Position=size<.02?vec4(2.,2.,2.,1.):project(p);
    }`,`
    in vec3 tint;
    in vec2 inside;
    in float high;
    flat in float glyph;
    ${lightGLSL}${output}
    void main(){
      waterline(high-3.);
      vec3 c=tint;
      if(typeScale>0.){
        float ink=letter(glyph,1.,inside,dFdx(inside),dFdy(inside));
        if(ink<.2)discard;
        c*=.3*fill+.45*inked(ink);
      }else if(length((inside-.5)*vec2(2.4,2.))>1.)discard;
      result=vec4(c,1.);
      mirror=vec4(0.);
    }`);
  // Each grass blade or flower is one upright card.
  const meadowProgram=program(`
    layout(location=0) in vec2 corner;
    layout(location=1) in vec4 spot;
    layout(location=2) in vec4 form;
    uniform float windTime,windGain;
    ${camera}${T.noiseGLSL}${poolGLSL}${lightGLSL}${surfaceGLSL}${pileGLSL}${windGLSL}
    out vec3 tint;
    out vec2 inside;
    out float high;
    flat out vec2 glyph;
    void main(){
      vec3 p=spot.xyz;
      float seed=form.x,kind=form.y,buried=pileAt(p.xz)*mound;
      float size=spot.w*(1.-smoothstep(2.,14.,buried))*(1.-smoothstep(.15,.6,poolAt(p.xz,form.w)));
      p.y-=hummock(p.xz);
      vec3 air=windAt(p,windTime)*windGain;
      float bend=length(air)*1.3+.1*sin(windTime*(2.+3.*seed)+seed*40.)*min(1.,windGain);
      vec3 right=normalize(vec3(turn[0].x,0.,turn[2].x)),tip=normalize(vec3(air.x*2.2,-1.,air.z*2.2)+right*(seed-.5)*.5);
      vec3 v=normalize(eyeAt-p);
      vec3 grass=mix(vec3(.085,.16,.035),vec3(.30,.30,.085),form.z*form.z);
      // Blue poppy, primrose, cinquefoil and edelweiss.
      vec3 bloom=kind<1.5?vec3(.16,.30,.88):kind<2.5?vec3(.78,.20,.56):kind<3.5?vec3(.95,.66,.06):vec3(.9,.89,.8);
      vec3 albedo=kind<.5?grass:bloom;
      tint=lit(albedo,albedo*vec3(1.1,1.2,.5),normalize(vec3(0.,-1.,0.)+v*.4),v,1.15,sharpShade(p-vec3(0.,6.,0.),.006)*hillLight(p));
      float lift=corner.y*.5+.5;
      if(kind<.5)p+=right*corner.x*size*.3+tip*lift*size*1.6+vec3(air.x,0.,air.z)*lift*lift*size*bend;
      else p+=right*corner.x*size*.8+vec3(0.,-1.,0.)*(size*2.4+corner.y*size*.8)+vec3(air.x,0.,air.z)*size*2.5;
      high=p.y;
      inside=vec2(corner.x*.5+.5,.5-corner.y*.5);
      glyph=vec2(floor(seed*64.),kind<.5?6.:1.);
      gl_Position=size<.4?vec4(2.,2.,2.,1.):project(p);
    }`,`
    in vec3 tint;
    in vec2 inside;
    in float high;
    flat in vec2 glyph;
    ${lightGLSL}${output}
    void main(){
      waterline(high);
      vec3 c=tint;
      if(typeScale>0.){
        float ink=letter(glyph.x,glyph.y,inside,dFdx(inside),dFdy(inside));
        if(ink<.24)discard;
        c*=.3*fill+.45*inked(ink);
      }else if(abs(inside.x-.5)>.25)discard;
      result=vec4(c,1.);
      mirror=vec4(0.);
    }`);
  const groundProgram=program(`
    layout(location=0) in vec3 position;
    layout(location=1) in vec4 form;
    ${camera}${lightGLSL}${surfaceGLSL}${pileGLSL}
    out vec3 world,n;
    out float shore,pileUp;
    void main(){
      world=position;
      pileUp=pileAt(position.xz);
      float e=9.;
      vec2 ex=vec2(e,0.),ey=vec2(0.,e),p=position.xz;
      vec2 g=vec2(pileAt(p+ex)-pileAt(p-ex),pileAt(p+ey)-pileAt(p-ey))*mound
        +vec2(hummock(p+ex)-hummock(p-ex),hummock(p+ey)-hummock(p-ey));
      n=normalize(form.xyz+vec3(-g.x,0.,-g.y)/(2.*e));
      world.y-=max(0.,mound*pileUp-1.5)+hummock(p);
      shore=form.w;
      gl_Position=project(world);
    }`,`
    in vec3 world,n;
    in float shore,pileUp;
    uniform vec3 eyeAt;
    uniform float windTime,mound,ripple,banyan;
    ${T.noiseGLSL}${poolGLSL}${lightGLSL}${output}
    void main(){
      waterline(world.y);
      vec3 m=normalize(n),v=normalize(eyeAt-world);
      vec2 p=world.xz;
      vec4 g=texture(grain,p/300.),k=texture(grain,p/61.);
      vec2 tilt=(vec2(k.r,k.g)-.5)*.75*displace+(vec2(texture(grain,p/19.).r,texture(grain,p/19.+.5).r)-.5)*.5*displace;
      m=normalize(m+vec3(tilt.x,0.,tilt.y));
      float heap=smoothstep(3.,18.,pileUp*mound);
      // Turf, bare earth and a stony waterline.
      vec3 albedo=mix(vec3(.09,.14,.035),vec3(.20,.215,.07),k.r);
      albedo=mix(albedo,vec3(.16,.105,.06),smoothstep(.52,.72,g.g+.25*exp(-length(p)/150.)));
      albedo=mix(albedo,mix(vec3(.19,.175,.155),vec3(.36,.34,.31),k.b),smoothstep(34.,8.,shore+12.*(k.g-.5)));
      vec3 fallen=banyan>.5?vec3(.33,.24,.08):vec3(.70,.43,.46);
      albedo=mix(albedo,fallen*(.5+.6*k.r),heap);
      float pool=poolAt(p,shore);
      float rim=exp(-max(shore,0.)/11.);
      float shine=clamp(max(pool*.92,rim*.75*min(wet,1.)),0.,1.)*(1.-smoothstep(.5,5.,pileUp*max(mound,.4)*.6));
      float seen=softShade(world-vec3(0.,1.,0.),hash(gl_FragCoord.xy)*6.28)*hillLight(world);
      float open=mix(.45,1.,smoothstep(70.,430.,length(p)));
      vec3 color=lit(albedo*(1.-.88*shine),vec3(0.),m,v,open,seen);
      if(typeScale>0.){
        vec2 c=p/vec2(6.4,9.6)/typeScale,dx=dFdx(c),dy=dFdy(c),cell=floor(c);
        float ink;
        if(heap<.5)ink=letter(cell.x+13.*cell.y,2.,fract(c),dx,dy);
        else{
          vec2 c2=c*vec2(1.,1.3)+vec2(hash(vec2(floor(c.y*1.3),3.))*9.,0.);
          cell=floor(c2);
          float a=hash(cell)*6.283,s=sin(a),q=cos(a);
          vec2 in_=mat2(q,s,-s,q)*(fract(c2)-.5-.2*(vec2(hash(cell+7.),hash(cell+3.))-.5))*1.05+.5;
          ink=in_.x<0.||in_.y<0.||in_.x>1.||in_.y>1.?0.:letter(floor(hash(cell+1.7)*64.),1.,in_,dx,dy);
          ink*=.12+1.1*pow(hash(cell+5.3),2.);
        }
        float tiny=smoothstep(.5,1.7,length(fwidth(c)));
        color*=mix(.5,.85,tiny)*fill+(1.-tiny*.7)*(1.-shine)*inked(ink)*.55;
      }
      vec2 tremor=vec2(noise(p*.09+windTime*.55)-.5,noise(p.yx*.09-windTime*.48)-.5)*.055
        +vec2(noise(p*.031-windTime*.2)-.5,noise(p.yx*.031+windTime*.23)-.5)*.05;
      result=vec4(color,1.);
      mirror=vec4(tremor.x*ripple,0.,tremor.y*ripple,shine*.9);
    }`);
  // Far land: shore, forest floor, rock and snow.
  const mountainProgram=program(`
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in float shore;
    ${camera}
    out vec3 world,n;
    out float away;
    void main(){
      world=position;n=normal;away=shore;
      gl_Position=project(position);
    }`,`
    in vec3 world,n;
    in float away;
    uniform vec3 eyeAt;
    uniform float season;
    ${lightGLSL}${airGLSL}${output}
    void main(){
      waterline(world.y);
      vec3 m=normalize(n),v=eyeAt-world;
      float d=length(v),h=${W}.-world.y;
      v/=d;
      vec2 p=world.xz;
      vec4 a=texture(grain,p/5200.),b=texture(grain,p/1300.+.3),c=texture(grain,p/330.+.7);
      // Gullies and ledges too small for the mesh.
      float up=smoothstep(200.,1500.,h);
      vec2 tilt=((b.xy-.5)*1.1+(c.xy-.5)*.8)*up*displace;
      m=normalize(m+vec3(tilt.x,0.,tilt.y));
      float flat_=-m.y,line=h+900.*(a.r-.5)+500.*(b.g-.5);
      float coarse=texture(grain,p/140.).r;
      // The forest carpet climbs to the tree line and turns with the season.
      vec3 woods=mix(vec3(.030,.062,.030),vec3(.075,.115,.040),coarse);
      float turned=smoothstep(.62-.12*min(season,2.5),.78-.1*min(season,2.5),b.r+.22*(c.r-.5));
      woods=mix(woods,mix(vec3(.42,.20,.035),vec3(.38,.075,.05),smoothstep(.4,.7,a.g))*(.45+.8*coarse),turned*.62*min(season,1.6));
      vec3 meadow=mix(vec3(.14,.155,.05),vec3(.27,.22,.09),b.g);
      vec3 rock=mix(vec3(.12,.105,.10),vec3(.30,.27,.25),c.b)*(.75+.5*b.b);
      vec3 snow=vec3(.86,.88,.93);
      vec3 albedo=mix(woods,meadow,smoothstep(850.,1300.,line));
      albedo=mix(albedo,rock,max(smoothstep(1350.,1850.,line),smoothstep(.62,.42,flat_)*smoothstep(260.,700.,h)));
      albedo=mix(albedo,snow,smoothstep(1950.,2700.,line+700.*(flat_-.55))*smoothstep(.30,.52,flat_));
      albedo=mix(albedo,mix(vec3(.21,.19,.165),vec3(.36,.34,.3),c.b),smoothstep(34.,6.,away+16.*(c.r-.5)));
      float seen=hillLight(world)*mix(1.,gaps(world),.35*min(1.,shafts));
      vec3 color=lit(albedo,vec3(0.),m,v,.62+.38*flat_,seen);
      if(flip>.5)color=distant(color,-v,d);
      result=vec4(color,1.);
      mirror=vec4(0.,1.,0.,0.);
    }`);
  // Forest trees: a cloud of lettered cards per species, repeated with small differences.
  const treeProgram=program(`
    layout(location=0) in vec4 card;
    layout(location=1) in vec4 facing;
    layout(location=2) in vec4 form;
    layout(location=3) in vec4 stand;
    layout(location=4) in vec4 self;
    uniform float windTime,windGain,season;
    uniform int species;
    ${camera}${lightGLSL}${windGLSL}
    out vec3 tint,world;
    out vec2 inside;
    flat out vec2 glyph;
    void main(){
      float c=cos(self.y),s=sin(self.y),tall=stand.w;
      mat2 spin=mat2(c,s,-s,c);
      vec3 q=card.xyz*tall,n=facing.xyz;
      q.xz=spin*q.xz;n.xz=spin*n.xz;
      vec3 p=vec3(stand.x+q.x,stand.y-q.y,stand.z+q.z),v=normalize(eyeAt-p);
      vec3 air=windAt(vec3(stand.x*.35,100.,stand.z*.35),windTime)*windGain;
      float seed=form.x,bend=card.y*card.y*tall*.1;
      p+=air*bend+air*sin(windTime*(3.+2.*seed)+seed*30.)*tall*.008;
      float change=step(self.x,.62*season),deep=fract(self.x*7.13);
      vec3 albedo,soak;
      if(species==0)albedo=mix(vec3(.030,.075,.058),vec3(.075,.135,.105),self.z);
      else if(species==1)albedo=mix(vec3(.040,.095,.050),vec3(.095,.165,.085),self.z);
      else if(species==2)albedo=mix(vec3(.10,.17,.05),mix(vec3(.62,.36,.045),vec3(.72,.47,.09),deep),change);
      else if(species==3)albedo=mix(mix(vec3(.055,.105,.026),vec3(.12,.17,.05),self.z),vec3(.36,.24,.05),change*step(deep,.3));
      else if(species==4){
        albedo=mix(vec3(.045,.095,.028),vec3(.085,.14,.04),self.z);
        vec3 bloom=deep<.45?vec3(.70,.035,.075):deep<.8?vec3(.84,.22,.40):vec3(.93,.62,.70);
        albedo=mix(albedo,bloom,step(fract(seed*3.7),.62)*change);
      }else if(species==5)albedo=mix(vec3(.13,.21,.055),mix(vec3(.78,.50,.07),vec3(.85,.62,.16),deep),change);
      else if(species==6)albedo=mix(vec3(.10,.17,.045),mix(vec3(.62,.10,.035),vec3(.80,.33,.05),deep),change);
      else albedo=mix(vec3(.11,.19,.06),mix(vec3(.90,.47,.58),vec3(.95,.76,.80),deep),change);
      albedo*=.78+.5*fract(seed*9.1);
      soak=albedo*vec3(1.1,.95,.5);
      if(form.y>.5){albedo=species==5?vec3(.62,.60,.56):vec3(.13,.095,.07);soak=vec3(0.);}
      float shade=facing.w;
      tint=lit(albedo,soak,n,v,shade,(.18+.82*shade)*hillLight(p-vec3(0.,40.,0.))*mix(1.,gaps(p),.35*min(1.,shafts)));
      // Cards turn toward the eye.
      vec3 right=normalize(vec3(turn[0].x,turn[1].x,turn[2].x)),up=vec3(turn[0].y,turn[1].y,turn[2].y);
      float a=(seed-.5)*(species<3?.9:6.),size=card.w*tall;
      vec2 k=form.zw;
      k=form.y>.5?vec2(k.x*.55,k.y*2.):vec2(k.x*cos(a)-k.y*sin(a),k.x*sin(a)+k.y*cos(a));
      p+=(right*k.x+up*k.y)*size;
      world=p;
      inside=vec2(form.z*.5+.5,.5+form.w*.5);
      glyph=vec2(floor(seed*64.),form.y>.5?0.:species<3?6.:1.);
      gl_Position=project(p);
    }`,`
    in vec3 tint,world;
    in vec2 inside;
    flat in vec2 glyph;
    uniform vec3 eyeAt;
    ${lightGLSL}${airGLSL}${output}
    void main(){
      waterline(world.y);
      vec3 c=tint;
      if(typeScale>0.){
        vec2 dx=dFdx(inside),dy=dFdy(inside);
        float ink=letter(glyph.x,glyph.y,inside,dx,dy);
        // Tiny letters turn into plain specks, so distant woods stay solid.
        float tiny=smoothstep(.3,.75,length(dx)+length(dy));
        if(mix(ink,length(inside-.5)<.44?1.:0.,tiny)<.22)discard;
        c*=mix(.42*fill+.42*inked(ink),.95,tiny);
      }else if(length(inside-.5)>.46)discard;
      if(flip>.5){vec3 v=world-eyeAt;float d=length(v);c=distant(c,v/d,d);}
      result=vec4(c,1.);
      mirror=vec4(0.);
    }`);
  const lakeProgram=program(`
    layout(location=0) in vec2 polar;
    uniform vec3 stand;
    ${camera}${waveGLSL}
    out vec2 place;
    out float rise;
    out vec3 world;
    void main(){
      vec2 p=stand.xz+vec2(sin(polar.x),-cos(polar.x))*polar.y;
      place=p;
      vec3 o=waveOffset(p,clamp(log2(polar.y*.0042),0.,7.))*(1.-smoothstep(1500.,4200.,polar.y));
      // Waves flatten against the island.
      o*=smoothstep(1.,1.25,length(p/vec2(${F.RX}.,${F.RZ}.)));
      rise=o.y;
      world=vec3(p.x+o.x,${W}.-o.y,p.y+o.z);
      gl_Position=project(world);
    }`,`
    in vec2 place;
    in float rise;
    in vec3 world;
    uniform vec3 eyeAt;
    ${lightGLSL}${waveGLSL}${output}
    void main(){
      vec3 w=waveFace(place,dFdx(place),dFdy(place)),v=normalize(eyeAt-world),n=normalize(vec3(w.x,-1.,w.y));
      // Glacial water: deep teal, turning turquoise over the shallows.
      vec2 q=place-vec2(${(F.AXIS[0]*F.FOCUS).toFixed(1)},${(F.AXIS[1]*F.FOCUS).toFixed(1)});
      vec2 e=vec2(dot(q,vec2(${F.AXIS.join()}))/${F.LONG}.,dot(q,vec2(${-F.AXIS[1]},${F.AXIS[0]}))/${F.WIDE}.);
      float shallow=max(smoothstep(1.42,1.03,length(place/vec2(${F.RX}.,${F.RZ}.))),smoothstep(.955,1.,length(e)));
      vec3 body=mix(vec3(.006,.040,.050),vec3(.035,.17,.15),shallow*.75);
      float seen=softShade(world,fract(dot(gl_FragCoord.xy,vec2(.7548,.5698)))*6.28)*hillLight(world);
      vec3 color=body*(sunLight*.22*seen*max(0.,-toSun.y+.12)+fromSky(vec3(0.,-1.,0.)));
      // Low sun shines through the thin tops of the waves.
      float toward=pow(max(0.,dot(normalize(v.xz),-normalize(toSun.xz))),3.);
      color+=vec3(.02,.16,.13)*sunLight*seen*toward*clamp(rise*.035+length(w.xy)*.5,0.,1.)*.2*throughGain;
      color+=vec3(.5)*fromSky(vec3(0.,-1.,0.))*smoothstep(.8,.4,w.z);
      result=vec4(color,1.);
      mirror=vec4(w.x,.001,w.y,1.);
    }`);
  // Depth of the tree from the sun.
  const shadeSpace="uniform mat4 shadeView;\nvec4 shaded(vec3 p){vec4 c=shadeView*vec4(p,1.);return vec4(c.xyz*2.-1.,1.);}";
  const barkShade=program(`
    layout(location=0) in float node;
    layout(location=1) in vec3 offset;
    ${nodeGLSL}${shadeSpace}
    void main(){
      vec3 moved,bend;
      nodeAt(node,moved,bend);
      gl_Position=shaded(moved+bent(offset,bend));
    }`,"void main(){}");
  const leafShade=program(`
    layout(location=0) in vec2 corner;
    layout(location=1) in float node;
    layout(location=2) in vec3 offset;
    layout(location=3) in vec3 along;
    layout(location=5) in vec3 look;
    layout(location=6) in float gone;
    uniform float leafSize,clock,banyan;
    uniform vec3 shadeRight,shadeUp;
    ${nodeGLSL}${shadeSpace}
    out vec2 inside;
    void main(){
      vec3 moved,bend;
      nodeAt(node,moved,bend);
      float age=clock-gone,size=look.x*leafSize*(1.+.3*banyan)*(age>0.&&age<14.?0.:1.);
      vec3 p=moved+bent(offset,bend)*mix(1.,leafSize,.35)+bent(along,bend)*size*.72;
      inside=corner;
      gl_Position=shaded(p+(shadeRight*corner.x+shadeUp*corner.y)*size*.95);
    }`,"in vec2 inside;\nvoid main(){if(dot(inside,inside)>1.)discard;}");

  // ---------------------------------------------------------------- picture programs
  const picture=`
    uniform sampler2D scene,facing,distance_;
    float away(vec2 uv){return 40./(1.0008-(2.*textureLod(distance_,uv,0.).r-1.));}
    vec3 viewRay(vec2 uv){return vec3((uv*2.-1.-lensShift)/lens,-1.);}`;
  const heaven=`
    uniform vec3 sunDisc,cloudSun;
    uniform float cloudGain;
    uniform vec2 cloudDrift;
    vec3 heaven(vec3 d){
      vec3 c=textureLod(skyMap,skyPlace(d),0.).rgb;
      float up=-d.y,m=dot(d,toSun);
      if(night>.01)c+=starField(d)*.16*night;
      c+=sunDisc*smoothstep(.99978,.99990,m);
      if(up>.0&&cloudGain>0.){
        vec2 q=d.xz/(up+.13)*.34+cloudDrift,s=normalize(toSun.xz)*.022;
        float e=textureLod(grain,q*.5,0.).r*.52+textureLod(grain,q*1.3+.2,0.).g*.27+textureLod(grain,q*3.1,0.).r*.14+textureLod(grain,q*7.3,0.).g*.07;
        float f=textureLod(grain,(q+s)*.5,1.).r*.52+textureLod(grain,(q+s)*1.3+.2,1.).g*.27+textureLod(grain,(q+s)*3.1,1.).r*.21;
        float thick=smoothstep(.5,.8,e)*smoothstep(.01,.16,up)*min(cloudGain,2.)*.85;
        float edge=clamp(.45+(e-f)*7.,0.,1.);
        vec3 glow=cloudSun*(.014+.044*edge+.10*pow(max(0.,m),18.)*(1.-thick*.7))+fromSky(vec3(0.,-1.,0.))*.5;
        c=mix(c,glow,clamp(thick,0.,.94));
      }
      return c;
    }`;
  const heavenProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    uniform mat3 turn;
    uniform vec2 lens,lensShift;
    ${T.noiseGLSL}${T.skyGLSL}${lightGLSL}${picture}${heaven}
    void main(){
      vec3 d=normalize(transpose(turn)*viewRay(uv));
      d.y=-abs(d.y);
      result=vec4(heaven(d),1.);
    }`);
  const airProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    ${camera}${T.noiseGLSL}${lightGLSL}${airGLSL}${picture}
    void main(){
      vec3 ray=viewRay(uv);
      float per=length(ray),d=away(uv);
      vec3 dir=transpose(turn)*(ray/per);
      float far=min(d*per,9500.);
      float m=dot(dir,toSun),g=.72;
      float phase=.045+.05*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5);
      vec3 around=fromSky(vec3(0.,-1.,0.))*.55+fromSky(-dir)*.25;
      vec3 sum=vec3(0.);
      float through=1.,jitter=hash(gl_FragCoord.xy+.5);
      for(int i=0;i<46;i++){
        float a=(float(i)+jitter)/46.,t=far*a*a,l=far*(2.*a)/46.;
        vec3 p=eyeAt+dir*t;
        float h=max(0.,${W}.-p.y);
        // Mist lies on the water and drifts with the wind.
        vec2 q=p.xz-airDrift;
        float bank=textureLod(grain,q/3900.+h*.00006,0.).r*.65+textureLod(grain,q/1150.-h*.0002,0.).g*.35;
        float mist=exp(-h/(210.*fogTall))*(.12+1.75*smoothstep(.32,.74,bank))/7600.*fogGain;
        float dust=exp(-h/2600.)/42000.*(.35*fogGain+.65*hazeGain);
        float density=mist+dust,pass=exp(-density*l);
        float open=hillLight(p)*sharpShade(p,.004);
        float ray_=mix(1.,gaps(p)*2.1,min(1.,shafts))*(1.+max(0.,shafts-1.)*.6);
        sum+=through*(1.-pass)*(sunLight*phase*open*ray_+around);
        through*=pass;
        if(through<.01)break;
      }
      result=vec4(sum,through);
    }`);
  const traceProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    ${camera}${T.noiseGLSL}${T.skyGLSL}${lightGLSL}${picture}${heaven}
    uniform sampler2D upsideDown;
    uniform float planar;
    // Distance along a ray to the tree when it passes the island, else to the shore.
    float standsAt(vec2 p,vec2 r){
      float l=max(length(r),.05);
      r/=l;
      float s=-dot(p,r),side=length(p+r*s);
      vec2 axis=vec2(${F.AXIS.join()}),q=p-axis*${F.FOCUS.toFixed(1)};
      vec2 a=vec2(dot(q,axis),dot(q,vec2(-axis.y,axis.x)))/vec2(${F.LONG}.,${F.WIDE}.),b=vec2(dot(r,axis),dot(r,vec2(-axis.y,axis.x)))/vec2(${F.LONG}.,${F.WIDE}.);
      float A=dot(b,b),B=dot(a,b),C=dot(a,a)-1.;
      float shore=(-B+sqrt(max(0.,B*B-A*C)))/A+190.;
      float tree=s>0.?s:1e5;
      return mix(tree,shore,s>0.?smoothstep(520.,700.,side):1.)/l;
    }
    vec2 seenAt(vec3 q){return (q.xy*lens/-q.z+lensShift)*.5+.5;}
    void main(){
      vec4 m=textureLod(facing,uv,0.);
      result=vec4(0.);
      if(m.w<.01)return;
      float d=away(uv);
      vec3 from=viewRay(uv)*d,v=normalize(from),n=normalize(vec3(m.x,-1.,m.z));
      vec3 world=transpose(turn)*(from+vec3(0.,0.,eyeDistance))+pivot,look=transpose(turn)*v;
      vec3 r=reflect(look,n);
      if(-r.y<.012)r=normalize(vec3(r.x,-.012-.3*max(0.,r.y+.012),r.z));
      vec3 sky=heaven(r),color=sky;
      // Puddles lie above the lake, where the mirrored island would cover the tree.
      bool puddle=m.y<.0005;
      float flat_=puddle?0.:min(planar,1.);
      if(flat_>0.){
        // Follow the bent ray to where things usually stand, then find that point in the mirrored picture.
        vec3 hit=world+r*standsAt(world.xz,r.xz);
        hit.y=${2*W}.-hit.y;
        vec2 at=(seenAt(turn*(hit-pivot)-vec3(0.,0.,eyeDistance))-.5)*${WIDER}+.5;
        float e=smoothstep(-.02,.03,at.y)*smoothstep(1.02,.97,at.y);
        color=mix(sky,textureLod(upsideDown,clamp(at,.002,.998),0.).rgb,e)*max(1.,planar);
      }
      if(flat_<1.){
        // Screen-space rays pick up what the flat mirror misses, such as puddles above the water line.
        vec3 dir=turn*r,found=sky;
        float reach=3.,gap=5.,last=0.,hit=0.,jitter=hash(gl_FragCoord.xy)*.7+.3;
        for(int i=0;i<56;i++){
          reach+=gap*(i==0?jitter:1.);
          vec3 p=from+dir*reach;
          if(-p.z<30.)break;
          vec2 at=seenAt(p);
          if(at.x<0.||at.x>1.||at.y<0.||at.y>1.)break;
          float behind=-p.z-away(at);
          if(behind>0.&&behind<min(gap*2.2+30.,5.+reach*.2)&&textureLod(facing,at,0.).w<.5){
            float a=last,b=reach;
            for(int k=0;k<4;k++){
              float c=(a+b)*.5;
              vec3 q=from+dir*c;
              if(-q.z-away(seenAt(q))>0.)b=c;else a=c;
            }
            found=textureLod(scene,seenAt(from+dir*b),0.).rgb;
            hit=1.;
            break;
          }
          last=reach;
          gap=min(gap*1.07,60.);
        }
        color=mix(color,found,1.-flat_);
      }
      float bounce=.025+.975*pow(1.-clamp(dot(-look,n),0.,1.),5.);
      // Rough water far away averages many slopes.
      bounce=mix(bounce,max(bounce,.35),smoothstep(500.,3500.,d)*.6);
      if(puddle)bounce=max(bounce,.68);
      float seen=sharpShade(world,.004)*hillLight(world);
      vec3 glint=sunLight*seen*(6.*pow(max(0.,dot(r,toSun)),2600.)+.35*pow(max(0.,dot(r,toSun)),180.));
      result=vec4((color+glint*shineGain)*bounce,1.)*m.w;
    }`);
  const joinProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    ${camera}${T.noiseGLSL}${T.skyGLSL}${lightGLSL}${airGLSL}${picture}${heaven}
    uniform sampler2D reflections,fogged,font;
    uniform vec2 cells;
    uniform float gain,exposed,colorful,warmth;
    // Pick fog from neighbours at a similar distance, so it does not leak around edges.
    vec4 fogAt(vec2 at,float d){
      vec2 s=vec2(textureSize(fogged,0)),q=at*s-.5,f=fract(q),b=floor(q)+.5;
      vec4 sum=vec4(0.);
      float all=0.;
      for(int j=-1;j<=2;j++)for(int i=-1;i<=2;i++){
        vec2 p=(b+vec2(i,j))/s,o=abs(vec2(i,j)-f);
        float w=max(0.,1.-o.x*.5)*max(0.,1.-o.y*.5)/(.02+abs(log2(away(p)/d)));
        sum+=textureLod(fogged,p,0.)*w;all+=w;
      }
      return sum/all;
    }
    float glyph(vec2 at,float value,vec2 cell,vec2 grid){
      float id=clamp(floor(20.*pow(min(1.,value),.62)+(hash(cell)-.5)*2.2+.5),0.,20.);
      vec2 in_=fract(at*grid);
      float mask=texture(font,vec2((id+in_.x)/27.,in_.y)).a;
      return inkGain<0.?-inkGain*(1.-mask):inkGain*mask;
    }
    vec3 air(vec3 color,vec2 at,float d,bool sky){
      vec3 ray=viewRay(at);
      float per=length(ray);
      if(!sky)color=distant(color,normalize(transpose(turn)*ray),d*per);
      vec4 fog_=fogAt(at,d);
      return color*fog_.a+fog_.rgb;
    }
    float bright(vec3 c){return dot(c,vec3(.25,.6,.15));}
    void main(){
      vec3 color=textureLod(scene,uv,0.).rgb;
      vec4 m=textureLod(facing,uv,0.);
      float z=textureLod(distance_,uv,0.).r,d=away(uv);
      bool sky=z>=1.;
      if(sky)color=heaven(normalize(transpose(turn)*viewRay(uv)));
      if(m.w>.01){
        vec3 smooth_=textureLod(reflections,uv,0.).rgb*gain;
        color*=1.-.6*m.w*min(1.,gain);
        if(cells.x<1.)color+=smooth_;
        else{
          vec2 cell=floor(uv*cells),center=(cell+.5)/cells;
          vec4 seen=textureLod(reflections,center,0.);
          vec3 light=seen.rgb/max(seen.a,.05)*gain;
          float ink=glyph(uv,bright(light)*exposed*1.6,cell,cells);
          color+=smooth_*mix(.55,.55*fill,.6)+m.w*light*ink*.95;
        }
      }else if(m.y>.5&&cells.x>1.){
        // Mountains are written in the picture plane, light characters for snow and dark for woods.
        vec2 grid=cells*1.1,cell=floor(uv*grid);
        float value=bright(air(color,uv,d,false))*exposed;
        color*=.66*fill+.95*glyph(uv,value*1.5,cell,grid);
      }
      color=air(color,uv,d,sky)*exposed;
      color*=mix(vec3(1.),vec3(1.26,.96,.58),warmth);
      float grey=bright(color);
      color=mix(vec3(.80,.79,1.)*grey*1.12,color,colorful);
      // Filmic curve: soft highlights, rich dark tones.
      color=max(vec3(0.),color);
      color/=1.+.55*max(color.r,max(color.g,color.b));
      float top=max(color.r,max(color.g,color.b)),held=top*(2.51*top+.03)/(top*(2.43*top+.59)+.14);
      // Compressing by the brightest channel keeps the gold in bright skies.
      color=mix(color*(2.51*color+.03)/(color*(2.43*color+.59)+.14),color*held/max(top,1e-4),.62);
      color=pow(clamp(color,0.,1.),vec3(1./2.2));
      result=vec4(color+(hash(gl_FragCoord.xy)-.5)/255.,1.);
    }`);

  // ---------------------------------------------------------------- geometry
  gl.bindVertexArray(null);
  const corners=buffer(new Float32Array([-1,-1,1,-1,-1,1,1,1]));
  const ground=(()=>{
    const A=300,B=210,v=[],f=[];
    for(let j=0;j<=B;j++)for(let i=0;i<=A;i++){
      const x=(i/A*2-1)*800,z=(j/B*2-1)*560,e=4;
      const n=[(F.island(x+e,z)-F.island(x-e,z))/(2*e),-1,(F.island(x,z+e)-F.island(x,z-e))/(2*e)],l=Math.hypot(...n);
      v.push(x,F.island(x,z),z,n[0]/l,n[1]/l,n[2]/l,F.islandDistance(x,z));
      if(i<A&&j<B){const a=i+j*(A+1);f.push(a,a+1,a+A+1,a+1,a+A+2,a+A+1);}
    }
    return mesh(new Float32Array(v),new Uint32Array(f),[3,4]);
  })();
  const lake=(()=>{
    const R=230,A=460,v=[],f=[];
    for(let j=0;j<=R;j++)for(let i=0;i<=A;i++){
      v.push(i/A*2*Math.PI,110*Math.exp(j/R*4.5));
      if(i<A&&j<R){const a=i+j*(A+1);f.push(a,a+1,a+A+1,a+1,a+A+2,a+A+1);}
    }
    return mesh(new Float32Array(v),new Uint32Array(f),[2]);
  })();
  const far=F.mountains(), range=mesh(far.vertices,far.faces,[3,3,1]);
  const planted=F.plant();
  const woods=F.SPECIES.flatMap((s,i)=>["near","far"].map(which=>{
    const list=planted[which][i], stand=buffer(new Float32Array(list.flatMap(t=>t.slice(0,7).concat(0))));
    // The far version has fewer, larger cards. The mirror uses it for every tree.
    return [which==="near"?[380,.0185]:[120,.032],[64,.045]].map(([count,size],k)=>{
      const c=F.cards(s,count,s.shape==="cone"?size*.86:size*1.3,i+1);
      const m=mesh(c.vertices,c.faces,[4,4,4]);
      gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,stand);
      attribute(3,4,8,0,1);
      attribute(4,4,8,4,1);
      return {...m,species:i,order:list.map(t=>t[7])};
    });
  }));
  const MEADOW=26000, meadow=(()=>{
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,corners);
    attribute(0,2,2,0);
    buffer(F.meadow(MEADOW));
    attribute(1,4,8,0,1);
    attribute(2,4,8,4,1);
    return vao;
  })();
  const life=T.litter();
  const litterVao=gl.createVertexArray();
  gl.bindVertexArray(litterVao);
  gl.bindBuffer(gl.ARRAY_BUFFER,corners);
  attribute(0,2,2,0);
  const litterBuffer=buffer(life.out.byteLength,gl.DYNAMIC_DRAW);
  attribute(1,4,8,0,1);
  attribute(2,4,8,4,1);
  const piles=texture(gl.R16F,T.FW,T.FH,gl.RED,gl.FLOAT,null,gl.LINEAR);

  const NW=256;
  let tree=null,planting="",factor=0,nodeData,nodeTexture,barkVao,leafVao,goneBuffer,gone,shed=false,turns,moved,treeBuffers=[];
  function grow(seed,newFactor,banyan){
    for(const b of treeBuffers)gl.deleteBuffer(b);
    if(nodeTexture){gl.deleteTexture(nodeTexture);gl.deleteVertexArray(barkVao);gl.deleteVertexArray(leafVao);}
    factor=newFactor;
    tree=T.grow(seed,factor,banyan);
    const n=tree.rest.length/3, rows=Math.ceil(n/NW);
    nodeData=new Float32Array(NW*rows*8);
    moved=Float64Array.from(tree.rest);
    turns=new Float64Array(n*3);
    nodeTexture=texture(gl.RGBA32F,NW,rows*2,gl.RGBA,gl.FLOAT,null,gl.NEAREST);
    const bark=mesh(tree.bark,tree.faces,[1,3,3,3]);
    barkVao=bark.vao;
    leafVao=gl.createVertexArray();
    gl.bindVertexArray(leafVao);
    gl.bindBuffer(gl.ARRAY_BUFFER,corners);
    attribute(0,2,2,0);
    const leaves=buffer(tree.leaves), S=tree.stride;
    attribute(1,1,S,0,1);attribute(2,3,S,1,1);attribute(3,3,S,4,1);attribute(4,3,S,7,1);attribute(5,3,S,10,1);
    gone=new Float32Array(tree.count).fill(1e9);
    goneBuffer=buffer(gone,gl.DYNAMIC_DRAW);
    attribute(6,1,1,0,1);
    treeBuffers=[leaves,goneBuffer];
    gl.bindVertexArray(null);
    for(let i=0;i<240;i++)sway(1/60,windTime-4+i/60,1);
  }

  // ---------------------------------------------------------------- motion
  let clock=0,windTime=20,lastTime=null,lastDraw=0,mound=0,waveTime=40;
  let strength=1,seaWind=.7,sea=[1,0],heading=.35;
  const drift={air:[0,0],cloud:[0,0],shaft:[0,0]};
  // Damped springs, each carried by its parent, as in Silver Lake.
  function sway(dt,t,gain){
    const {rest,branches}=tree, air=T.air;
    for(const b of branches){
      T.wind(b.tip[0],b.tip[1],b.tip[2],t);
      const [hx,hy,hz]=b.heading, k=b.give*gain, r=b.rate, drag=2*b.damping*r, a=b.angle, v=b.speed;
      const ax=air[0],ay=air[1],az=air[2];
      const push=[(hy*az-hz*ay)*k,(hz*ax-hx*az)*k,(hx*ay-hy*ax)*k];
      for(let i=0;i<3;i++){
        v[i]+=(r*r*(push[i]-a[i])-drag*v[i])*dt;
        a[i]+=v[i]*dt;
      }
      const p=b.parent*3, rooted=b.parent<0, s0=b.start*3;
      const rx=rooted?0:turns[p],ry=rooted?0:turns[p+1],rz=rooted?0:turns[p+2];
      let x=rooted?rest[s0]:moved[p],y=rooted?rest[s0+1]:moved[p+1],z=rooted?rest[s0+2]:moved[p+2];
      for(let i=0;i<b.nodes;i++){
        const n=s0+i*3, u=(i/(b.nodes-1))**1.4;
        const tx=rx+a[0]*u,ty=ry+a[1]*u,tz=rz+a[2]*u;
        if(i){
          const bx=rest[n]-rest[n-3],by=rest[n+1]-rest[n-2],bz=rest[n+2]-rest[n-1];
          const nx=bx+ty*bz-tz*by,ny=by+tz*bx-tx*bz,nz=bz+tx*by-ty*bx;
          const keep=Math.sqrt((bx*bx+by*by+bz*bz)/(nx*nx+ny*ny+nz*nz));
          x+=nx*keep;y+=ny*keep;z+=nz*keep;
        }
        moved[n]=x;moved[n+1]=y;moved[n+2]=z;
        turns[n]=tx;turns[n+1]=ty;turns[n+2]=tz;
      }
    }
  }
  function detach(dt,shown){
    let need=life.owe(150*tune.falling*dt);
    const S=tree.stride, L=tree.leaves;
    for(let tries=need*60;need>0&&tries>0;tries--){
      const i=Math.floor(Math.random()*shown);
      if(clock-gone[i]>0&&clock-gone[i]<30)continue;
      const n=L[i*S]*3, a=T.wind(moved[n],moved[n+1],moved[n+2],windTime);
      if(tries>need*20&&Math.random()>(a[0]*a[0]+a[2]*a[2])*7)continue;
      const o=i*S;
      life.drop(moved[n]+L[o+1]+L[o+4]*L[o+10],moved[n+1]+L[o+2]+L[o+5]*L[o+10],moved[n+2]+L[o+3]+L[o+6]*L[o+10],L[o+10],L[o+12]);
      gone[i]=clock;
      shed=true;
      need--;
    }
  }
  const {clamp,ease}=T;
  function sunAt(hour){
    const h=((hour%24)+24)%24, turn=-Math.PI/2+(F.SUNSET+Math.PI/2)*(h-12.25)/6.25, up=62*Math.cos(Math.PI*(h-12.25)/12.5);
    const e=up*Math.PI/180;
    return {up,dir:[Math.sin(turn)*Math.cos(e),-Math.sin(e),-Math.cos(turn)*Math.cos(e)]};
  }
  const START=17.95;
  function advance(t,view){
    const now=performance.now();
    let dt=lastTime===null?0:t-lastTime;
    if(lastTime!==null&&t<.1&&lastTime>t+.02&&tune.speed>0&&now-lastDraw<400){
      life.clear();life.scatter(900);gone.fill(1e9);shed=true;F.passed=0;
    }
    if(Math.abs(dt)>1||now-lastDraw>400)dt=0;
    lastTime=t;
    lastDraw=now;
    const h=Math.abs(dt);
    // The wind turns and rests. Waves follow it with a delay, as water does.
    const wander=tune.windShift;
    heading=.35+tune.windTurn*Math.PI/180+wander*(.6*Math.sin(clock*.029)+.38*Math.sin(clock*.067+2));
    strength=tune.wind*(1+Math.min(1.5,wander)*(-.28+.42*Math.sin(clock*.043+1.2)+.16*Math.sin(clock*.11)));
    T.breeze.c=Math.cos(heading);T.breeze.s=Math.sin(heading);
    const follow=1-Math.exp(-h/7), way=strength<0?-1:1;
    sea[0]+=(T.breeze.c*way-sea[0])*follow;sea[1]+=(T.breeze.s*way-sea[1])*follow;
    seaWind+=(Math.abs(strength)-seaWind)*follow;
    const shown=Math.min(tree.count,Math.round(T.BASE_LEAVES*tune.leaves/5)*5);
    if(dt){
      const n=Math.max(1,Math.ceil(h*90));
      for(let i=0;i<n;i++){windTime+=dt/n;clock+=h/n;sway(h/n,windTime,strength);}
      detach(h,shown);
      const steps=Math.max(1,Math.ceil(h*50));
      for(let i=0;i<steps;i++)life.step(h/steps,windTime,{wind:strength,sweep:tune.groundWind,mound});
      waveTime+=dt;
      for(const [key,speed] of [["air",42],["cloud",.0032],["shaft",.0011]]){
        drift[key][0]+=T.breeze.c*strength*speed*dt;
        drift[key][1]+=T.breeze.s*strength*speed*dt;
      }
      if(view.timePass){
        // One day lasts about 22 minutes. Sunrise and sunset take their time, night hurries.
        const {up}=sunAt(START+tune.timeOfDay/60+F.passed);
        F.passed+=dt*24/1000*tune.dayPass*(up<-9?2.2:Math.abs(up-3)<9?.15:1);
      }
    }
    mound+=((view.mounds?tune.pile:.07)-mound)*(1-Math.exp(-Math.max(h,.016)*1.6));
    return shown;
  }
  const curve=(points,x)=>{
    let i=0;
    while(i<points.length-2&&x>points[i+1][0])i++;
    const [a,b]=points[i],[c,d]=points[i+1], u=clamp((x-a)/(c-a),0,1);
    return Math.exp(Math.log(b)+(Math.log(d)-Math.log(b))*u);
  };

  // ---------------------------------------------------------------- frame
  let size="",held=[],colorTexture,mirrorTexture,depthTexture,world,traced,tracedFrame,tw,th,air,airFrame,aw,ah,upside,upsideFrame,uw,uh,skyKey="";
  function resize(w,h){
    if(size===w+"x"+h)return;
    for(const t of held)gl.isTexture(t)?gl.deleteTexture(t):gl.deleteFramebuffer(t);
    size=w+"x"+h;
    colorTexture=hdr(w,h);mirrorTexture=hdr(w,h,gl.NEAREST);depthTexture=depthMap(w,h);
    world=frame([colorTexture,mirrorTexture],depthTexture);
    const part=(most,share)=>{const k=Math.min(share,most/Math.max(w,h));return [Math.round(w*k),Math.round(h*k)];};
    [tw,th]=part(1100,.55);traced=hdr(tw,th);tracedFrame=frame([traced]);
    [aw,ah]=part(560,.3);air=hdr(aw,ah);airFrame=frame([air]);
    [uw,uh]=part(1280,.6);upside=hdr(uw,uh);
    const upsideDepth=depthMap(uw,uh);
    upsideFrame=frame([upside],upsideDepth);
    held=[colorTexture,mirrorTexture,depthTexture,world,traced,tracedFrame,air,airFrame,upside,upsideDepth,upsideFrame];
  }
  return function draw(target,w,h,t,view){
    const wanted=tune.leaves<=1?1:tune.leaves<=2.5?2.5:5, key=Math.round(tune.shape)+"/"+view.banyan;
    if(!tree||planting!==key||wanted>factor){
      const first=!tree;
      planting=key;
      grow(17+Math.round(tune.shape),Math.max(wanted,tree?factor:1),view.banyan);
      if(first)life.scatter(900);
    }
    const shown=advance(t,view);
    resize(w,h);

    // Sun, moon and exposure
    const hour=START+tune.timeOfDay/60+F.passed, sun=sunAt(hour), up=sun.up;
    const day=ease(-1.6,.8,up), dark=ease(-3,-10,up), moonDir=[-.52,-.62,-.587];
    const isDay=up>-3, toSun=isDay?sun.dir:moonDir;
    const beam=isDay?sunColor(up,tune.rayleigh,tune.haze).map(v=>v*day):[.30,.40,.68].map(v=>v*dark*.8);
    const cloudBeam=isDay?sunColor(Math.max(up+1.6,-1.2),tune.rayleigh,tune.haze,6000).map(v=>v*ease(-5,0,up)):beam;
    const exposed=curve([[-20,2.1],[-10,2.4],[-6,3.2],[-3,1.9],[0,.92],[4,.4],[10,.27],[25,.19],[62,.16]],up);
    const golden=ease(-5,1,up)*ease(27,8,up);
    const clockText=(()=>{const m=Math.round((((hour%24)+24)%24)*60)%1440;return String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");})();
    const compass=["east","south-east","south","south-west","west","north-west","north","north-east"];
    F.meter=[clockText+" · "+(seaWind<.35?"calm":seaWind<.8?"light wind":seaWind<1.3?"steady wind":"strong wind")+" toward the "
      +compass[((Math.round((heading+(strength<0?Math.PI:0))/(Math.PI/4))%8)+8)%8],life.resting.toLocaleString("en-US")+" leaves on the ground, "
      +Math.round(life.rates.fall)+" falling and "+Math.round(life.rates.clear)+" blown away per second"];

    // Camera
    const yaw=view.turn+tune.drift*.075*Math.sin(t*.16)+view.mx*.13;
    // Depth moves the camera in or out while the lens keeps the tree the same size.
    const dolly=tune.depth>1?1-(tune.depth-1)*.1:1+(1-tune.depth)*.5;
    const near=1180/view.zoom**.54*dolly, base=2.34*Math.min(w/1.04,h)*view.zoom**.46*.66*tune.scale*dolly;
    const tilt=clamp(-.012+view.pitch+tune.drift*.012*Math.cos(t*.19)+view.my*.05,-1.45,170/near);
    const cx=Math.cos(yaw),sx=Math.sin(yaw),cy=Math.cos(tilt),sy=Math.sin(tilt);
    const rows=[[cx,0,-sx],[-sy*sx,cy,-sy*cx],[cy*sx,sy,cy*cx]];
    const matrix=new Float32Array([0,1,2].flatMap(c=>rows.map(r=>r[c])));
    const lens=[base/w,base/h], shift=[-view.mx*(view.zoom-1)*.37,.2-view.my*(view.zoom-1)*.37];
    const eye=T.PIVOT.map((v,i)=>v+rows[2][i]*near);

    // The sun's own view of the tree
    const right=(()=>{const v=[toSun[2],0,-toSun[0]],l=Math.hypot(...v)||1;return v.map(x=>x/l);})();
    const above=[toSun[1]*right[2]-toSun[2]*right[1],toSun[2]*right[0]-toSun[0]*right[2],toSun[0]*right[1]-toSun[1]*right[0]];
    const radius=view.banyan?760:640, center=[0,130,0], deep=1500;
    const row=(v,k)=>[...v.map(x=>x*k),.5-k*(v[0]*center[0]+v[1]*center[1]+v[2]*center[2])];
    const shadeRows=[row(right,.5/radius),row(above,.5/radius),row(toSun.map(v=>-v),.5/deep)];
    const shadeMatrix=new Float32Array([0,1,2,3].flatMap(c=>[...shadeRows.map(r=>r[c]),c===3?1:0]));

    const letters=view.surfaceType, typeScale=letters?view.density:0;
    // The mirrored picture is a little wider, so bent rays at the sides still find something.
    function shared(p,flip=0,wide=1){
      p.use();
      gl.uniformMatrix3fv(p.at("turn"),false,matrix);
      gl.uniformMatrix4fv(p.at("shadeView"),false,shadeMatrix);
      p.f("lens",...lens.map(v=>v*wide));p.f("lensShift",...shift.map(v=>v*wide));p.f("eyeDistance",near);p.f("eyeAt",...eye);p.f("flip",flip);
      p.f("toSun",...toSun);p.f("sunLight",...beam);p.f("shadeRight",...right);p.f("shadeUp",...above);
      p.f("sunDisc",...beam.map(v=>v*(isDay?4:2.2)));p.f("cloudSun",...cloudBeam);
      p.f("iblGain",tune.ibl);p.f("shadowGain",tune.shadows);p.f("shadowSoft",tune.shadowSoft);p.f("throughGain",tune.through);
      p.f("shafts",tune.rays*(.35+.65*golden+.2*dark));p.f("displace",tune.displace);p.f("ripple",tune.normals);p.f("night",dark);
      p.f("inkGain",tune.ink);p.f("fill",tune.fill);p.f("rimGain",tune.rim);p.f("shineGain",tune.shine);p.f("typeScale",typeScale);
      p.f("clock",clock);p.f("windTime",windTime);p.f("windGain",strength);p.f("breeze",T.breeze.c,T.breeze.s);p.f("leafSize",tune.leafSize);
      p.f("banyan",view.banyan?1:0);p.f("season",tune.season);p.f("mound",mound);p.f("wet",tune.puddles);
      p.f("waveGain",tune.waves);p.f("waveSize",tune.waveSize);p.f("ruffle",(.22+.2*Math.min(seaWind,1.5))*tune.normals);
      p.f("rayleighGain",tune.rayleigh);p.f("hazeGain",tune.haze);p.f("fogGain",tune.mist);p.f("fogTall",tune.mistHeight);p.f("distanceGain",tune.fog);
      p.f("airDrift",...drift.air);p.f("cloudDrift",...drift.cloud);p.f("shaftDrift",...drift.shaft);p.f("cloudGain",tune.clouds);
      p.f("starGain",tune.stars);p.f("starSize",tune.starSize);
      for(const [name,unit] of [["font",1],["letters",2],["scene",3],["facing",4],["piles",5],["nodes",6],["waveMove",7],["waveSlope",8],["distance_",9],
        ["reflections",10],["skyMap",11],["skyLight",12],["treeShade",13],["hillShade",14],["grain",15]])p.i(name,unit);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    // 1 Sky, only when the sun or the air has changed
    const nowKey=[up.toFixed(3),sun.dir[0].toFixed(4),tune.rayleigh,tune.haze].join();
    if(nowKey!==skyKey){
      skyKey=nowKey;
      skyProgram.use();
      skyProgram.f("sun",...sun.dir);skyProgram.f("moon",...moonDir,dark);
      skyProgram.f("rayleigh",tune.rayleigh);skyProgram.f("haze",tune.haze);
      into(skyFrame,...SKY);
      full();
      bind(11,skyMap);
      gl.generateMipmap(gl.TEXTURE_2D);
      skyLightProgram.use();
      skyLightProgram.i("skyMap",11);
      into(skyLightFrame,32,16);
      full();
      hillProgram.use();
      bind(3,heights);
      hillProgram.i("heights",3);hillProgram.f("toSun",...toSun);
      into(hillFrame,F.MAP,F.MAP);
      full();
    }

    // 3 Waves
    const seaLength=Math.hypot(...sea)||1, peak=38+165*Math.min(seaWind,1.8);
    waves(waveTime,peak,waveScale(peak,.011+.05*Math.min(seaWind,2.2)),sea.map(v=>v/seaLength));

    // Uploads
    const count=tree.rest.length/3;
    for(let i=0;i<count;i++){
      const a=(i%NW+Math.floor(i/NW)*2*NW)*4,b=a+NW*4,k=i*3;
      nodeData[a]=moved[k];nodeData[a+1]=moved[k+1];nodeData[a+2]=moved[k+2];
      nodeData[b]=turns[k];nodeData[b+1]=turns[k+1];nodeData[b+2]=turns[k+2];
    }
    bind(6,nodeTexture);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,NW,nodeData.length/NW/4,gl.RGBA,gl.FLOAT,nodeData);
    bind(5,piles);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,T.FW,T.FH,gl.RED,gl.FLOAT,life.height);
    if(shed){
      gl.bindBuffer(gl.ARRAY_BUFFER,goneBuffer);
      gl.bufferData(gl.ARRAY_BUFFER,gone,gl.DYNAMIC_DRAW);
      shed=false;
    }
    const fallen=life.pack();
    gl.bindBuffer(gl.ARRAY_BUFFER,litterBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,life.out.byteLength,gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,life.out,0,fallen*8);
    for(const [unit,tex] of [[3,null],[4,null],[9,null],[10,null],[13,null],[7,surface[0]],[8,surface[1]],[11,skyMap],[12,skyLight],[14,hillShade],[15,grain]])bind(unit,tex);

    // 2 Tree shadow
    gl.enable(gl.DEPTH_TEST);
    into(treeShadeFrame,SHADE,SHADE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const drawBark=()=>{gl.bindVertexArray(barkVao);gl.drawElements(gl.TRIANGLES,tree.faces.length,gl.UNSIGNED_INT,0);};
    const drawLeaves=n=>{gl.bindVertexArray(leafVao);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n);};
    const drawMesh=m=>{gl.bindVertexArray(m.vao);gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_INT,0);};
    if(tune.shadows>0){
      shared(barkShade);
      drawBark();
      shared(leafShade);
      drawLeaves(Math.min(shown,220000));
    }
    bind(13,treeShade);

    const growing=F.TREES*tune.woods;
    function drawWoods(mirrored){
      shared(treeProgram,mirrored,mirrored?WIDER:1);
      for(const kinds of woods){
        const m=kinds[mirrored?1:0];
        // Trees are listed in planting order, so count how many are wanted.
        let lo=0,hi=m.order.length;
        while(lo<hi){const mid=lo+hi>>1;if(m.order[mid]<growing)lo=mid+1;else hi=mid;}
        if(!lo)continue;
        treeProgram.i("species",m.species);
        gl.bindVertexArray(m.vao);
        gl.drawElementsInstanced(gl.TRIANGLES,m.count,gl.UNSIGNED_INT,0,lo);
      }
    }

    // 4 Mirrored world
    if(tune.planar>0&&tune.reflect>0){
      into(upsideFrame,uw,uh);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      // The mirrored sky is the sky seen along each reflected ray.
      shared(heavenProgram,0,WIDER);
      full();
      gl.enable(gl.DEPTH_TEST);
      shared(barkProgram,1,WIDER);
      drawBark();
      shared(leafProgram,1,WIDER);
      drawLeaves(Math.min(shown,Math.round(T.BASE_LEAVES*.8/5)*5));
      shared(groundProgram,1,WIDER);
      drawMesh(ground);
      drawWoods(1);
      shared(mountainProgram,1,WIDER);
      drawMesh(range);
    }

    // 5 World
    into(world,w,h);
    gl.clearBufferfv(gl.COLOR,0,[0,0,0,1]);
    gl.clearBufferfv(gl.COLOR,1,[0,0,0,0]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    shared(barkProgram);
    drawBark();
    shared(leafProgram);
    drawLeaves(shown);
    shared(litterProgram);
    gl.bindVertexArray(litterVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,fallen);
    shared(meadowProgram);
    gl.bindVertexArray(meadow);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,MEADOW);
    shared(groundProgram);
    drawMesh(ground);
    drawWoods(0);
    shared(lakeProgram);
    lakeProgram.f("stand",...eye);
    drawMesh(lake);
    shared(mountainProgram);
    drawMesh(range);
    gl.disable(gl.DEPTH_TEST);

    // 6 Air and reflections
    bind(3,colorTexture);bind(4,mirrorTexture);bind(9,depthTexture);
    into(airFrame,aw,ah);
    shared(airProgram);
    full();
    into(tracedFrame,tw,th);
    // Late passes no longer need the leaf piles or branch nodes, so those units are reused.
    bind(5,upside);
    shared(traceProgram);
    traceProgram.i("upsideDown",5);traceProgram.f("planar",tune.planar);
    full();

    // 7 Join
    into(target,w,h);
    bind(10,traced);bind(6,air);
    shared(joinProgram);
    joinProgram.i("fogged",6);
    joinProgram.f("gain",tune.reflect);joinProgram.f("exposed",exposed);joinProgram.f("colorful",view.colors?1:0);
    joinProgram.f("warmth",clamp(golden*tune.golden*.85,0,2.4));
    const cell=Math.max(3,Math.min(w,h)/215*view.density);
    joinProgram.f("cells",letters?Math.round(w/cell):0,letters?Math.round(h/(cell*1.32)):0);
    full();
    for(let unit=3;unit<16;unit++)bind(unit,null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  };
}
