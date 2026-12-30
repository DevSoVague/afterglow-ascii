"use strict";
// Draws Silver Lake in three steps. The world goes into a color buffer and a reflection buffer
// (surface direction plus how mirror-like it is). Reflections are then traced through that
// picture. The last step spells the reflections in characters and joins everything.
function lakeTreeRenderer(gl){
  const T=silverLake;
  const N=256, PATCH=1150;
  if(!gl.getExtension("EXT_color_buffer_float"))throw Error("Silver Lake needs float render targets");
  function program(vertex,fragment,outputs){
    const p=gl.createProgram();
    for(const [type,body] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const s=gl.createShader(type);
      gl.shaderSource(s,"#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n"+body);
      gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(p,s);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    const places={};
    return {p,use(){gl.useProgram(p);},
      at(name){return name in places?places[name]:places[name]=gl.getUniformLocation(p,name);},
      f(name,...v){gl["uniform"+v.length+"f"](this.at(name),...v);},
      i(name,v){gl.uniform1i(this.at(name),v);}};
  }
  // Units 0–2 belong to the shared renderer.
  function bind(unit,tex){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);}
  function texture(unit,format,w,h,source,type,data,filter,wrap=gl.CLAMP_TO_EDGE){
    const tex=gl.createTexture();
    bind(unit,tex);
    gl.texImage2D(gl.TEXTURE_2D,0,format,w,h,0,source,type,data);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter===gl.NEAREST?gl.NEAREST:gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap);
    return tex;
  }
  function frame(textures,depth){
    const fbo=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    textures.forEach((t,i)=>gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0));
    if(depth)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
    gl.drawBuffers(textures.map((_,i)=>gl.COLOR_ATTACHMENT0+i));
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error("Silver Lake buffer is incomplete");
    return fbo;
  }
  const empty=gl.createVertexArray();
  const full=()=>{gl.bindVertexArray(empty);gl.drawArrays(gl.TRIANGLES,0,3);};
  const cover=`
    out vec2 uv;
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      uv=p;
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`;
  const light=T.lightGLSL.replace("ROWS",lettering.length);

  // ---------------------------------------------------------------- lake spectrum
  // JONSWAP energy with a cosine spread around the wind, scaled to a chosen mean slope.
  const spectrum=(()=>{
    const rnd=T.generator(90210), h=new Float32Array(N*N*2), data=new Float32Array(N*N*4);
    const g=880, peak=185, wp=Math.sqrt(g*2*Math.PI/peak), heading=Math.atan2(.42,1);
    let slope=0;
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){
      const kx=(i<N/2?i:i-N)*2*Math.PI/PATCH, kz=(j<N/2?j:j-N)*2*Math.PI/PATCH, k=Math.hypot(kx,kz);
      if(k<1e-6)continue;
      const w=Math.sqrt(g*k), s=w<=wp?.07:.09;
      const shape=Math.exp(-1.25*(wp/w)**4)*3.3**Math.exp(-((w-wp)**2)/(2*s*s*wp*wp))/w**5;
      const turn=Math.atan2(kz,kx)-heading, c=Math.cos(turn/2);
      const spread=c**6+.05;
      // S(w) becomes an energy per wave vector through dw/dk and the ring length.
      const energy=shape*spread*(g/(2*w))/k*Math.exp(-((k*5.5)**2));
      const r=Math.sqrt(-2*Math.log(1-rnd()*.999999)), a=2*Math.PI*rnd(), m=Math.sqrt(energy/2);
      h[(i+N*j)*2]=m*r*Math.cos(a);
      h[(i+N*j)*2+1]=m*r*Math.sin(a);
      slope+=2*m*m*r*r*k*k;
    }
    const scale=.062/Math.sqrt(slope);
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){
      const a=(i+N*j), b=((N-i)%N)+N*((N-j)%N);
      data[a*4]=h[a*2]*scale;data[a*4+1]=h[a*2+1]*scale;
      data[a*4+2]=h[b*2]*scale;data[a*4+3]=-h[b*2+1]*scale;
    }
    return texture(3,gl.RGBA32F,N,N,gl.RGBA,gl.FLOAT,data,gl.NEAREST);
  })();
  const wavePair=()=>{
    const t=[0,1].map(()=>texture(3,gl.RGBA32F,N,N,gl.RGBA,gl.FLOAT,null,gl.NEAREST));
    return {t,fbo:frame(t)};
  };
  const waveA=wavePair(), waveB=wavePair();
  const surface=[0,1].map(()=>texture(3,gl.RGBA16F,N,N,gl.RGBA,gl.HALF_FLOAT,null,gl.LINEAR_MIPMAP_LINEAR,gl.REPEAT));
  const surfaceFrame=frame(surface);
  // Advance every wave at its own speed, then pack eight real fields in four complex ones.
  const evolve=program(cover,`
    uniform sampler2D start;
    uniform float time;
    layout(location=0) out vec4 one;
    layout(location=1) out vec4 two;
    vec2 times(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
    vec2 i(vec2 a){return vec2(-a.y,a.x);}
    void main(){
      ivec2 c=ivec2(gl_FragCoord.xy);
      vec2 n=vec2(c);
      n-=step(${N/2}.,n)*${N}.;
      vec2 k=n*${(2*Math.PI/PATCH).toFixed(9)};
      float l=max(length(k),1e-6),w=sqrt(880.*l)*.62*time;
      vec4 h0=texelFetch(start,c,0);
      vec2 e=vec2(cos(w),sin(w));
      vec2 h=times(h0.xy,e)+times(h0.zw,vec2(e.x,-e.y));
      vec2 ih=i(h);
      vec2 dx=-ih*k.x/l,dz=-ih*k.y/l;
      one=vec4(h+i(dx),dz);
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
  function waves(time){
    gl.viewport(0,0,N,N);
    gl.disable(gl.DEPTH_TEST);
    evolve.use();
    bind(3,spectrum);
    evolve.i("start",3);
    evolve.f("time",time);
    gl.bindFramebuffer(gl.FRAMEBUFFER,waveA.fbo);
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
  // Two turned and scaled copies of the patch hide its repetition.
  const waveGLSL=`
    uniform sampler2D waveMove,waveSlope;
    uniform float waveGain,waveSize;
    const mat2 aslant=mat2(.7986,.6018,-.6018,.7986);
    vec3 waveOffset(vec2 p,float lod){
      vec2 q=p/(${PATCH}.*waveSize);
      vec3 a=textureLod(waveMove,q,lod).xyz,b=textureLod(waveMove,aslant*q*2.37+.31,lod).xyz;
      return (a*.86+b*.2)*waveGain*waveSize*vec3(-.9,1.,-.9);
    }
    vec3 waveFace(vec2 p,vec2 dx,vec2 dy){
      vec2 q=p/(${PATCH}.*waveSize);
      dx/=${PATCH}.*waveSize;dy/=${PATCH}.*waveSize;
      vec3 a=textureGrad(waveSlope,q,dx,dy).xyz,b=textureGrad(waveSlope,aslant*q*2.37+.31,aslant*dx*2.37,aslant*dy*2.37).xyz;
      return vec3((a.xy*.86+(b.xy*aslant)*.5)*waveGain,min(a.z,b.z));
    }`;
  const pileGLSL=`
    uniform sampler2D piles;
    uniform float mound;
    float pileAt(vec2 p){
      vec2 q=(p-vec2(${T.FX}.,${T.FZ}.))/vec2(${T.FW*T.CELL}.,${T.FH*T.CELL}.);
      if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return 0.;
      vec2 s=1./vec2(${T.FW}.,${T.FH}.);
      return .4*texture(piles,q).r+.15*(texture(piles,q+vec2(s.x,0.)).r+texture(piles,q-vec2(s.x,0.)).r
        +texture(piles,q+vec2(0.,s.y)).r+texture(piles,q-vec2(0.,s.y)).r);
    }`;

  // ---------------------------------------------------------------- world shaders
  const output=`
    layout(location=0) out vec4 result;
    layout(location=1) out vec4 mirror;`;
  const nodeGLSL=`
    uniform sampler2D nodes;
    void nodeAt(float index,out vec3 moved,out vec3 bend){
      int i=int(index+.5),w=textureSize(nodes,0).x;
      ivec2 c=ivec2(i%w,(i/w)*2);
      moved=texelFetch(nodes,c,0).xyz;
      bend=texelFetch(nodes,c+ivec2(0,1),0).xyz;
    }
    // Turning keeps lengths, unlike a plain cross product.
    vec3 bent(vec3 v,vec3 w){
      float a=length(w);
      if(a<1e-5)return v;
      vec3 k=w/a;
      return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.-cos(a));
    }`;
  const barkProgram=program(`
    layout(location=0) in float node;
    layout(location=1) in vec3 offset;
    layout(location=2) in vec3 normal;
    layout(location=3) in vec3 page;
    ${T.camera}${nodeGLSL}
    out vec3 n,eye;
    out vec3 sheet;
    out float up;
    void main(){
      vec3 moved,bend;
      nodeAt(node,moved,bend);
      vec3 p=moved+bent(offset,bend);
      vec3 q=toView(p);
      n=turn*bent(normal,bend);
      eye=vec3(-q.xy,eyeDistance-q.z);
      sheet=page;
      up=p.y;
      gl_Position=project(q);
    }`,`
    in vec3 n,eye,sheet;
    in float up;
    uniform mat3 turn;
    ${light}${output}
    void main(){
      vec3 m=normalize(n),v=normalize(eye),l=turn*sun;
      if(dot(m,v)<0.)m=-m;
      float diffuse=max(0.,dot(m,l)),rim=pow(1.-abs(dot(m,v)),3.);
      // The crown keeps the upper wood in its own shadow.
      float shadow=mix(.2,1.,smoothstep(20.,190.,up));
      vec3 color=vec3(.6,.57,.78)*sheet.z;
      vec3 lit=color*(.17+shadow*(1.02*diffuse+.42*rim*rimGain))+vec3(.9,.88,1.)*.13*shineGain*pow(max(0.,dot(m,normalize(v+l))),18.)*shadow;
      if(typeScale>0.){
        vec2 c=sheet.xy/typeScale,in_=fract(c);
        in_.y=1.-in_.y;
        float ink=letter(floor(c.x)+7.*floor(c.y),0.,in_,dFdx(c),dFdy(c));
        float far=smoothstep(.42,1.6,length(fwidth(c)));
        lit*=mix(.13,.34,far)*fill+1.12*inked(ink);
      }
      result=vec4(lit*haze(eye.z),1.);
      mirror=vec4(0.);
    }`);
  const leafProgram=program(`
    layout(location=0) in vec2 corner;
    layout(location=1) in float node;
    layout(location=2) in vec3 offset;
    layout(location=3) in vec3 along;
    layout(location=4) in vec3 across;
    layout(location=5) in vec3 look;
    layout(location=6) in float gone;
    uniform float clock,windTime,windGain,leafSize;
    ${T.camera}${nodeGLSL}${T.windGLSL}
    out vec3 tint;
    out vec2 inside;
    flat out float glyph;
    out float far;
    void main(){
      vec3 moved,bend;
      nodeAt(node,moved,bend);
      float size=look.x*leafSize,seed=look.z,phase=seed*6.283;
      // A shed leaf leaves a bud that opens again much later.
      float age=clock-gone;
      size*=age<0.?1.:max(1.-smoothstep(0.,.14,age),smoothstep(11.+seed*9.,19.+seed*9.,age));
      vec3 air=windAt(moved,windTime)*windGain;
      float force=length(air);
      // Leaves idle until a gust reaches them. Then each blade trembles on its stalk,
      // twisting more than it swings. Neighbours share the gust but not the rhythm.
      float lively=smoothstep(.05,.36,force);
      float beat=windTime*(4.6+3.8*fract(seed*13.7));
      float quick=sin(beat+phase)+.45*sin(beat*1.73+phase*3.1)+.3*sin(beat*.41+phase*5.);
      float twist=(.07+.62*lively)*quick;
      float swing=(.03+.2*lively)*sin(beat*.77+phase*2.)+dot(air,cross(along,across))*1.5;
      vec3 a=normalize(along*cos(swing)+cross(across,along)*sin(swing)+air*.55);
      vec3 b=normalize(across-a*dot(across,a));
      b=b*cos(twist)+cross(a,b)*sin(twist);
      a=bent(a,bend);b=bent(b,bend);
      vec3 p=moved+bent(offset,bend)*mix(1.,leafSize,.35)+a*size*.72;
      p+=(a*corner.y+b*corner.x*.92)*size;
      vec3 q=toView(p),n=cross(a,b);
      // Pale undersides flash as the leaves turn over.
      float face=abs(dot(n,vec3(-.4911,-.7661,.4125)));
      float flash=.62+.62*face+.34*lively*max(0.,sin(twist*2.));
      tint=mix(vec3(.5,.5,.71),vec3(1.12,1.11,1.2),clamp(look.y*.9,0.,1.))*look.y*flash*1.12;
      inside=vec2(corner.x*.5+.5,.5-corner.y*.5);
      glyph=floor(seed*64.);
      vec4 clip=project(q);
      far=clip.w;
      gl_Position=size<.02?vec4(2.,2.,2.,1.):clip;
    }`,`
    in vec3 tint;
    in vec2 inside;
    flat in float glyph;
    in float far;
    ${light}${output}
    void main(){
      vec3 lit=tint;
      if(typeScale>0.){
        float ink=letter(glyph,1.,inside,dFdx(inside),dFdy(inside));
        if(ink<.2)discard;
        lit*=.1*fill+.5*inked(ink);
      }else if(length((inside-.5)*vec2(2.4,2.))>1.)discard;
      result=vec4(lit*haze(far),1.);
      mirror=vec4(0.);
    }`);
  const litterProgram=program(`
    layout(location=0) in vec2 corner;
    layout(location=1) in vec4 spot;
    layout(location=2) in vec4 form;
    uniform float leafSize;
    ${T.camera}${T.noiseGLSL}${pileGLSL}${waveGLSL}
    out vec3 tint;
    out vec2 inside;
    flat out float glyph;
    out float far;
    void main(){
      vec3 p=spot.xyz,up=vec3(0.,-1.,0.);
      float seed=form.y,size=form.z*leafSize,phase=seed*6.283;
      float bright=.8;
      if(form.w>-.5){
        // Resting leaves follow the mound below them.
        float h=pileAt(p.xz),e=8.;
        vec2 g=vec2(pileAt(p.xz+vec2(e,0.))-pileAt(p.xz-vec2(e,0.)),pileAt(p.xz+vec2(0.,e))-pileAt(p.xz-vec2(0.,e)))/(2.*e)*mound;
        p.y-=mound*min(form.w+1.5,h+1.5)+1.;
        up=normalize(vec3(-g.x,-1.,-g.y));
        bright=.36+.62*seed*seed;
      }else if(form.w<-1.5){
        float l=2.;
        vec3 o=waveOffset(p.xz,l);
        p+=vec3(o.x,-o.y-1.4,o.z);
        bright=.62;
      }
      // Two poses: tumbling in the air and lying at any angle on the ground.
      float s=form.x,yaw=phase*3.+s*.15;
      vec3 a0=vec3(cos(yaw),0.,sin(yaw)),b0=normalize(cross(a0,up));
      a0=cross(up,b0);
      vec3 axis=normalize(vec3(cos(phase*5.),.35*sin(phase*9.),sin(phase*5.)));
      vec3 b1=cross(axis,vec3(0.,1.,0.));
      b1=normalize(b1);
      vec3 c1=cross(axis,b1);
      b1=b1*cos(s)+c1*sin(s);
      vec3 a=normalize(mix(axis,a0,spot.w)+1e-4),b=mix(b1,b0,spot.w);
      b=normalize(b-a*dot(a,b)+1e-4);
      vec3 n=cross(a,b);
      // A fixed tilt lets low viewpoints see each letter.
      if(form.w>-1.5)b=normalize(b+up*.95*spot.w*(.25+seed)),p+=up*size*.35*spot.w;
      p+=(a*corner.y+b*corner.x*.92)*size;
      float face=abs(dot(n,vec3(-.4911,-.7661,.4125)));
      tint=mix(vec3(.66,.66,.86),vec3(1.12,1.11,1.18),seed)*bright*(.5+.72*face);
      inside=vec2(corner.x*.5+.5,.5-corner.y*.5);
      glyph=floor(seed*64.);
      vec4 clip=project(toView(p));
      far=clip.w;
      gl_Position=size<.02?vec4(2.,2.,2.,1.):clip;
    }`,`
    in vec3 tint;
    in vec2 inside;
    flat in float glyph;
    in float far;
    ${light}${output}
    void main(){
      vec3 lit=tint;
      if(typeScale>0.){
        float ink=letter(glyph,1.,inside,dFdx(inside),dFdy(inside));
        if(ink<.2)discard;
        lit*=.14*fill+.78*inked(ink);
      }else if(length((inside-.5)*vec2(2.4,2.))>1.)discard;
      result=vec4(lit*haze(far),1.);
      mirror=vec4(0.);
    }`);
  const groundProgram=program(`
    layout(location=0) in vec3 position;
    layout(location=1) in vec4 form;
    ${T.camera}${pileGLSL}
    out vec3 world,n;
    out float shore,pileUp,far;
    void main(){
      world=position;
      pileUp=pileAt(position.xz);
      float e=9.;
      vec2 g=vec2(pileAt(position.xz+vec2(e,0.))-pileAt(position.xz-vec2(e,0.)),
        pileAt(position.xz+vec2(0.,e))-pileAt(position.xz-vec2(0.,e)))/(2.*e)*mound;
      n=normalize(form.xyz+vec3(-g.x,0.,-g.y));
      world.y-=max(0.,mound*pileUp-1.5);
      shore=form.w;
      vec4 clip=project(toView(world));
      far=clip.w;
      gl_Position=clip;
    }`,`
    in vec3 world,n;
    in float shore,pileUp,far;
    uniform mat3 turn;
    uniform float wet,windTime;
    uniform float mound;
    ${T.noiseGLSL}${light}${output}
    void main(){
      vec3 m=normalize(n);
      float diffuse=max(0.,dot(m,sun)),r=length(world.xz*vec2(1.,1.15));
      // The tree shades the bank around its foot.
      float open=mix(.42,1.,smoothstep(90.,560.,r))*exp(-max(0.,r-560.)/420.);
      float heap=smoothstep(3.,18.,pileUp*mound);
      vec3 color=mix(vec3(.17,.165,.26),vec3(.5,.5,.68),heap)*(.25+.9*diffuse)*open;
      vec2 q=world.xz+vec2(17.*sin(world.z*.013),13.*sin(world.x*.017));
      // Standing water collects in hollows and along the shore.
      float hollow=noise(q*.0105+4.7)*.62+noise(q*.027)*.38;
      float pool=smoothstep(.55,.66,hollow+.05*(wet-1.)+.09*exp(-max(shore,0.)/70.));
      float rim=exp(-max(shore,0.)/13.);
      float shine=clamp(max(pool*.94,rim*.8)*min(wet,1.),0.,1.)*(1.-smoothstep(.5,5.,pileUp*max(mound,.4)*.6))*smoothstep(1500.,700.,r);
      if(typeScale>0.){
        vec2 c=world.xz/vec2(6.4,9.6)/typeScale;
        vec2 dx=dFdx(c),dy=dFdy(c),cell=floor(c);
        float ink;
        if(heap<.5)ink=letter(cell.x+13.*cell.y,0.,fract(c),dx,dy);
        else{
          // Leaves inside the mound lie at every angle, some of them dark.
          vec2 c2=c*vec2(1.,1.3)+vec2(hash(vec2(floor(c.y*1.3),3.))*9.,0.);
          cell=floor(c2);
          float a=hash(cell)*6.283,s=sin(a),k=cos(a);
          vec2 in_=(mat2(k,s,-s,k)*(fract(c2)-.5-.2*(vec2(hash(cell+7.),hash(cell+3.))-.5)))*1.05+.5;
          ink=in_.x<0.||in_.y<0.||in_.x>1.||in_.y>1.?0.:letter(floor(hash(cell+1.7)*64.),1.,in_,dx,dy);
          ink*=.12+1.1*pow(hash(cell+5.3),2.);
        }
        float tiny=smoothstep(.5,1.7,length(fwidth(c)));
        color*=mix(.2,.62,tiny)*fill+(1.-tiny*.7)*inked(ink)*.8;
      }
      vec2 tremor=vec2(noise(world.xz*.09+windTime*.55)-.5,noise(world.zx*.09-windTime*.48)-.5)*.055
        +vec2(noise(world.xz*.031-windTime*.2)-.5,noise(world.zx*.031+windTime*.23)-.5)*.05;
      result=vec4(color*(1.-.8*shine)*haze(far),1.);
      mirror=vec4(tremor.x,-1.,tremor.y,shine);
    }`);
  const lakeProgram=program(`
    layout(location=0) in vec2 polar;
    uniform vec3 stand;
    ${T.camera}${waveGLSL}
    out vec2 place;
    out float far,rise;
    void main(){
      vec2 p=stand.xz+vec2(sin(polar.x),-cos(polar.x))*polar.y;
      place=p;
      vec3 o=waveOffset(p,clamp(log2(polar.y*.0042),0.,7.))*(1.-smoothstep(1500.,4200.,polar.y));
      rise=o.y;
      vec4 clip=project(toView(vec3(p.x+o.x,${T.WATER}.-o.y,p.y+o.z)));
      far=clip.w;
      gl_Position=clip;
    }`,`
    in vec2 place;
    in float far,rise;
    ${waveGLSL}${output}
    void main(){
      vec3 w=waveFace(place,dFdx(place),dFdy(place));
      float crest=smoothstep(2.,16.,rise)*.5+smoothstep(.86,.45,w.z);
      result=vec4(vec3(.007,.012,.028)+vec3(.016,.026,.05)*crest,1.);
      mirror=vec4(w.x,-1.,w.y,1.);
    }`);

  // ---------------------------------------------------------------- reflections
  const inverse=`
    uniform sampler2D scene,facing,distance_;
    uniform mat3 turn;
    uniform vec2 lens,lensShift;
    uniform float eyeDistance;
    float away(vec2 uv){return 40./(1.004-(2.*textureLod(distance_,uv,0.).r-1.));}
    vec3 viewRay(vec2 uv){return vec3((uv*2.-1.-lensShift)/lens,-1.);}`;
  const traceProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    ${inverse}${T.noiseGLSL}${T.skyGLSL}
    void main(){
      vec4 m=textureLod(facing,uv,0.);
      result=vec4(0.);
      if(m.w<.01)return;
      float d=away(uv);
      vec3 from=viewRay(uv)*d,v=normalize(from);
      vec3 n=turn*normalize(m.xyz);
      vec3 r=reflect(v,n);
      // A wave facing away would send the ray under water. Bend it back above the surface.
      vec3 up=turn*vec3(0.,-1.,0.);
      float low=dot(r,up);
      if(low<.015)r=normalize(r+up*(.03-low));
      float still=1.-smoothstep(200.,3600.,d)*.5;
      vec3 sky=skyGlow(transpose(turn)*r)+starField(transpose(turn)*r)*1.5*still;
      vec3 color=sky;
      // March in growing steps, then close in on the crossing.
      float jitter=hash(gl_FragCoord.xy)*.7+.3,reach=3.,gap=5.,last=0.,found=0.;
      for(int i=0;i<64;i++){
        reach+=gap*(i==0?jitter:1.);
        vec3 p=from+r*reach;
        float w=-p.z;
        if(w<30.)break;
        vec2 at=(p.xy*lens/w+lensShift)*.5+.5;
        if(at.x<0.||at.x>1.||at.y<0.||at.y>1.)break;
        float behind=w-away(at);
        if(behind>0.&&behind<min(gap*2.2+30.,5.+reach*.2)&&textureLod(facing,at,0.).w<.5){
          float a=last,b=reach;
          for(int k=0;k<5;k++){
            float c=(a+b)*.5;
            vec3 q=from+r*c;
            vec2 s=(q.xy*lens/-q.z+lensShift)*.5+.5;
            if(-q.z-away(s)>0.)b=c;else a=c;
          }
          vec3 q=from+r*b;
          vec2 s=(q.xy*lens/-q.z+lensShift)*.5+.5;
          vec2 edge=smoothstep(vec2(0.),vec2(.05),s)*smoothstep(vec2(1.),vec2(.95),s);
          found=edge.x*edge.y;
          // Four taps keep single letters from flickering in the water.
          vec2 e=1.2/vec2(textureSize(scene,0));
          vec3 hit=.25*(textureLod(scene,s+e,0.).rgb+textureLod(scene,s-e,0.).rgb
            +textureLod(scene,s+vec2(e.x,-e.y),0.).rgb+textureLod(scene,s-vec2(e.x,-e.y),0.).rgb);
          color=mix(sky,hit*1.6,found);
          break;
        }
        last=reach;
        gap=min(gap*1.055,42.);
      }
      float facingUs=clamp(dot(-v,n),0.,1.);
      float bounce=mix(.42,1.,pow(1.-facingUs,2.));
      // A cool light low over the lake catches the steeper wave faces.
      vec3 glint=turn*normalize(vec3(.62,-.2,-.76));
      color+=vec3(.55,.62,1.)*.34*pow(max(0.,dot(r,glint)),260.)*(1.-found);
      result=vec4(color*bounce,1.)*m.w;
    }`);
  const joinProgram=program(cover,`
    in vec2 uv;
    out vec4 result;
    ${inverse}${T.noiseGLSL}${T.skyGLSL}
    uniform sampler2D reflections,font;
    uniform vec2 cells;
    uniform float inkGain,fill,gain;
    void main(){
      vec4 base=textureLod(scene,uv,0.);
      vec3 color=base.rgb;
      float depth=textureLod(distance_,uv,0.).r;
      if(depth>=1.){
        vec3 dir=normalize(transpose(turn)*viewRay(uv));
        color=skyGlow(dir)+starField(dir);
      }
      float amount=textureLod(facing,uv,0.).w;
      if(amount>.01){
        vec3 smooth_=textureLod(reflections,uv,0.).rgb;
        if(cells.x<1.)color+=smooth_*gain*1.25;
        else{
          vec2 cell=floor(uv*cells),center=(cell+.5)/cells;
          vec4 seen=textureLod(reflections,center,0.);
          vec3 light=seen.rgb/max(seen.a,.05)*gain;
          float value=max(light.r,max(light.g,light.b));
          float id=clamp(floor(20.*pow(min(1.,value*1.35),.56)+(hash(cell)-.5)*2.2+.5),0.,20.);
          vec2 in_=fract(uv*cells);
          float mask=texture(font,vec2((id+in_.x)/27.,in_.y)).a;
          float ink=inkGain<0.?-inkGain*(1.-mask):inkGain*mask;
          color+=amount*light*(.1*fill+1.35*ink)+smooth_*gain*.42;
        }
      }
      result=vec4(color,1.);
    }`);

  // ---------------------------------------------------------------- buffers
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
  gl.bindVertexArray(null);
  const corners=buffer(new Float32Array([-1,-1,1,-1,-1,1,1,1]));
  const ground=(()=>{
    // Fine squares under the tree widen toward the dark far bank.
    const W=230,H=170, v=[],f=[];
    for(let j=0;j<=H;j++)for(let i=0;i<=W;i++){
      const u=i/W*2-1, w=j/H*2-1;
      const x=u*760+Math.sign(u)*Math.max(0,Math.abs(u)-.55)**3*30000;
      const z=-40+w*520+(w<0?-(Math.max(0,-w-.6)**3)*9000:0);
      const e=4, y=T.land(x,z);
      const n=[(T.land(x+e,z)-T.land(x-e,z))/(2*e),-1,(T.land(x,z+e)-T.land(x,z-e))/(2*e)];
      const l=Math.hypot(...n);
      v.push(x,y,z,n[0]/l,n[1]/l,n[2]/l,T.inland(x,z));
      if(i<W&&j<H){const a=i+j*(W+1);f.push(a,a+1,a+W+1,a+1,a+W+2,a+W+1);}
    }
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    buffer(new Float32Array(v));
    attribute(0,3,7,0);
    attribute(1,4,7,3);
    buffer(new Uint32Array(f),gl.STATIC_DRAW,gl.ELEMENT_ARRAY_BUFFER);
    return {vao,count:f.length};
  })();
  const lake=(()=>{
    const R=210,A=420,v=[],f=[];
    for(let j=0;j<=R;j++)for(let i=0;i<=A;i++){
      v.push(i/A*2*Math.PI,120*Math.exp(j/R*4.4));
      if(i<A&&j<R){const a=i+j*(A+1);f.push(a,a+1,a+A+1,a+1,a+A+2,a+A+1);}
    }
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    buffer(new Float32Array(v));
    attribute(0,2,2,0);
    buffer(new Uint32Array(f),gl.STATIC_DRAW,gl.ELEMENT_ARRAY_BUFFER);
    return {vao,count:f.length};
  })();
  const life=T.litter();
  const litterVao=gl.createVertexArray();
  gl.bindVertexArray(litterVao);
  gl.bindBuffer(gl.ARRAY_BUFFER,corners);
  attribute(0,2,2,0);
  const litterBuffer=buffer(life.out.byteLength,gl.DYNAMIC_DRAW);
  attribute(1,4,8,0,1);
  attribute(2,4,8,4,1);
  const piles=texture(3,gl.R16F,T.FW,T.FH,gl.RED,gl.FLOAT,null,gl.LINEAR);

  const NW=256;
  let tree=null,seed=null,factor=0,nodeData,nodeTexture,barkVao,leafVao,goneBuffer,gone,shed=false;
  let turns,moved,treeBuffers=[];
  function plant(newSeed,newFactor){
    for(const b of treeBuffers)gl.deleteBuffer(b);
    if(nodeTexture){gl.deleteTexture(nodeTexture);gl.deleteVertexArray(barkVao);gl.deleteVertexArray(leafVao);}
    seed=newSeed;factor=newFactor;
    tree=T.grow(seed,factor);
    const n=tree.rest.length/3, rows=Math.ceil(n/NW);
    nodeData=new Float32Array(NW*rows*2*4);
    moved=Float64Array.from(tree.rest);
    turns=new Float64Array(n*3);
    nodeTexture=texture(3,gl.RGBA32F,NW,rows*2,gl.RGBA,gl.FLOAT,null,gl.NEAREST);
    barkVao=gl.createVertexArray();
    gl.bindVertexArray(barkVao);
    const bark=buffer(tree.bark);
    attribute(0,1,10,0);attribute(1,3,10,1);attribute(2,3,10,4);attribute(3,3,10,7);
    const faces=buffer(tree.faces,gl.STATIC_DRAW,gl.ELEMENT_ARRAY_BUFFER);
    leafVao=gl.createVertexArray();
    gl.bindVertexArray(leafVao);
    gl.bindBuffer(gl.ARRAY_BUFFER,corners);
    attribute(0,2,2,0);
    const leaves=buffer(tree.leaves), S=tree.stride;
    attribute(1,1,S,0,1);attribute(2,3,S,1,1);attribute(3,3,S,4,1);attribute(4,3,S,7,1);attribute(5,3,S,10,1);
    gone=new Float32Array(tree.count).fill(1e9);
    goneBuffer=buffer(gone,gl.DYNAMIC_DRAW);
    attribute(6,1,1,0,1);
    treeBuffers=[bark,faces,leaves,goneBuffer];
    gl.bindVertexArray(null);
    clock=0;
    for(let i=0;i<240;i++)sway(1/60,windTime-4+i/60,1);
  }

  // ---------------------------------------------------------------- motion
  let clock=0,windTime=20,lastTime=null,lastDraw=0,mound=0,debt=0,waveTime=0;
  // Each branch is a damped spring that leans with the air. It is carried by its parent,
  // then bends by itself, so a gust moves limbs slowly and twigs quickly.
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
          let nx=bx+ty*bz-tz*by,ny=by+tz*bx-tx*bz,nz=bz+tx*by-ty*bx;
          const keep=Math.sqrt((bx*bx+by*by+bz*bz)/(nx*nx+ny*ny+nz*nz));
          x+=nx*keep;y+=ny*keep;z+=nz*keep;
        }
        moved[n]=x;moved[n+1]=y;moved[n+2]=z;
        turns[n]=tx;turns[n+1]=ty;turns[n+2]=tz;
      }
    }
  }
  // Leaves let go where the air pulls hardest.
  function detach(dt,shown){
    let need=life.owe(150*tune.falling*dt);
    const S=tree.stride, L=tree.leaves, gain=tune.wind;
    for(let tries=need*60;need>0&&tries>0;tries--){
      const i=Math.floor(Math.random()*shown);
      if(clock-gone[i]>0&&clock-gone[i]<30)continue;
      const n=L[i*S]*3, a=T.wind(moved[n],moved[n+1],moved[n+2],windTime);
      if(tries>need*20&&Math.random()>(a[0]*a[0]+a[2]*a[2])*7*Math.min(1.4,.3+gain*gain))continue;
      const o=i*S;
      life.drop(moved[n]+L[o+1]+L[o+4]*L[o+10],moved[n+1]+L[o+2]+L[o+5]*L[o+10],moved[n+2]+L[o+3]+L[o+6]*L[o+10],L[o+10],L[o+12]);
      gone[i]=clock;
      shed=true;
      need--;
    }
  }
  function advance(t){
    const now=performance.now();
    let dt=lastTime===null?0:t-lastTime;
    // Restart clears the ground. Coming back from another image keeps it.
    if(lastTime!==null&&t<.1&&lastTime>t+.02&&tune.speed>0&&now-lastDraw<400){life.clear();life.scatter(900);gone.fill(1e9);shed=true;}
    if(Math.abs(dt)>1||now-lastDraw>400)dt=0;
    lastTime=t;
    lastDraw=now;
    const shown=Math.min(tree.count,Math.round(T.BASE_LEAVES*tune.leaves/5)*5);
    const n=Math.max(1,Math.ceil(Math.abs(dt)*90));
    if(dt)for(let i=0;i<n;i++){
      const h=Math.abs(dt)/n;
      // Playing backward turns the wind around while leaves keep falling.
      windTime+=dt/n;clock+=h;
      sway(h,windTime,tune.wind);
    }
    if(dt){
      const h=Math.abs(dt), steps=Math.max(1,Math.ceil(h*50));
      detach(h,shown);
      for(let i=0;i<steps;i++)life.step(h/steps,windTime,{wind:tune.wind,sweep:tune.groundWind,mound});
      waveTime+=dt;
    }
    const target=view.mounds?tune.pile:.07;
    mound+=(target-mound)*(1-Math.exp(-Math.max(Math.abs(dt),.016)*1.6));
    T.meter=life.resting.toLocaleString("en-US")+" leaves on the ground · "+Math.round(life.rates.fall)+" falling and "+Math.round(life.rates.clear)+" blown away per second";
    return shown;
  }

  // ---------------------------------------------------------------- frame
  let size="",colorTexture,mirrorTexture,depthTexture,world,traced,tracedFrame,tw,th;
  function resize(w,h){
    if(size===w+"x"+h)return;
    for(const t of [colorTexture,mirrorTexture,depthTexture,traced])if(t)gl.deleteTexture(t);
    for(const f of [world,tracedFrame])if(f)gl.deleteFramebuffer(f);
    size=w+"x"+h;
    colorTexture=texture(3,gl.RGBA8,w,h,gl.RGBA,gl.UNSIGNED_BYTE,null,gl.LINEAR);
    mirrorTexture=texture(3,gl.RGBA16F,w,h,gl.RGBA,gl.HALF_FLOAT,null,gl.NEAREST);
    depthTexture=texture(3,gl.DEPTH_COMPONENT24,w,h,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null,gl.NEAREST);
    world=frame([colorTexture,mirrorTexture],depthTexture);
    const small=Math.min(.5,900/Math.max(w,h));
    tw=Math.round(w*small);th=Math.round(h*small);
    traced=texture(3,gl.RGBA16F,tw,th,gl.RGBA,gl.HALF_FLOAT,null,gl.LINEAR);
    tracedFrame=frame([traced]);
  }
  return function draw(target,w,h,t,view){
    const wanted=tune.leaves<=1?1:tune.leaves<=2.5?2.5:5, wantedSeed=17+Math.round(tune.shape);
    if(!tree||seed!==wantedSeed||wanted>factor){
      const first=!tree;
      plant(wantedSeed,Math.max(wanted,tree?factor:1));
      if(first)life.scatter(900);
    }
    const shown=advance(t);
    resize(w,h);
    waves(waveTime+40);

    // Camera
    const yaw=view.turn+tune.drift*.075*Math.sin(t*.16)+view.mx*.13;
    const near=1180/view.zoom**.54, base=2.34*Math.min(w/1.04,h)*view.zoom**.46*.86*tune.scale;
    // Stay above the lake.
    const tilt=Math.max(-1.45,Math.min(170/near,-.012+view.pitch+tune.drift*.012*Math.cos(t*.19)+view.my*.05));
    const cx=Math.cos(yaw),sx=Math.sin(yaw),cy=Math.cos(tilt),sy=Math.sin(tilt);
    const rows=[[cx,0,-sx],[-sy*sx,cy,-sy*cx],[cy*sx,sy,cy*cx]];
    const matrix=new Float32Array([0,1,2].flatMap(c=>rows.map(r=>r[c])));
    const lens=[base/w,base/h], shift=[-view.mx*(view.zoom-1)*.37,.01-view.my*(view.zoom-1)*.37];
    const stand=T.PIVOT.map((v,i)=>v+rows[2][i]*near);
    const letters=view.surfaceType, typeScale=letters?view.density:0;
    function shared(p){
      p.use();
      gl.uniformMatrix3fv(p.at("turn"),false,matrix);
      p.f("lens",...lens);p.f("lensShift",...shift);p.f("eyeDistance",near);
      p.f("inkGain",tune.ink);p.f("fill",tune.fill);p.f("rimGain",tune.rim);p.f("shineGain",tune.shine);
      p.f("fog",tune.fog);p.f("typeScale",typeScale);p.i("letters",2);
      p.f("clock",clock);p.f("windTime",windTime);p.f("windGain",tune.wind);p.f("leafSize",tune.leafSize);
      p.f("mound",mound);p.i("piles",5);p.i("nodes",6);p.i("waveMove",7);p.i("waveSlope",8);
      p.f("waveGain",tune.waves);p.f("waveSize",tune.waveSize);p.f("wet",tune.puddles);
      p.f("starGain",tune.stars);p.f("starSize",tune.starSize);
    }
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
    bind(7,surface[0]);
    bind(8,surface[1]);
    if(shed){
      gl.bindBuffer(gl.ARRAY_BUFFER,goneBuffer);
      gl.bufferData(gl.ARRAY_BUFFER,gone,gl.DYNAMIC_DRAW);
      shed=false;
    }
    const fallen=life.pack();
    gl.bindBuffer(gl.ARRAY_BUFFER,litterBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,life.out.byteLength,gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,life.out,0,fallen*8);

    // World
    gl.bindFramebuffer(gl.FRAMEBUFFER,world);
    gl.viewport(0,0,w,h);
    gl.enable(gl.DEPTH_TEST);
    gl.clearBufferfv(gl.COLOR,0,[0,0,0,1]);
    gl.clearBufferfv(gl.COLOR,1,[0,0,0,0]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    shared(barkProgram);
    gl.bindVertexArray(barkVao);
    gl.drawElements(gl.TRIANGLES,tree.faces.length,gl.UNSIGNED_INT,0);
    shared(leafProgram);
    gl.bindVertexArray(leafVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,shown);
    shared(litterProgram);
    gl.bindVertexArray(litterVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,fallen);
    shared(groundProgram);
    gl.bindVertexArray(ground.vao);
    gl.drawElements(gl.TRIANGLES,ground.count,gl.UNSIGNED_INT,0);
    shared(lakeProgram);
    lakeProgram.f("stand",...stand);
    gl.bindVertexArray(lake.vao);
    gl.drawElements(gl.TRIANGLES,lake.count,gl.UNSIGNED_INT,0);
    gl.disable(gl.DEPTH_TEST);

    // Reflections
    bind(3,colorTexture);bind(4,mirrorTexture);bind(9,depthTexture);
    gl.bindFramebuffer(gl.FRAMEBUFFER,tracedFrame);
    gl.viewport(0,0,tw,th);
    shared(traceProgram);
    traceProgram.i("scene",3);traceProgram.i("facing",4);traceProgram.i("distance_",9);
    full();

    // Characters and sky
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.viewport(0,0,w,h);
    bind(10,traced);
    shared(joinProgram);
    joinProgram.i("scene",3);joinProgram.i("facing",4);joinProgram.i("distance_",9);
    joinProgram.i("reflections",10);joinProgram.i("font",1);
    joinProgram.f("gain",tune.reflect);
    const cell=Math.max(3,Math.min(w,h)/205*view.density);
    joinProgram.f("cells",letters?Math.round(w/cell):0,letters?Math.round(h/(cell*1.32)):0);
    full();
    // Leave nothing attached that the next frame draws into.
    for(const unit of [3,4,9,10])bind(unit,null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  };
}
