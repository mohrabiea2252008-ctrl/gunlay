import { SPRITE } from './pool'
import { makePuffs, makeTile, SHEET, TILE } from './textures'

export interface Light { x: number; y: number; reach: number; power: number }
export interface Renderer {
  resize(width: number, height: number, dpr: number): void
  /** Draws `count` sprites. The canvas is cleared first. */
  draw(sprites: Float32Array, count: number, lights: readonly Light[]): void
  destroy(): void
}

const LIGHTS = 4

const VERT = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 box;
layout(location=2) in vec4 look;
layout(location=3) in vec4 tint;
layout(location=4) in vec4 more;
uniform vec2 size;
out vec2 p;
out vec2 at;
flat out vec4 vLook;
flat out vec4 vTint;
flat out vec4 vMore;
void main() {
  p = corner;
  float c = cos(look.x), s = sin(look.x);
  vec2 q = corner * box.zw;
  at = box.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  vLook = look; vTint = tint; vMore = more;
  gl_Position = vec4(at.x / size.x * 2. - 1., 1. - at.y / size.y * 2., 0., 1.);
}`

const FRAG = `#version 300 es
precision highp float;
in vec2 p;
in vec2 at;
flat in vec4 vLook;
flat in vec4 vTint;
flat in vec4 vMore;
uniform sampler2D puffs;
uniform sampler2D tile;
uniform vec4 lights[${LIGHTS}];
out vec4 color;

// Colour of burning powder gas from cool to white hot. No pure hues: it goes dull brown, amber, pale yellow, white.
vec3 burn(float t) {
  vec3 c = mix(vec3(.34, .25, .18), vec3(.80, .52, .29), smoothstep(.14, .36, t));
  c = mix(c, vec3(1., .84, .58), smoothstep(.32, .52, t));
  c = mix(c, vec3(1., .95, .80), smoothstep(.48, .70, t));
  return mix(c, vec3(1., .995, .965), smoothstep(.70, .90, t));
}

