// The off-line print pass. All noise, including the cuts, is locked to film time.
import * as T from "../../src/vendor/three-r180.js";

const vertexShader = `
varying vec2 uv0;
void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const math = `
varying vec2 uv0;
uniform float t;
float hash(vec2 p) {
 vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
 q+=dot(q,q.yzx+19.19);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 id=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(id),hash(id+vec2(1,0)),f.x),
            mix(hash(id+vec2(0,1)),hash(id+vec2(1)),f.x),f.y);
}`;

// Rotating cloud layers and luminous contour relief on the eclipsed moon.
const limb =
  math +
  `
uniform vec3 center;
uniform vec3 lightInk;
uniform vec3 darkInk;
float terrain(vec2 p){
 float h=0.;float a=.52;
 for(int i=0;i<6;i++){
   h+=noise(p)*a; p=mat2(1.69,1.24,-1.24,1.69)*p+17.2; a*=.54;
 }
 return h;
}
void main(){
 vec2 p=(vec2(uv0.x,1.-uv0.y)*vec2(1600.,900.)-center.xy)/center.z;
 float r=length(p), z=sqrt(max(0.,1.-r*r));
 if(r>1.)discard;
 vec3 n=vec3(p,z);
 vec2 st=vec2(atan(p.x,z)+t*.125,asin(p.y));
 float h=terrain(st*vec2(3.,5.)+vec2(1.4,4.8));
 float v=terrain(st*10.+.93*h);
 float land=smoothstep(.48,.51,h);
 float sun=dot(n,normalize(vec3(-.92,-.36,-.34+.1*sin(t))));
 float rim=pow(1.-z,3.);
 float sweep=sin(st.y*58.+st.x*24.+7.*h+2.*v+t);
 float contour=smoothstep(.82,.99,sweep);
 float core=pow(max(0.,-n.y*.7+n.x*.3+.18),3.);
 vec3 c=darkInk*(.15+.74*land+.34*v)+lightInk*(core+rim*.5);
 c+=lightInk*contour*(.37+.62*land)+lightInk*smoothstep(.95,1.,cos(h*103.))*.17;
 c+=lightInk*(.37+.57*land)*smoothstep(.3,.97,sun);
 gl_FragColor=vec4(c,1.);
}`;

const print =
  math +
  `
uniform sampler2D ink;
uniform float cut;
uniform vec2 pixel;
void main(){
 float frame=floor(t*30.+.01);
 vec2 uv=uv0;
 float row=floor(uv.y*112.);
 float rip=hash(vec2(row,frame));
 uv.x+=cut*step(.77,rip)*(rip-.88)*.81;
 uv.y+=cut*step(.91,hash(vec2(frame,row*.023)))*.004;
 vec3 c=texture2D(ink,uv).rgb;
 float shift=.00042+cut*.005;
 c.r=texture2D(ink,uv+vec2(shift,0.)).r;
 c.b=texture2D(ink,uv-vec2(shift,0.)).b;
 vec3 blur=vec3(0.);
 vec3 soft=vec3(0.);
 for(int i=0;i<10;i++){
   float a=float(i)*2.39996;
   vec2 d=vec2(cos(a),sin(a))*(.9+float(i)*.97)*pixel;
   vec3 s=texture2D(ink,uv+d*1.84).rgb; blur+=s*s;
   soft+=texture2D(ink,uv+d*.19).rgb;
 }
 c=mix(c,soft*.1,.48)+blur*.019;
 c=pow(c,vec3(1.05))*.958;
 if(uv.y<.047||uv.y>.953)c=vec3(.004);
 c=mix(c,1.-c,cut*step(.875,hash(vec2(frame,floor(uv.y*21.))))*.75);
 c*=.97+.03*cos(uv.y*900.*2.43);
 c+=(hash(gl_FragCoord.xy+mod(frame,7.))-.5)*.037;
 c*=1.018-.27*dot(uv-.5,uv-.5);
 gl_FragColor=vec4(c,1.);
}`;

export function createOptics(renderer, plate) {
  const ink = new T.CanvasTexture(plate);
  ink.minFilter = T.LinearFilter;
  ink.generateMipmaps = false;
  const uniforms = {
    t: { value: 0 },
    cut: { value: 0 },
    ink: { value: ink },
    pixel: { value: new T.Vector2(1 / 1600, 1 / 900) },
    center: { value: new T.Vector3() },
    lightInk: { value: new T.Color() },
    darkInk: { value: new T.Color() },
  };
  const shader = (fragmentShader) =>
    new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms });
  const moon = shader(limb),
    finish = shader(print),
    cam = new T.Camera();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), moon);
  quad.frustumCulled = false;
  return {
    moon(ctx, x, y, r, t, light, dark) {
      uniforms.center.value.set(x, y, r);
      uniforms.t.value = t;
      uniforms.lightInk.value.set(light).convertLinearToSRGB();
      uniforms.darkInk.value.set(dark).convertLinearToSRGB();
      quad.material = moon;
      renderer.render(quad, cam);
      ctx.drawImage(renderer.domElement, 0, 0, 1600, 900);
    },
    print(t, cut) {
      uniforms.t.value = t;
      uniforms.cut.value = cut;
      ink.needsUpdate = true;
      quad.material = finish;
      renderer.render(quad, cam);
    },
  };
}

// Two-ink engraving pass for the Longshot assembly.
export function engraving() {
  const mat = new T.MeshNormalMaterial({ side: T.DoubleSide });
  const ink = new T.Color(),
    rim = new T.Color();
  mat.inks = (a, b) => {
    ink.set(a).convertLinearToSRGB();
    rim.set(b).convertLinearToSRGB();
  };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ink: { value: ink }, rim: { value: rim } });
    s.fragmentShader =
      "uniform vec3 ink, rim;\n" +
      s.fragmentShader.replace(
        "gl_FragColor = vec4( packNormalToRGB( normal ), diffuseColor.a );",
        `
      float key=dot(normal,normalize(vec3(-.71,.59,.36)));
      float fres=pow(1.-abs(normal.z),2.2);
      float hatch=smoothstep(.77,.98,sin(.69*gl_FragCoord.x+.18*gl_FragCoord.y));
      float bands=.09+.13*smoothstep(-.2,.18,key)+.41*smoothstep(.47,.5,key)+.32*smoothstep(.8,.83,key);
      vec3 rgb=vec3(.014,.008,.03)+ink*(bands*(.26+.74*hatch)+fres*.71);
      rgb+=rim*(smoothstep(.87,1.,key)*.83+.62*fres);
      gl_FragColor=vec4(rgb,1.);`,
      );
  };
  return mat;
}
