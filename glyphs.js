"use strict";
function glyphRenderer(screen) {
  const gl = screen.getContext("webgl2", {alpha:false, antialias:false});
  if (!gl) throw Error("Enable WebGL 2 for live rendering");
  const glyphs = " .:;-+irsxvcoaeuZ8M#@|/-\\*";
  const atlas = document.createElement("canvas");
  atlas.width = glyphs.length*24;
  atlas.height = 32;
  const pen = atlas.getContext("2d");
  pen.font = "bold 29px Menlo, monospace";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillStyle = "#fff";
  [...glyphs].forEach((ch,i)=>pen.fillText(ch,24*i+12,16));
  const program = gl.createProgram();
  function shader(type,source) {
    const part = gl.createShader(type);
    gl.shaderSource(part,"#version 300 es\n"+source);
    gl.compileShader(part);
    if (!gl.getShaderParameter(part,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(part));
    gl.attachShader(program,part);
  }
  shader(gl.VERTEX_SHADER,`
    out vec2 uv;
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      uv=vec2(p.x,1.-p.y);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    uniform sampler2D art, font;
    uniform vec2 cells, pointer, aspect, viewport;
    uniform float strength, fade, wave;
    uniform vec3 effects;
    uniform float bloomLod, streakDensity, streakLength, streakAngle, inkGain, fill, sharpen, edges;
    uniform float exposure, contrast, saturation, hue, touch;
    uniform float sky, surfaceType;
    uniform vec2 epicenter;
    in vec2 uv;
    out vec4 pixel;
    float peak(vec3 c){return max(c.r,max(c.b,c.g));}
    vec3 sampleAt(vec2 p){return textureLod(art,p,0.).rgb;}
    void main(){
      vec2 cell=floor(uv*cells);
      vec2 p=(cell+.5)/cells;
      if(surfaceType>0.)p=uv;
      vec2 d=(p-pointer)*aspect;
      vec2 radial=(p-epicenter)*aspect;
      float r=length(radial);
      float ring=exp(-pow(abs(r-wave)*24.,2.))*max(0.,1.-wave*.7)*touch;
      float light=exp(-dot(d,d)*27.)*strength*touch;
      p-=.14*light*d+radial/max(r,.001)*ring*.035;
      vec2 h=.33/cells;
      vec3 a=sampleAt(p-h), b=sampleAt(p+h), c=sampleAt(p+vec2(h.x,-h.y)), e=sampleAt(p+vec2(-h.x,h.y));
      vec3 base=sampleAt(p);
      vec3 rgb=(a+b+c+e+base*2.)/6.;
      vec3 nearLight=textureLod(art,p,2.).rgb;
      rgb=max(rgb+.29*sharpen*(rgb-nearLight),rgb*(sharpen>1.?.68/sharpen:.68));
      if(wave<1.1){
        float sector=floor(atan(radial.y,radial.x)*34.);
        float speed=.35+.63*fract(sin(sector*75.73)*1917.);
        float spark=1.-smoothstep(.002,.012,abs(r-wave*speed));
        rgb+=touch*spark*vec3(1.,.76,.48)*(1.-smoothstep(.5,1.1,wave));
      }
      vec2 grad=vec2(peak(b+c)-peak(a+e),peak(b+e)-peak(a+c));
      float edge=length(grad)*edges;
      float value=peak(rgb);
      float variation=fract(dot(mod(cell,64.),vec2(.38197,.61803)))-.5;
      float id=clamp(floor(20.*pow(min(1.,value),.69)+variation*2.7*value+.5),0.,20.);
      if(edge>.28){
        id=abs(grad.x)>2.*abs(grad.y)?21.:abs(grad.y)>2.*abs(grad.x)?23.:grad.x*grad.y>0.?22.:24.;
        rgb=mix(rgb,max(max(a,b),max(c,e)),.56);
      }
      vec2 local=fract(uv*cells);
      float lod=clamp(log2(24.*cells.x/viewport.x)-.45,0.,2.6);
      float mask=textureLod(font,vec2((id+local.x)/${glyphs.length}.,local.y),lod).a;
      vec3 close=textureLod(art,p,max(0.,2.+bloomLod)).rgb;
      vec3 mid=textureLod(art,p,4.1+bloomLod).rgb;
      vec3 farLight=textureLod(art,p,5.8+bloomLod).rgb;
      vec3 haze=.24*close+.22*mid+.17*farLight;
      vec3 color=mix(rgb*(.16*fill+1.88*(inkGain<0.?-inkGain*(1.-mask):inkGain*mask)),sampleAt(uv)*.93,effects.z);
      if(surfaceType>0.)color=sampleAt(p)*1.08+max(rgb-base,0.)*.12+.6*(sharpen-1.)*(base-nearLight);
      float glow=mix(.36+.54*smoothstep(.14,.85,peak(nearLight)),.83,sky);
      color+=effects.x*haze*glow*(1.-.52*effects.z+surfaceType*.43);
      if(effects.y!=0. && sky<.5){
        vec3 streak=vec3(0.);
        // Density lowers the brightness at which a highlight starts to streak.
        float low=streakDensity<1.?1.-.28*streakDensity:.72/streakDensity;
        float high=low+.28;
        float taps=ceil(6.*max(1.,streakLength));
        vec2 along=vec2(cos(streakAngle),sin(streakAngle));
        along=vec2(along.x-.035*along.y,along.y+.035*along.x);
        for(int i=1;i<=int(taps);i++){
          float s=float(i)*6./taps;
          vec2 delta=s*s*.002*streakLength*along/aspect;
          vec3 left=textureLod(art,uv-delta,1.5).rgb;
          vec3 right=textureLod(art,uv+delta,1.5).rgb;
          streak+=(left*smoothstep(low,high,peak(left))+right*smoothstep(low,high,peak(right)))/s*6./taps;
        }
        color+=effects.y*streak*vec3(.055,.051,.071);
      }
      color*=max(0.,1.+light*.8+ring*1.9);
      color=(color*exposure-.18)*contrast+.18;
      color=mix(vec3(dot(color,vec3(.299,.587,.114))),color,saturation);
      if(hue!=0.){
        const vec3 axis=vec3(.57735);
        color=color*cos(hue)+cross(axis,color)*sin(hue)+axis*dot(axis,color)*(1.-cos(hue));
      }
      color=clamp(color,0.,.74)+.26*(1.-exp(-max(color-.74,0.)/.32));
      color+=vec3(.002,.003,.007);

      pixel=vec4(color*fade,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc = name=>gl.getUniformLocation(program,name);
  function texture(unit,name,source) {
    gl.activeTexture(gl.TEXTURE0+unit);
    const tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,source?gl.LINEAR:gl.LINEAR_MIPMAP_LINEAR);
    if(source){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    }
    gl.uniform1i(loc(name),unit);
    return tex;
  }
  texture(1,"font",atlas);
  const renderSpace=spaceRenderer(gl,texture(0,"art"));
  return (scene,t,view,mouse,fade)=>{
    const density=1/tune.density;
    view.surfaceType=(scene<4||scene===7||scene===8||scene===9||scene===10)&&!view.points;
    view.density=density;
    renderSpace(scene,t,view);
    gl.useProgram(program);
    gl.viewport(0,0,screen.width,screen.height);
    const w=screen.clientWidth, h=screen.clientHeight;
    // Characters smaller than 1.6 device pixels carry no detail.
    const pitch=Math.max(1.6*w/screen.width,Math.max(3.3*w/screen.width,Math.min(w,h)/(scene===6?245:204))*density);
    gl.uniform1f(loc("sky"),scene===4?1:0);
    gl.uniform1f(loc("surfaceType"),view.surfaceType?1:0);
    gl.uniform2f(loc("viewport"),screen.width,screen.height);
    gl.uniform3f(loc("effects"),view.bloom?tune.bloom:0,view.streak?tune.streak:0,view.points?1:0);
    for(const [name,value] of [["bloomLod",Math.log2(tune.bloomSize)],["streakDensity",tune.streakDensity],
      ["streakLength",tune.streakLength],["streakAngle",tune.streakAngle*PI/180],["inkGain",tune.ink],
      ["fill",tune.fill],["sharpen",tune.sharpen],["edges",tune.edges],["exposure",tune.exposure],
      ["contrast",tune.contrast],["saturation",tune.saturation],["hue",tune.hue*PI/180],
      ["touch",tune.pointer]])gl.uniform1f(loc(name),value);
    gl.uniform2f(loc("cells"),Math.round(w/pitch),Math.round(h/(pitch*1.32)));
    gl.uniform2f(loc("aspect"),w/Math.min(w,h),h/Math.min(w,h));
    gl.uniform2f(loc("pointer"),mouse.x,mouse.y);
    gl.uniform2f(loc("epicenter"),mouse.cx,mouse.cy);
    gl.uniform1f(loc("wave"),mouse.wave);
    gl.uniform1f(loc("strength"),mouse.strength);
    gl.uniform1f(loc("fade"),fade);

    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}