void main() {
  float kind = vTint.w, opacity = vLook.z, seed = vMore.y, age = vMore.z, heat = vMore.x;
  vec3 rgb; float a;

  if (kind < .5) { // smoke and dust
    float soft = vMore.w;
    vec2 stir = texture(tile, p * .16 + vec2(seed, seed * 7.3 - age * .22)).rg - .5;
    vec2 q = p + stir * (.34 + .5 * age);
    float outside = max(abs(q.x), abs(q.y));
    vec2 cell = vec2(mod(vLook.y, 2.), floor(vLook.y * .5));
    vec4 s = texture(puffs, (clamp(q * .5 + .5, .01, .99) + cell) * .5);
    float torn = texture(tile, p * .42 + vec2(seed * 3.1, seed + age * .15)).b - .5;
    float edge = vLook.w + torn * (.1 + .42 * age + .5 * min(heat, 1.)) * (1. - .55 * soft);
    float dens = s.r * step(outside, 1.);
    dens = mix(dens, clamp(1.05 - length(p + stir * .7), 0., 1.) * .95, soft);
    a = smoothstep(edge, edge + mix(.55, .8, age), dens);
    vec2 n = mix((s.gb - .5) * 2., p * .8, soft * .75);
    float c = cos(vLook.x), sn = sin(vLook.x);
    n = vec2(n.x * c - n.y * sn, n.x * sn + n.y * c);
    float relief = mix(.92, .45, age) * (1. - .6 * soft);
    vec3 normal = normalize(vec3(n * relief, .62));
    float sky = clamp(dot(normal, normalize(vec3(-.42, -.78, .46))) * .5 + .5, 0., 1.);
    sky = sky * sky * 1.25;
    rgb = vTint.rgb * mix(vec3(.47, .48, .51), vec3(1.10, 1.09, 1.06), clamp(sky, 0., 1.));
    // The flash lights the side of the smoke that faces it.
    for (int i = 0; i < ${LIGHTS}; i++) {
      vec2 to = lights[i].xy - at;
      float d = length(to) / max(lights[i].z, 1.);
      float facing = clamp(dot(normal.xy, to / max(length(to), 1.)) * .7 + .5, 0., 1.);
      rgb += vTint.rgb * vec3(1., .80, .52) * lights[i].w * facing / (1. + 7. * d * d);
    }
    // Gas still burning inside the cloud.
    float t = heat * (.36 + .72 * dens + torn * .55);
    rgb = mix(rgb, burn(t), smoothstep(.2, .52, t));
    a *= opacity;
  } else if (kind < 1.5) { // muzzle flash: a ragged tongue of gas from the left edge to the right
    float u = p.x * .5 + .5;
    float v = p.y;
    float shape = 1.7 * pow(max(u, 0.), .55) * pow(max(1. - u, 0.), .62);
    float n1 = texture(tile, vec2(u * .55 - age * .35, v * .26) + seed).r - .5;
    float n2 = texture(tile, vec2(u * 1.3 - age * .8, v * .7) + seed * 5.).b - .5;
    float body = shape * (.92 + n1 * .95 + n2 * .45) - abs(v + n1 * .35 * u);
    float d = smoothstep(0., .62, body);
    float t = heat * (.40 + .62 * d) + n2 * .22 * (1.2 - heat) - u * .16 * (1.1 - heat);
    rgb = burn(t);
    a = d * smoothstep(.22, .52, t) * (1. - age * age) * opacity;
  } else if (kind < 2.5) { // spark or tracer, head on the right
    float u = p.x * .5 + .5;
    float w = 1. - abs(p.y);
    a = w * w * pow(u, 1.6) * smoothstep(1., .93, u) * opacity;
    rgb = burn(heat * (.35 + .65 * u) * (.62 + .38 * w));
  } else if (kind < 3.5) { // thin ring
    float r = length(p);
    float band = .07;
    float broken = texture(tile, normalize(p + 1e-4) * .12 + seed).r;
    a = smoothstep(band, 0., abs(r - .9)) * mix(.35, 1., smoothstep(.2, .75, broken)) * opacity;
    rgb = vTint.rgb;
  } else if (kind < 4.5) { // soft light
    float r = length(p);
    a = pow(max(1. - r, 0.), 1.8) * opacity;
    rgb = vTint.rgb;
  } else { // scorch
    float n = texture(tile, p * .3 + seed).r - .5;
    float r = length(p) + n * .75;
    a = smoothstep(.85, .25, r) * opacity;
    rgb = vTint.rgb;
  }
  // Half a step of grain hides banding in thin smoke.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  a = clamp(a + grain / 255. * step(.002, a), 0., 1.);
  color = vec4(min(rgb, vec3(1.)) * a, a);
}`

/** Null when the browser has no fast WebGL2; the canvas is then still free for a 2D context. */
export function createGl(canvas: HTMLCanvasElement, capacity: number, onRestore: () => void): Renderer | null {
  const context = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true,
  })
  if (!context) return null
  const gl = context
  let program: WebGLProgram | null = null
  let vao: WebGLVertexArrayObject | null = null
  let buffers: WebGLBuffer[] = []
  let textures: WebGLTexture[] = []
  let uSize: WebGLUniformLocation | null = null
  let uLights: WebGLUniformLocation | null = null
  let width = 1
  let height = 1
  const lightData = new Float32Array(LIGHTS * 4)

  function texture(unit: number, size: number, pixels: Uint8Array, wrap: number) {
    const t = gl.createTexture()
    textures.push(t)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
  }

  let poll = 0
  let compiling: WebGLProgram | null = null

  /** Compiling takes the driver 0.1 to 3 s the first time. It happens beside the page, which stays responsive. */
  function setup() {
    const p = gl.createProgram()
    const beside = gl.getExtension('KHR_parallel_shader_compile')
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const shader = gl.createShader(type)
      if (!shader) return
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(p, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(p)
    compiling = p
    const wait = () => {
      if (beside && !gl.isContextLost() && !gl.getProgramParameter(p, beside.COMPLETION_STATUS_KHR)) poll = window.setTimeout(wait, 30)
      else finish(p)
    }
    wait()
  }

  function finish(p: WebGLProgram) {
    compiling = null
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error('fx shader:', gl.getProgramInfoLog(p))
      return
    }
    program = p
    gl.useProgram(p)
    uSize = gl.getUniformLocation(p, 'size')
    uLights = gl.getUniformLocation(p, 'lights')
    gl.uniform1i(gl.getUniformLocation(p, 'puffs'), 0)
    gl.uniform1i(gl.getUniformLocation(p, 'tile'), 1)
    textures = []
    texture(0, SHEET, makePuffs(), gl.CLAMP_TO_EDGE)
    texture(1, TILE, makeTile(), gl.REPEAT)

    vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const corners = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, corners)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const sprites = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, sprites)
    gl.bufferData(gl.ARRAY_BUFFER, capacity * SPRITE * 4, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i + 1)
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, SPRITE * 4, i * 16)
      gl.vertexAttribDivisor(i + 1, 1)
    }
    buffers = [corners, sprites]
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
    // One invisible sprite now, so the first shot does not stall on a cold pipeline.
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(SPRITE))
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1)
  }
  setup()

  const lost = (e: Event) => { e.preventDefault(); clearTimeout(poll); program = null }
  const restored = () => { setup(); onRestore() }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)

  return {
    resize(w, h, dpr) {
      width = w
      height = h
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
    },
    draw(sprites, count, lights) {
      if (!program) return
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!count) return
      lightData.fill(0)
      for (let i = 0; i < Math.min(LIGHTS, lights.length); i++) {
        const l = lights[i]!
        lightData.set([l.x, l.y, l.reach, l.power], i * 4)
      }
      gl.uniform2f(uSize, width, height)
      gl.uniform4fv(uLights, lightData)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sprites, 0, count * SPRITE)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
    },
    destroy() {
      clearTimeout(poll)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      // The context itself stays: a second createFx on the same canvas (React strict mode) gets it back.
      gl.clear(gl.COLOR_BUFFER_BIT)
      for (const t of textures) gl.deleteTexture(t)
      for (const b of buffers) gl.deleteBuffer(b)
      gl.deleteVertexArray(vao)
      gl.deleteProgram(program)
      gl.deleteProgram(compiling)
      program = null
    },
  }
}
