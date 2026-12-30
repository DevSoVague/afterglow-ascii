"use strict";
// Render the scene into the ASCII pass's color texture, with a separate depth buffer.
function spaceRenderer(gl, texture) {
  const renderAurora=auroraRenderer(gl);
  let renderSilverLake, renderForest;
  materialAtlas(gl);
  const program=gl.createProgram();
  function compile(type,source){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,"#version 300 es\nprecision highp float;\n"+source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  compile(gl.VERTEX_SHADER,`
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 pigment;
    layout(location=3) in vec4 motion;
    layout(location=4) in vec4 typeLayout;
    layout(location=5) in vec4 timing;
    out vec4 surface;
    uniform vec2 angle, scale, offset;
    uniform float time, distanceToEye;
    uniform vec4 photoSize;
    uniform float relief;
    uniform int sceneId;
    uniform bool particles;
    uniform float pixelScale;
    uniform float wind, falling, depthScale, eyeBase, starSize, pointLimit;
    out float arrival;
    out vec3 color, n, eye;
    flat out float kind;
    mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
    // The gust front travels downwind. Each pass sweeps a different band of the crown.
    const vec2 downwind=vec2(.958,.287);
    const float interval=5.8;
    float crossing(vec3 anchor){
      return 2.6+dot(anchor.xz,downwind)/183.;
    }
    float reach(vec3 anchor,float pass){
      float center=-164.+121.*sin(pass*2.14+.5)+47.*sin(anchor.x*.009+pass);
      float height=(anchor.y-center)/131.;
      float depth=(anchor.z-173.*cos(pass*1.68))/295.;
      return exp(-height*height-depth*depth);
    }
    vec3 sway(vec3 anchor,float t,out float gust){
      float phase=t-crossing(anchor);
      float pass=floor(phase/interval+.5);
      float lag=phase-pass*interval;
      gust=reach(anchor,pass)*exp(-.82*lag*lag)*(1.-smoothstep(2.,2.9,abs(lag)));
      float flex=1.-smoothstep(-295.,377.,anchor.y);
      float wave=.65*t-dot(anchor.xz,downwind)*.004;
      float breath=5.+4.*sin(wave)+1.9*sin(1.31*t-anchor.x*.009+anchor.y*.006);
      float bend=flex*(breath+gust*17.)*wind;
      float curl=flex*wind*(2.4+3.*gust)*sin(wave*1.61+anchor.z*.008);
      vec2 travel=downwind*bend+vec2(-downwind.y,downwind.x)*curl;
      return vec3(travel.x,bend*(.07+.12*sin(anchor.x*.009))+.46*curl,travel.y);
    }
    float rustle(float t,float phase,float gust){
      return (.14+.52*gust)*(sin(t*1.72+phase)+.36*sin(t*3.1+phase*3.))*wind;
    }
    void moveLeaf(inout vec3 p){
      vec3 anchor=motion.yzw;
      vec3 local=p-anchor;
      float seed=fract(dot(floor(anchor),vec3(.1397,.3127,.0731)));
      float phase=seed*6.283;
      float gust;
      vec3 center=anchor+sway(anchor,time,gust);
      float flutter=sin(time*2.1+phase)+.43*sin(time*3.7+phase*3.);
      float turn=rustle(time,phase,gust);
      float shuffle=time*.26+gust*.92+phase;
      float shade=.58+.13*flutter+.19*gust;
      color*=shade;

      // Each leaf has one opportunity per four passes, only near a gust crest.
      float slot=mod(surface.w,4.);
      float first=crossing(anchor)+slot*interval+(fract(seed*17.)-.5)*1.38;
      float cycle=4.*interval;
      float repeatIndex=floor((time-first)/cycle);
      float age=time-first-repeatIndex*cycle;
      float pass=slot+4.*repeatIndex;
      float force=reach(anchor,pass);
      if(repeatIndex>=0. && seed<.19*force*falling*min(1.,abs(wind))){
        float release=time-age;
        float startGust;
        vec3 start=anchor+sway(anchor,release,startGust);
        float landing=373.+8.*fract(phase*7.);
        float duration=max(2.,(landing-start.y)/(57.+22.*fract(phase*13.))+.48);
        float flight=min(age,duration);
        float u=flight/duration;
        float airborne=sin(3.14159*u);
        float settle=smoothstep(.85,1.,u);
        // The gust gives a brief push, then drag brings drift down to the ambient breeze.
        float travel=(13.+6.*cos(phase))*flight+37.*startGust*(1.-exp(-flight*.91));
        float roll=phase+flight*2.42;
        float flutterSide=airborne*(11.*sin(roll)+6.*sin(roll*.51));
        vec2 drift=downwind*travel*wind+vec2(-downwind.y,downwind.x)*flutterSide;
        float drop=flight-.48*(1.-exp(-flight/.48));
        float descent=drop/(duration-.48*(1.-exp(-duration/.48)));
        vec3 fallen=vec3(start.x+drift.x,mix(start.y,landing,descent)+6.*airborne*sin(roll),start.z+drift.y);
        float returnToCrown=smoothstep(duration+4.,duration+6.,age);
        if(returnToCrown<1.){
          center=mix(center,fallen,smoothstep(0.,.48,flight));
          float free=smoothstep(0.,.75,flight);
          float initial=rustle(release,phase,startGust);
          turn=mix(turn,initial+flight*.93+.42*sin(roll),free);
          shuffle=mix(shuffle,release*.26+startGust*.92+phase+flight*.76,free);
          float size=1.-.31*settle;
          local*=size*(1.-returnToCrown);
          local.y*=mix(1.,.78+.22*cos(roll),free);
          vec3 glint=vec3(.58,.61,.72)*(.76+.24*sin(roll));
          color=mix(color,glint,free)*mix(1.,.26,settle)*(1.-returnToCrown);
        }else{
          local*=smoothstep(duration+6.,duration+8.,age);
        }
      }
      local.xy=rot(turn)*local.xy;
      local.xz=rot(.49*sin(turn*1.4))*local.xz;
      local.y*=1.-.8*smoothstep(354.,374.,center.y);
      surface.w+=shuffle;
      p=center+local;
    }
    void main(){
      vec3 p=position;
      surface=typeLayout;
      n=normal;
      kind=motion.x;
      color=pigment;
      arrival=1.;
      float size=motion.z;

      if(kind==10.||kind==11.){
        float z=p.z*relief;
        vec2 target=p.xy*photoSize.xy*(1.-z/eyeBase);
        float progress=time-normal.z*8.;
        float flight=smoothstep(0.,1.,progress/2.4);
        float loose=1.-flight;
        float phase=motion.y*6.283+time*.43;
        float radius=loose*(210.+460.*motion.z);
        vec2 spiral=rot(phase+loose*3.)*vec2(radius,radius*.27);
        p=vec3(target+spiral,z+loose*630.*(motion.w-.5));
        float fringe=normal.x*smoothstep(.79,1.,motion.z);
        float trail=fract(time*.19+motion.w);
        p+=fringe*vec3(57.*sin(phase+trail*5.),-154.*trail,100.*cos(phase))*sin(trail*3.14159);
        arrival=progress-.85*normal.y;
        float border=smoothstep(.405,.503,max(abs(position.x),abs(position.y)));
        p+=border*border*(motion.y-.5)*vec3(86.,135.,320.);
        color*=mix(.92+normal.x*.63,.18+motion.w*.52,border)+loose*.57;
        color*=smoothstep(0.,.45,arrival);
        size=photoSize.z*(.9+normal.x*.42-.53*loose-.32*border);
        if(kind==11.){
          float u=motion.z;
          float flow=time*.69+target.x*.012+target.y*.007;
          vec3 stream=vec3(62.*sin(flow+u*3.)+24.*sin(7.*u+flow),
                           -132.+50.*cos(flow+u*4.),82.*sin(flow+u));
          p=vec3(target,z)+stream*u*(.54+motion.w);
          color=mix(color,vec3(.74,.88,1.),.4)*(1.-u)*(.62+.35*sin(flow-9.*u));
          size=1.55;
          arrival=progress-2.3-u;
        }
        n=vec3(0.,0.,1.);
      }else if(kind==1. && sceneId==1){
        float gust;
        p+=sway(p,time,gust);
      }else if(kind==1.){
        float wind_=sin(time*1.17+p.z*.005)+.5*sin(time*.73+p.x*.009);
        wind_*=wind;
        p.x+=wind_*clamp((400.-p.y)/800.,0.,1.)*19.;
        p.z+=motion.y*sin(time*.85+motion.z)*7.*wind;
      }else if(kind==2.){
        mat2 spin=rot(time*motion.y);
        p.xy=spin*(p.xy-motion.zw)+motion.zw;
        n.xy=spin*n.xy;
        p.z+=(1.-smoothstep(3.,7.6,time))*position.z*2.;
      }else if(kind==3.){
        moveLeaf(p);
      }else if(kind==5.){

        p.xz=rot(time*motion.y)*p.xz;
        n.xz=rot(time*motion.y)*n.xz;
      }else if(kind==6.){
        color*=.32+.23*sin(time*2.+motion.y);
        size*=starSize;
      }else if(kind==7.){
        float growth=.09+.91*smoothstep(motion.y,3.9+motion.y,time);
        p=vec3(p.x*growth,mix(465.,p.y,growth),p.z*growth);
      }else if(kind==12.){
        vec3 center=motion.yzw;
        vec3 petal=p-center;
        float delay=4.7-center.y*.009+center.x*.003;
        float age=time-delay;
        float sizeFactor=smoothstep(-1.2,.15,age);
        float open=smoothstep(0.,2.9,age+.45*length(petal.xy)/130.);
        float wave=sin(time*1.4+center.x+.04*petal.x);
        petal.xy*=.19+.81*open+.025*open*wave;
        petal.z+=length(petal.xy)*(.72*(1.-open)+.045*wave);
        p=center+petal*sizeFactor;
        arrival=age+1.2;
        color*=.75+.35*open;
      }else if(kind==13.){
        arrival=time-motion.y;
        float growth=smoothstep(0.,1.4,arrival);
        p=mix(vec3(0.,312.,0.),p,growth);
      }
      if(sceneId==7 && kind!=6.){
        bool band=kind==0.;
        bool hand=kind==2. && motion.y!=0. && length(motion.zw)==0.;
        float start=band?8.:hand?7.:motion.y==0.?4.6:clamp((motion.w+80.)*.013,0.,3.8);
        float sweep=atan(position.y-motion.w,position.x-motion.z)/6.283+.5;
        arrival=time-start-1.75*sweep;
        float loose=1.-smoothstep(0.,3.3,time-start);
        float explode=1.-smoothstep(6.8,9.6,time);
        bool housing=kind==14.;
        p.z+=loose*(hand?156.:band?-240.:housing?-94.:108.);
        p.z+=explode*(hand?183.:housing?-185.:motion.y==0.?147.:-28.);
        p.y-=loose*(band?50.:78.);
        p.xy=rot(loose*.7)*p.xy;
        color*=1.+loose*.75;
        if(particles){
          float seed=fract(sin(float(gl_VertexID)*.413)*372.45);
          float scatter=clamp(.17-arrival*.62,0.,1.);
          float phase=seed*6.283+time*1.9;
          p.xy=rot(-scatter*.88)*p.xy+vec2(cos(phase),sin(phase))*scatter*(36.+106.*seed);
          p.z+=scatter*160.*sin(phase*5.);
          color*=1.24*(1.-smoothstep(.36,1.,scatter));
          arrival=min(arrival+1.25,.26-arrival);
          size=5.+4.*seed;
        }
      }
      if(kind>=20.){
        // Five impulses per second, with the balance reversing on each impulse.
        float beat=time*5.;
        float tick=(floor(beat)+smoothstep(0.,.44,fract(beat)))/5.;
        float balance=.85*sin(3.14159*beat);
        float turn=motion.y*tick;
        if(kind==21.)turn=balance;
        if(kind==24.){
          float u=timing.w;
          turn=balance*(1.-u);
          p.xy=motion.zw+(p.xy-motion.zw)*(1.+.12*balance*sin(3.14159*u));
        }
        if(kind==23.){
          float set=smoothstep(8.5,12.6,time);
          float minute=(10.+tick/60.)*6.283185/60.;
          turn=motion.y==0.?5.23599+minute/12.:motion.y==1.?minute:tick*6.283185/60.;
          if(motion.y<2.)turn+=mix(motion.y==0.?1.2:-2.3,0.,set);
          else turn+=3.14159;
          turn=-turn-3.14159;
        }
        p.xy=rot(-turn)*(p.xy-motion.zw)+motion.zw;
        n.xy=rot(-turn)*n.xy;
        float elapsed=time-timing.x;
        arrival=elapsed-timing.w*timing.y;
        float seat=smoothstep(7.55,10.65,time);
        p.z+=timing.z*(1.-seat);
        if(kind==25.)p.y+=sign(p.y)*116.*(1.-smoothstep(9.4,12.4,time));
        color*=1.03+.38*exp(-abs(arrival)*4.);
        if(kind==23. && motion.y==2.)color*=1.5;
        if(particles){
          // A short stream leads the engraving edge, converging on the next letter.
          float seed=fract(sin(float(gl_VertexID)*.413)*372.45);
          float lead=.5+.55*seed;
          float travel=clamp(-arrival/lead,0.,1.);
          float spiral=travel*(1.06+seed*.91);
          p.xy=motion.zw+rot(spiral)*(p.xy-motion.zw);
          p.z+=travel*(seed-.5)*111.;
          p.xy+=travel*vec2(44.*sin(seed*31.),95.+54.*cos(seed*21.));
          color*=.96*(1.-smoothstep(.25,1.,travel));
          if(seed>.31 || (kind==22. && surface.z==5.))arrival=-10.;
          arrival=min(arrival+lead,.05-arrival);
          size=3.4+seed*6.;
        }
      }
      if(sceneId==2 || sceneId==8){
        float pull=smoothstep(.9,5.8,time);
        p.xy+=vec2(87.,32.)*(1.-pull);
        p.z+=145.*(1.-pull);
        p.y+=128.*(1.-pull);
        if(kind==6.)color*=.32*smoothstep(10.,13.,time);
      }
      if(kind<10. ? kind!=6. : kind>11.){
        p.z*=depthScale;
        // Normals follow the inverse stretch. The fragment shader normalizes them.
        n.xy*=abs(depthScale)<.001?.001:depthScale;
      }
      mat2 yaw=rot(angle.x), pitch=rot(angle.y);
      p.xz=yaw*p.xz;
      p.yz=pitch*p.yz;
      n.xz=yaw*n.xz;
      n.yz=pitch*n.yz;
      eye=vec3(-p.xy,distanceToEye-p.z);
      float d=eye.z;
      gl_Position=vec4(p.xy*scale+offset*d,1.004*d-40.,d);
      gl_PointSize=(kind==10.||kind==11.)?clamp(size*eyeBase/max(1.,d),1.,pointLimit):size;
      if(particles)gl_PointSize=clamp(size*pixelScale*1180./d,3.,26.);
    }`);
  compile(gl.FRAGMENT_SHADER,`
    in vec3 color,n,eye;
    in vec4 surface;
    uniform highp int sceneId;
    uniform sampler2D letters;
    uniform float time;
    uniform bool particles;
    uniform float typeScale, inkGain, fill, shineGain, rimGain, fog, eyeShift;
    flat in float kind;
    in float arrival;
    out vec4 result;
    void main(){
      if(arrival<0.)discard;
      if((kind==10.||kind==11.) && length(gl_PointCoord-.5)>.5)discard;
      vec3 V=normalize(eye), N=normalize(n);
      if(dot(N,V)<0.)N=-N;
      vec3 L=normalize(vec3(-.57,-.82,.56));
      float diffuse=max(0.,dot(N,L));
      float rim=pow(1.-abs(dot(N,V)),3.);
      float shine=pow(max(0.,dot(N,normalize(V+L))),kind==2.?44.:kind>=20.?36.:16.);
      vec3 lit=color*(.24+.84*diffuse+.39*rim*rimGain)+vec3(1.,.83,.72)*shine*shineGain*(kind==2.?.85:kind>=20.?.52:.11);
      if((kind>=3. && kind<=6.)||(kind>=10.&&kind<=11.))lit=color;
      if(particles){
        vec2 letter=sceneId==7?vec2(surface.w,4.):vec2(surface.w+floor(surface.x)+floor(surface.y)*7.,5.);
        vec2 page=(letter+vec2(gl_PointCoord.x,1.-gl_PointCoord.y))/vec2(64.,8.);
        float alpha=textureLod(letters,page,1.5).a;
        if(alpha<.23)discard;
        lit=color*alpha;
      }else if(typeScale>0. && kind!=6.){
        vec2 coord=surface.xy/typeScale;
        if(kind>=20.)coord*=.76;
        vec2 tile=vec2(64.,8.);
        float column=floor(surface.w)+floor(coord.x)+7.*floor(coord.y);
        if(kind>=20.)column+=floor(3.*sin(floor(coord.x)*1.7+floor(coord.y)*2.3));
        vec2 page=(vec2(column,surface.z)+fract(coord))/tile;
        float ink=textureGrad(letters,page,dFdx(coord)*.7/tile,dFdy(coord)*.7/tile).a;
        if(kind==3.){
          float next=textureGrad(letters,page+vec2(1./64.,0.),dFdx(coord)*.7/tile,dFdy(coord)*.7/tile).a;
          ink=mix(ink,next,smoothstep(.5,.96,fract(surface.w)));
        }
        float coverage=smoothstep(.42,1.6,length(fwidth(coord)));
        float base=mix(.12,.26,coverage);
        if(surface.z==3.||surface.z==7.)base+=.16;
        if(surface.z==1. && ink<.14)discard;
        if(kind>=20.){
          // Keep the lettering attached to the metal while the shadows travel across it.
          vec2 cell=floor(coord);
          float seed=fract(sin(dot(cell+surface.w,vec2(23.17,61.81)))*4123.7);
          float flow=sin(cell.x*.31+cell.y*.14-time*1.1)
                    +.7*sin(cell.y*.51-cell.x*.16+time*.78);
          float level=seed+.24*flow+.14*sin(seed*17.+time*1.6);
          float visibility=smoothstep(.045,.34,level);
          base*=.19+.44*visibility;
          ink*=mix(.015,1.,visibility)*(.68+.39*smoothstep(.4,1.,level));
          if(kind==23. && color.r>color.g*1.6)base+=.68;
          if(kind==22. && surface.z==5. && color.r>1.5)base+=.62;
          lit*=smoothstep(0.,.14,arrival);
        }
        lit*=base*fill+2.*(inkGain<0.?-inkGain*(1.-ink):inkGain*ink);
      }
      result=vec4(lit*clamp(.9142-(eye.z-eyeShift-1180.)*.00031*fog,.34/max(1.,sqrt(abs(fog))),1.),1.);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  const uniform=name=>gl.getUniformLocation(program,name);
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer=gl.createBuffer(),indices=gl.createBuffer();
  const typeBuffer=gl.createBuffer(), timingBuffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
  for(let i=0;i<4;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,i===3?4:3,gl.FLOAT,false,52,i*12);
  }
  const target=gl.createFramebuffer(), depth=gl.createRenderbuffer();
  let lastScene=-1,count,starStart,width,height,lastCloud;
  return (scene,t,view)=>{
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    const mechanical=scene===8;
    const cloud=scene===6?photo.cloud:null;
    if(scene!==4 && scene<9 && (scene!==lastScene||cloud!==lastCloud)){
      const data=cloud||buildScene(scene);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,cloud?data.vertices:new Float32Array(data.vertices),gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(data.faces),gl.STATIC_DRAW);
      if(data.layout){
        gl.bindBuffer(gl.ARRAY_BUFFER,typeBuffer);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data.layout),gl.STATIC_DRAW);
        gl.enableVertexAttribArray(4);
        gl.vertexAttribPointer(4,4,gl.FLOAT,false,0,0);
      }else gl.disableVertexAttribArray(4);
      if(mechanical){
        gl.bindBuffer(gl.ARRAY_BUFFER,timingBuffer);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data.timing),gl.STATIC_DRAW);
        gl.enableVertexAttribArray(5);
        gl.vertexAttribPointer(5,4,gl.FLOAT,false,0,0);
      }else gl.disableVertexAttribArray(5);
      count=cloud?data.vertices.length/13:data.faces.length;
      lastCloud=cloud;
      starStart=data.starStart;
      lastScene=scene;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    const resolution=scene===4?Math.min(1,620*tune.detail/Math.min(view.width,view.height)):1;
    const w=Math.round(view.width*resolution),h=Math.round(view.height*resolution);
    if(width!==w||height!==h){
      width=w;
      height=h;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,width,height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    }
    gl.viewport(0,0,width,height);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    if(scene===9||scene===10){
      if(scene===9)(renderSilverLake??=lakeTreeRenderer(gl))(target,width,height,t,view);
      else (renderForest??=forestRenderer(gl))(target,width,height,t,view);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.generateMipmap(gl.TEXTURE_2D);
      return;
    }
    const focal=2*Math.min(width/1.04,height)*1.17;
    if(scene===4){
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(null);
      renderAurora(t,view);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.generateMipmap(gl.TEXTURE_2D);
      return;
    }
    // Deeper scenes move away from the camera while the lens keeps their size.
    const shift=Math.max(0,Math.abs(tune.depth)-1)*450;
    const near=1180/Math.pow(view.zoom,.54), range=near+shift;
    const watchScale=scene===7?1.05:2.1-1.12*smooth(.8,5.8,t)-.18*smooth(5.8,7.6,t)+.22*smooth(8,11,t);
    const lens=focal*Math.pow(view.zoom,.46)*(scene===1?.97:mechanical||scene===7?watchScale:1)*tune.scale*range/near;
    gl.uniform2f(uniform("scale"),lens/width,lens/height);
    gl.uniform1f(uniform("distanceToEye"),range);
    gl.uniform2f(uniform("offset"),-view.mx*(view.zoom-1)*.37,-view.my*(view.zoom-1)*.37);
    gl.uniform1f(uniform("time"),t);
    gl.uniform1i(uniform("sceneId"),scene);
    gl.uniform1i(uniform("particles"),0);
    gl.uniform1f(uniform("pixelScale"),lens/2360);
    gl.uniform1i(uniform("letters"),2);
    for(const [name,value] of [["wind",tune.wind],["falling",tune.falling],["depthScale",tune.depth],
      ["eyeBase",1180+shift],["eyeShift",shift],["starSize",tune.starSize*view.sharpness],["inkGain",tune.ink],
      ["fill",tune.fill],["shineGain",tune.shine],["rimGain",tune.rim],["fog",tune.fog],
      ["pointLimit",18*Math.max(1,tune.scale*tune.pointSize*tune.detail)]])gl.uniform1f(uniform(name),value);
    gl.uniform1f(uniform("typeScale"),view.surfaceType?view.density:0);
    if(cloud){
      const fit=.9*Math.min(width/cloud.width,height/cloud.height);
      const unit=fit*2360/focal;
      gl.uniform4f(uniform("photoSize"),cloud.width*unit,cloud.height*unit,fit*1.18*view.zoom**.46*tune.scale*tune.pointSize,0);
      gl.uniform1f(uniform("relief"),(photo.invert?-1:1)*tune.depth*420);
      gl.uniform2f(uniform("angle"),view.turn+tune.drift*.115*sin(t*.38)+view.mx*.13,
                   view.pitch+tune.drift*.045*cos(t*.47)+view.my*.085);
      gl.drawArrays(gl.POINTS,0,count);
    }else{
      const watchPitch=.84-.8*smooth(6.4,11.6,t);
      const watchYaw=.28-.28*smooth(2,10,t)+.09*tune.drift*sin(t*.38);
      gl.uniform2f(uniform("angle"),view.turn+(mechanical?watchYaw:tune.drift*(scene===1?.085*sin(t*.18):.35*sin(t*.32)))+view.mx*.19,
                   view.pitch+(scene===7?.88*(1.-smooth(5.6,11.,t)):0)+(mechanical?watchPitch:scene===1?.045+tune.drift*.025*cos(t*.21):tune.drift*.12*cos(t*.49))+view.my*.12);
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
      gl.drawArrays(gl.POINTS,starStart,Math.round(starCount*tune.stars));
      if((mechanical&&t<12.6||scene===7&&t<10.2)&&view.surfaceType){
        gl.uniform1i(uniform("particles"),1);
        gl.drawArrays(gl.POINTS,0,starStart);
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
}
