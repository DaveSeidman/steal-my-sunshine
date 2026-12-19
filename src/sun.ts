const vertex = `
attribute vec2 corner;
varying vec2 uv;
void main(){uv=corner;gl_Position=vec4(corner,0.,1.);}
`
const fragment = `
precision mediump float;
varying vec2 uv;
uniform float time;
uniform float squash;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*437.58);}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
void main(){
  vec2 p=uv*2.5*vec2(1./squash,squash);
  float r=length(p);
  float a=atan(p.y,p.x);
  float edge=1.+.025*sin(a*5.+time*2.)+.018*sin(a*9.-time*3.);
  float body=1.-smoothstep(edge-.035,edge+.025,r);
  float z=sqrt(max(0.,1.-min(1.,r*r)));
  vec2 flow=p*3.5+vec2(z*1.1,time*.42);
  float warp=noise(flow+vec2(time*.35,0.));
  float magma=noise(flow+warp*2.1)+.38*noise(flow*2.3-warp+time*.18)+.16*noise(flow*5.);
  float veins=smoothstep(.13,.72,abs(sin(magma*7.4+z)));
  vec3 lava=mix(vec3(.85,.17,.015),vec3(1.,.63,.11),veins);
  float highlight=pow(max(0.,dot(vec3(p,z),normalize(vec3(-.44,.48,.75)))),2.);
  lava=mix(lava,vec3(1.,.96,.67),.62*highlight+.20*smoothstep(.72,1.,r));
  float rays=.76+.24*noise(vec2(a*8.,r*5.-time*1.8));
  float halo=exp(-max(0.,r-edge)*4.4)*rays*.62*(1.-smoothstep(1.58,2.3,r));
  vec3 corona=mix(vec3(1.,.27,.03),vec3(1.,.70,.19),exp(-max(0.,r-edge)*3.8));
  gl_FragColor=vec4(mix(corona,lava,body),max(halo,body));
}
`

export function sunRenderer(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 160
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false, powerPreference: 'low-power' })
  if (!gl) {
    canvas.classList.add('sun-fallback')
    return { draw: (_time: number, _squash: number) => {}, webgl: false }
  }
  function shader(type: number, source: string) {
    const result = gl!.createShader(type)!
    gl!.shaderSource(result, source)
    gl!.compileShader(result)
    if (!gl!.getShaderParameter(result, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(result) ?? 'Shader compilation failed')
    return result
  }
  const program = gl.createProgram()!
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Shader linking failed')
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'corner')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  const timeUniform = gl.getUniformLocation(program, 'time')
  const squashUniform = gl.getUniformLocation(program, 'squash')
  return {
    webgl: true,
    draw(time: number, squash: number) {
      gl.uniform1f(timeUniform, time)
      gl.uniform1f(squashUniform, squash)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
  }
}
