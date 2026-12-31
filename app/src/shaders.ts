import * as T from 'three'

export const vertex = `
 varying vec3 pos;
 void main(){
   pos=(modelMatrix*vec4(position,1.)).xyz;
   gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
 }
`
export function gridMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { origin: { value: new T.Vector2() }, pitch: { value: 5 }, strength: { value: 1 } },
    vertexShader: vertex
      .replace('varying vec3 pos;', 'varying vec3 pos; uniform vec2 origin;')
      .replace(
        'gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);',
        'gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);pos=vec3(position.xy*length(modelMatrix[0].xyz)+origin,0.);',
      ),
    fragmentShader: `
    varying vec3 pos;
    uniform float pitch;
    uniform float strength;
    float grid(vec2 uv) {
      vec2 a=abs(fract(uv-0.5)-0.5)/max(fwidth(uv),vec2(.00001));
      return 1.-smoothstep(0.,1.,min(a.x,a.y));
    }
    void main(){
      vec2 xy=pos.xy;
      vec2 axes=1.-smoothstep(vec2(0.),vec2(1.25),abs(xy)/max(fwidth(xy),vec2(.00001)));
      float fine=grid(xy/pitch);
      float major=grid(xy/(pitch*5.));
      vec3 col=vec3(.46,.53,.64);
      col=mix(col,vec3(.87,.38,.39),axes.y);
      col=mix(col,vec3(.16,.65,.51),axes.x);
      gl_FragColor=vec4(col,strength*max(max(fine*.103,major*.205),max(axes.x,axes.y)*.44));
    }`,
  })
}
export function shadowMaterial(w: number, h: number, r: number, level: number) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { b: { value: new T.Vector2(w / 2, h / 2) }, r: { value: r }, blur: { value: level } },
    vertexShader: `varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v;uniform vec2 b; uniform float r,blur;
    void main(){
      vec2 q=abs(v-vec2(.08,-.15)*blur)-b+r;
      float d=max(0.,min(max(q.x,q.y),0.)+length(max(q,0.))-r);
      gl_FragColor=vec4(.18,.24,.34, .15*exp(-d*d/(.86*blur*blur))+.19*exp(-d*d/(.027*blur*blur)));
    }`,
  })
}

export function surface(depth: T.DepthTexture, size: T.Vector2, color: string) {
  const col = new T.Color(color).convertLinearToSRGB()
  return new T.ShaderMaterial({
    uniforms: {
      albedo: { value: col },
      tDepth: { value: depth },
      resolution: { value: size },
      range: { value: 1 },
      ao: { value: 1 },
      ghost: { value: false },
      hoverPatch: { value: -1 },
      selectedPatch: { value: -1 },
    },
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    vertexShader: `
      attribute float sel,cavity,patchId;
      uniform float hoverPatch,selectedPatch;
      varying float selected,inside,preview;
      varying vec3 n;
      varying vec3 world;
      varying vec3 viewPos;
      void main(){
        n=normalMatrix*normal;
        world=normal;
        selected=patchId==selectedPatch?1.2:sel;
        preview=patchId==hoverPatch?1.:0.;
        inside=cavity;
        vec4 p=modelViewMatrix*vec4(position,1.);
        viewPos=p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying float selected,inside,preview;
      varying vec3 n,world,viewPos;
      uniform vec3 albedo;
      uniform bool ghost;
      uniform sampler2D tDepth;
      uniform vec2 resolution;
      uniform float range,ao;
      float occlusion(vec3 N){
        vec2 p=gl_FragCoord.xy;
        vec2 uv=p/resolution;
        float z=gl_FragCoord.z;
        float occ=0.;
        vec2 ray=vec2(.866,.5);
        float radius=ao;
        for (int i=1;i<=24;i++) {
          ray=mat2(-.7374,.6755,-.6755,-.7374)*ray;
          vec2 delta=ray*radius*(.035+.965*float(i)/24.);
          float dz=(z-texture2D(tDepth,uv+delta/resolution).x)*range;
          vec3 d=vec3(delta,dz);
          float l=length(d);
          occ+=max(0.,dot(N,d)/l-.13)*(1.-smoothstep(radius*.25,radius*1.5,l));
        }
        return min(.46,occ*.052);
      }
      void main(){
        vec3 N=normalize(n);
        vec3 w=normalize(world);
        float light=.72+.34*max(0.,w.z)+.19*max(0.,-w.z)+.21*dot(N,normalize(vec3(-.7,.6,.4)));
        float p=pow(max(0.,dot(N,normalize(vec3(-.65,.48,.64)))),12.);
        float rim=pow(max(0.,1.-abs(N.z)),3.);
        vec3 col=albedo*light+vec3(.13,.125,.115)*p+vec3(.068,.073,.09)*rim;
        col+=vec3(.045,.05,.055)*pow(max(0.,dot(N,normalize(vec3(.55,.5,.8)))),30.);
        col+=vec3(.07,.08,.09)*pow(max(0.,1.-abs(N.x+.56)),11.)*(1.-abs(w.z));
        col*=1.-inside*.17*(1.-abs(w.z));
        if(selected>1.5){
          float hatch=abs(fract((gl_FragCoord.x+gl_FragCoord.y)/14.)-.5);
          col=mix(vec3(.85,.47,.13),vec3(1.,.785,.45),smoothstep(.02,.135,hatch));
        }else if(selected< -1.5){
          col=mix(col,vec3(1.,.57,.12)*light+vec3(.08,.08,.045)*p,.84);
        }else if(selected<-.5){
          col=mix(col,vec3(.12,.43,.96)*light+vec3(.08,.08,.045)*p,.81);
        }else if(selected>1.1){
          col=mix(col,vec3(.075,.51,1.)*(.77+light*.23),.91);
        }else if(selected>.9)col=mix(col,vec3(.205,.475,1.),.78);
        else if(selected>.4)col=mix(col,vec3(.28,.52,1.),.42);
        if(preview>.5 && selected>=0. && selected<1.1)
          col=mix(col,vec3(.34,.79,1.)*(.85+.15*light),.46);
        col*=1.-occlusion(N);
        gl_FragColor=vec4(col,ghost?.34:1.);
      }`,
  })
}
