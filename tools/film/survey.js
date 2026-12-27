// Survey pass. A floating line at the construction front is followed by solid
// floor plates. Depth discontinuities provide the ink outlines at every scale.
import * as T from "../../src/vendor/three-r180.js";
export function createSurvey(renderer, city, camera, ctx) {
  const target = new T.WebGLRenderTarget(
    renderer.domElement.width,
    renderer.domElement.height,
  );
  target.depthTexture = new T.DepthTexture(
    target.width,
    target.height,
    T.UnsignedIntType,
  );
  const U = {
    mode: { value: 0 },
    progress: { value: 0 },
    time: { value: 0 },
    tone: { value: new T.Color() },
    signal: { value: new T.Color() },
  };
  const material = new T.ShaderMaterial({
    uniforms: U,
    side: T.DoubleSide,
    vertexShader: `
      varying vec3 p,n;
      uniform float progress,mode;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        n=normalize(mat3(modelMatrix)*normal);
        vec3 q=p;
        if(mode==0.){
          float dist=length(p.xz-vec2(51.,30.));
          float e=smoothstep(-.12,.22,progress-dist*.0032);
          q.y*=.011+.989*e;
        }
        if(mode==1.){
          float w=1.-smoothstep(.1,1.,progress);
          q.y*=1.+.45*w;
        }
        if(mode==3.)q.y*=1.8;
        if(mode==8.)q.y*=1.1+1.5*progress;
        if(mode==6.)q.y*=1.+progress*.9;
        if(mode==7.)q.y*=1.3+.8*smoothstep(.28,1.,progress);
        gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);
      }`,
    fragmentShader: `
      varying vec3 p,n;
      uniform float mode,progress,time;
      uniform vec3 tone,signal;
      float band(float x,float width){
        return 1.-smoothstep(width,width+max(.001,fwidth(x)*.8),abs(fract(x+.5)-.5));
      }
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      void main(){
        vec3 N=normalize(n);
        bool below=(mode==4.||mode==5.||mode==8.);
        if(below ? p.y>0. : (p.y<.10 || p.y>85.))discard;
        float d=length(p.xz-vec2(51.,30.));
        vec3 dir=normalize(cameraPosition-p);
        float rim=pow(1.-abs(dot(N,dir)),5.);
        float key=abs(dot(N,normalize(vec3(-.45,.8,.35))));
        float screen=hash(floor(gl_FragCoord.xy));
        float stripe=band(p.y*.68,.009);
        float grid=max(band(p.x*.095,.002),band(p.z*.095,.002));
        float a=mix(stripe,grid,smoothstep(.72,.99,abs(N.y)));
        float component=hash(floor(p.xz*.17));
        float metal=pow(abs(dot(reflect(-dir,N),normalize(vec3(-.55,.51,.68)))),13.);
        float mask=.4+.6*step(.2,component);
        float v=(.035+.13*key+.23*rim+.29*a*mask+.06*screen);
        vec2 facade=vec2(p.x+p.z,p.y)*vec2(.71,1.13);
        float lines=band(facade.y*2.,.03);
        float panel=step(.23,fract(facade.x*.38))*step(.36,fract(facade.y*.25));
        float windows=step(.72,hash(floor(facade*vec2(.38,.25))));
        float wall=1.-abs(N.y);
        float front=500.;
        if(mode==0.){
          front=progress*337.-d-.95*p.y;
          if(front< -54.)discard;
          if(front< -2. && screen>.17)discard;
          v+=.21*key;
          if(p.y<1.)v=grid*.13+.01;
        }
        if(mode==1.){
          front=progress*90.-p.y+2.;
          if(front< -.4 && (screen>.02||d>13.))discard;
          if(d>34. || (d>17. && p.y>5.))discard;
          if(d>24.)v*=.6;
        }
        if(mode==2.){
          if(d>23.)discard;
          front=abs(p.y-68.+progress*41.)*13.;
          v=.05+.11*stripe+.065*key+.27*rim;
        }
        if(mode==3.){
          if(abs(p.x-51.)<6.&&p.y>1.&&p.z>32.)discard;
          if(p.z< -20.)discard;
          front=abs(p.z+progress*71.-95.)*5.;
          v+=.12*key+.6*band(p.z*.6,.03);
        }
        if(below){
          float dep=length(cameraPosition-p);
          front=abs(dep-38.*progress)*9.;
          v=.02+.16*key+.29*rim+.28*a+.025*screen;
          if(mode==5.) v*=1.-.5*smoothstep(.35,.89,progress);
          if(mode==8.){
            vec2 delta=p.xz-vec2(-72.7,-32.5);
            if(p.y> -3.-6.*progress || abs(dot(delta,vec2(.973,-.231)))>26.8 || abs(dot(delta,vec2(.231,.973)))>51.)discard;
            front=abs(p.y+3.+6.*progress)*13.;
            v+=.19*abs(N.y);
          }
        }
        if(mode==6.||mode==7.){
          if(p.y<1.2||d>174.)discard;
          float section=sin(p.y*2.28-progress*3.);
          if(section < -.74 && p.y>3.)discard;
          front=abs(p.y-progress*60.);
          v=(mode==6.? .65:.19)+.25*a+.26*key+.18*rim;
        }
        v+=wall*(.25*lines+.32*panel*windows);
        vec3 col=vec3(.007,.002,.009)+tone*v+signal*metal*.36;
        col+=signal*.26*wall*panel*windows*lines;
        if(mode==0.||mode==1.)col+=tone*band(p.y*1.3,.04)*.25;
        if(below)col+=signal*band(p.y*1.3,.04)*.11;
        if(mode==1. && front<-.4)col=tone*.36; else if(front<1.1)col=mix(col,signal,.97);
        else if(front<2.9)col+=tone*.64;
        if(mode==5.&&front<3.)col=signal*.45;
        if(mode==7.)col*=.4+.6*step(.42,screen);
        gl_FragColor=vec4(col,1.);
      }`,
  });
  city.traverse((o) => {
    if (!o.isMesh) return;
    o.visible = !o.name.startsWith("decor") && !o.name.includes("TREE");
    o.material = material;
    o.frustumCulled = false;
  });
  const edge = new T.ShaderMaterial({
    uniforms: {
      ...U,
      source: { value: target.texture },
      depthMap: { value: target.depthTexture },
      pixel: { value: new T.Vector2(1 / target.width, 1 / target.height) },
    },
    vertexShader:
      "varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
      varying vec2 coord;
      uniform sampler2D source,depthMap;
      uniform vec2 pixel;
      uniform float mode,time,progress;
      uniform vec3 tone,signal;
      float z(vec2 q){return .12/(1.00012-texture2D(depthMap,q).r);}
      void main(){
        vec2 q=coord;
        float d=z(q);
        vec4 col=texture2D(source,q);
        if(col.a<.5)discard;
        float dx=z(q+vec2(pixel.x,0.))+z(q-vec2(pixel.x,0.))-2.*d;
        float dy=z(q+vec2(0.,pixel.y))+z(q-vec2(0.,pixel.y))-2.*d;
        float contour=smoothstep(.0006,.009,max(dx,dy)/d);
        vec3 line=mix(tone,signal,mode==6.?0.:.22);
        vec3 c=col.rgb+line*contour*.84;
        if(mode==0.||mode==1.) c*=mix(.45,1.,smoothstep(.02,.4,progress));
        if(mode==3.||mode==4.||mode==5.)c+=tone*.62*smoothstep(18.,105.,d);
        if(mode==5.)c*=1.-.64*smoothstep(.49,.99,progress);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), edge);
  quad.frustumCulled = false;
  const cam = new T.Camera();
  return (mode, u, t, pos, look, fov, roll, x, y, tone, signal) => {
    U.mode.value = mode;
    U.progress.value = u;
    U.time.value = t;
    U.tone.value.set(tone).convertLinearToSRGB();
    U.signal.value.set(signal).convertLinearToSRGB();
    camera.position.set(...pos);
    camera.lookAt(...look);
    camera.rotateZ(roll);
    camera.fov = fov;
    camera.near = 0.12;
    camera.far = 1000;
    camera.setViewOffset(1600, 900, 800 - x, 450 - y, 1600, 900);
    camera.updateProjectionMatrix();
    renderer.setRenderTarget(target);
    renderer.render(city, camera);
    renderer.setRenderTarget(null);
    renderer.render(quad, cam);
    ctx.drawImage(renderer.domElement, 0, 0, 1600, 900);
    camera.near = 0.008;
    return (x, y, z) => {
      const v = new T.Vector3(x, y, z).project(camera);
      return [(1 + v.x) * 800, (1 - v.y) * 450];
    };
  };
}
