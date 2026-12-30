"use strict";
// A panoramic sky. Each sample along the sightline intersects a different
// height of the folded curtains. The reflected ray is perturbed by lake ripples.
function auroraRenderer(gl){
  const program=gl.createProgram();
  function compile(type,body){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,"#version 300 es\nprecision highp float;\n"+body);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  compile(gl.VERTEX_SHADER,`
    out vec2 screen;
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      screen=p*2.-1.;
      gl_Position=vec4(screen,0.,1.);
    }`);
  compile(gl.FRAGMENT_SHADER,`
    in vec2 screen;
    out vec4 pixel;
    uniform float aspect,phase,zoom,starGain,glow,ripples;
    uniform vec2 look;
    float hash(vec2 p){
      vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p){
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                 mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float ridge(float x){
      float r=0.,gain=.51;
      for(int i=0;i<7;i++){
        r+=gain*abs(2.*noise(vec2(x,31.3))-1.);
        x=x*2.09+5.23;
        gain*=.52;
      }
      return r;
    }
    vec3 stars(vec2 p,float frequency,float seed){
      vec2 q=p*frequency;
      vec2 i=floor(q);
      float h=hash(i+seed);
      vec2 d=fract(q)-.16-.68*vec2(hash(i+3.),hash(i+9.));
      float r=dot(d,d);
      float lum=(.65+.35*sin(phase*3.+h*850.))*pow(h,12.);
      return mix(vec3(.52,.71,1.),vec3(1.,.91,.78),hash(i))*lum*
             (1.7*exp(-r*380.)+.17*exp(-r*31.));
    }
    vec3 curtains(float x,float y){
      vec3 sum=vec3(0.);
      float t=phase;
      // Perspective fans the fibers away from a shared point on the horizon.
      float horizon=.15+.055*sin(t);
      float dx=x-horizon;
      for(int i=0;i<42;i++){
        float u=(float(i)+.5)/42.;
        float base=.005+.69*u*u;
        float height=y-base;
        if(height<-.025) break;
        float spread=.045+base*.57;
        float bend=sin(7.*u+t+.6*sin(3.*u-t))*.145+sin(u*18.-t)*.055;
        float left=horizon+base*(-1.18+.21*cos(t)+bend)+.024*sin(13.*base+t);
        float right=horizon+base*(.27+.46*sin(6.4*u+sin(t)*.8)+bend)+.07*sin(t+u*4.);
        float ray=x+height*(.21*dx+.044*sin(t+u*6.));
        vec2 distanceToSheet=(ray-vec2(left,right))/spread;
        vec2 density=exp(-distanceToSheet*distanceToSheet*5.5);
        float strand=ray/(.55+base)+.019*sin(19.*u+t);
        float detail=noise(vec2(strand*92.+sin(t)*4.,u*6.));
        float folds=.54+.46*sin(49.*strand+3.*sin(13.*strand+t)+t*2.+u*8.);
        float fibers=(.53+.73*folds)*(.66+.68*detail);
        float altitude=max(height,0.)/(.052+.47*base);
        float emission=smoothstep(-.017,.009,height)*
          (exp(-altitude*1.48)+.94*exp(-altitude*10.));
        vec3 green=mix(vec3(.23,1.,.56),vec3(.04,.70,.98),smoothstep(.05,1.35,altitude));
        vec3 violet=mix(vec3(.26,.43,1.),vec3(1.,.13,.56),
                        smoothstep(-.13,.36,dx+.21*sin(t-1.4)+.1*cos(u*6.)));
        vec3 radiance=density.x*green+density.y*violet;
        sum+=radiance*fibers*emission*(.061+.055*u);
      }
      // A narrow, fluted lower border sends fine rays up through the softer veil.
      float warp=.024*sin(13.*y+2.*t)+.013*sin(26.*y-t)+.005*sin(46.*y+t);
      float left=dx+y*(1.07+.18*cos(t))+.13*sin(6.*y+t)*y+warp;
      float right=dx-.07*sin(t)-.13*sin(y*7.+sin(t)*1.6)+warp*.58;
      float fiber=noise(vec2((x+.15*y)*118.+sin(t)*6.,y*2.));
      float stripe=.56+.44*sin(55.*x+6.*y+3.*sin(16.*x+t)+t*2.);
      float grain=.67+.46*fiber+.37*stripe;
      float greenEdge=exp(-abs(left)/(.015+.047*y));
      float purpleEdge=exp(-abs(right)/(.012+.046*y));
      float gap=dx+.38*y+.048*sin(5.*y+t);
      float rise=smoothstep(.025,.22,y);
      sum+=vec3(.28,1.,.66)*greenEdge*grain*.68*rise;
      sum+=mix(vec3(.29,.47,1.),vec3(1.,.22,.52),.5+.5*sin(t+y*4.))*purpleEdge*.66*rise;
      sum*=1.-.996*smoothstep(.19,.58,y)*exp(-pow(abs(gap)/(.029+.22*y),2.));
      sum*=.8+.21*fiber+.31*stripe;
      return 1.-exp(-sum*2.18*glow);
    }
    void main(){
      vec2 s=screen*.5/zoom;
      float x=atan(s.x*max(.96,aspect)*1.22)/1.22+look.x;
      float y=.355-s.y+look.y;
      float water=max(-y,0.);
      float shimmer=noise(vec2(x*38.+sin(phase),water*530.+phase*2.));
      if(water>0.){
        x+=.037*ripples*(shimmer-.5);
        y=water*max(.05,1.145+(shimmer-.5)*.93*ripples);
      }
      vec2 p=vec2(x,y);
      vec3 light=curtains(x,y);
      vec3 sky=(stars(p,33.,6.)*1.6+stars(p,79.,28.)*.96)*starGain;
      sky+=vec3(.018,.04,.076)*exp(-y*5.);
      float sunset=exp(-pow(abs(x+.32)*4.,2.));
      sky+=vec3(.97,.44,.16)*sunset*exp(-abs(y-.076)*24.);
      sky+=vec3(.05,.55,.31)*exp(-abs(y-.09+.11*x+.025*sin(14.*x+phase))*62.)*sunset;
      vec3 col=sky+light;
      for(int j=0;j<3;j++){
        float k=float(j);
        float q=x*(3.7+1.4*k)+18.*k;
        float profile=.009+.012*(2.-k)+(.039+.16*smoothstep(.1,.58,abs(x+.08)))*ridge(q);
        profile+=.105*smoothstep(.14,.4,x)*(.3+.7*ridge(q*.7));
        float below=profile-y;
        if(below>0.){
          float crags=ridge(q*3.+below*16.);
          float snow=smoothstep(.4,.83,crags+.19*noise(p*92.))*exp(-below*23.);
          col=vec3(.14,.25,.41)*(.22+.78*snow)*(.99-.34*k);
          col+=vec3(.32,.55,.88)*snow*.62;
          if(k>1.5)col*=.42;
        }
      }
      if(water>0.){
        float ripple=pow(shimmer,3.);
        col=col*(.18+1.42*ripple)+vec3(.08,.22,.39)*ripple;
        col*=exp(-water*6.);
      }
      pixel=vec4(col,1.);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  const loc=name=>gl.getUniformLocation(program,name);
  return (t,view)=>{
    gl.useProgram(program);
    gl.uniform1f(loc("phase"),t*Math.PI/8);
    gl.uniform1f(loc("aspect"),view.width/view.height);
    gl.uniform1f(loc("zoom"),view.zoom*tune.scale);
    gl.uniform1f(loc("starGain"),tune.stars);
    gl.uniform1f(loc("glow"),tune.aurora);
    gl.uniform1f(loc("ripples"),tune.ripples);
    gl.uniform2f(loc("look"),-.4*Math.sin(view.turn)-.086*view.mx,
                 .25*Math.sin(view.pitch)+.052*view.my);
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}
