import * as THREE from '../vendor/three.module.min.js';

function supportsHalfFloatFBO(renderer) {
  try {
    const gl = renderer.getContext();
    if (!renderer.capabilities.isWebGL2) {
      const ext = gl.getExtension('OES_texture_half_float');
      const cb = gl.getExtension('EXT_color_buffer_half_float');
      if (!ext || !cb) return false;
    } else {
      const cb = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
      if (!cb) return false;
    }
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(rt);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    renderer.setRenderTarget(null);
    rt.dispose();
    return status === gl.FRAMEBUFFER_COMPLETE;
  } catch {
    return false;
  }
}

export class PinballPostFX {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.useHDR = supportsHalfFloatFBO(renderer);
    const texType = this.useHDR ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.sceneRT = new THREE.WebGLRenderTarget(width, height, {
      type: texType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });

    const bw = Math.max(2, Math.floor(width * 0.5));
    const bh = Math.max(2, Math.floor(height * 0.5));
    this.bloomA = new THREE.WebGLRenderTarget(bw, bh, {
      type: texType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.bloomB = new THREE.WebGLRenderTarget(bw, bh, {
      type: texType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: this.useHDR ? 1.24 : 0.92 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uThreshold;
        varying vec2 vUv;
        void main() {
          vec3 col = texture2D(tDiffuse, vUv).rgb;
          float lum = max(max(col.r, col.g), col.b);
          float soft = smoothstep(uThreshold, uThreshold + 0.45, lum);
          gl_FragColor = vec4(col * soft, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / bw, 1 / bh) },
        uDir: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        uniform vec2 uDir;
        varying vec2 vUv;
        void main() {
          vec2 off = uTexel * uDir;
          vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
          sum += texture2D(tDiffuse, vUv + off * 1.38).rgb * 0.316216;
          sum += texture2D(tDiffuse, vUv - off * 1.38).rgb * 0.316216;
          sum += texture2D(tDiffuse, vUv + off * 3.23).rgb * 0.070270;
          sum += texture2D(tDiffuse, vUv - off * 3.23).rgb * 0.070270;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    // Cozy Vintage Toyshop Warm ACES Grade (Zero Cyberpunk!)
    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tBloom: { value: this.bloomA.texture },
        uBloomStrength: { value: this.useHDR ? 0.30 : 0.20 },
        uExposure: { value: 1.02 },
        uFever: { value: 0.0 },
        uFrost: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform float uBloomStrength;
        uniform float uExposure;
        uniform float uFever;
        uniform float uFrost;
        varying vec2 vUv;

        vec3 aces(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec3 col = texture2D(tScene, vUv).rgb;
          vec3 bloom = texture2D(tBloom, vUv).rgb;
          col += bloom * uBloomStrength;

          col *= uExposure;
          col = aces(col);
          col = pow(col, vec3(1.0 / 2.2));

          // Subtle warm candlelit toyshop tone
          col.r *= 1.03;
          col.g *= 1.01;
          col.b *= 0.965;

          vec2 d = vUv - 0.5;
          float dist = dot(d, d);
          float vig = smoothstep(0.76, 0.16, dist);
          col *= mix(0.74, 1.03, vig);

          // Golden Multiball Fever edge shimmer
          if (uFever > 0.01) {
            float edge = smoothstep(0.24, 0.65, dist);
            col = mix(col, vec3(1.0, 0.85, 0.45), edge * uFever * 0.24);
          }

          // Crisp frosty crystal rim during Giant Snowball powerup!
          if (uFrost > 0.01) {
            float edge = smoothstep(0.25, 0.64, dist);
            col = mix(col, vec3(0.78, 0.92, 1.0), edge * uFrost * 0.28);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.brightScene = new THREE.Scene();
    this.brightScene.add(new THREE.Mesh(quadGeo, this.brightMat));
    this.blurScene = new THREE.Scene();
    this.blurScene.add(new THREE.Mesh(quadGeo, this.blurMat));
    this.compScene = new THREE.Scene();
    this.compScene.add(new THREE.Mesh(quadGeo, this.compMat));
  }

  resize(w, h) {
    this.sceneRT.setSize(w, h);
    const bw = Math.max(2, Math.floor(w * 0.5));
    const bh = Math.max(2, Math.floor(h * 0.5));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
    this.blurMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
  }

  render(scene, camera, fever = 0, frost = 0, reduced = false) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);

    if (!reduced) {
      this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
      r.setRenderTarget(this.bloomA);
      r.render(this.brightScene, this.orthoCam);

      this.blurMat.uniforms.tDiffuse.value = this.bloomA.texture;
      this.blurMat.uniforms.uDir.value.set(1.2, 0);
      r.setRenderTarget(this.bloomB);
      r.render(this.blurScene, this.orthoCam);

      this.blurMat.uniforms.tDiffuse.value = this.bloomB.texture;
      this.blurMat.uniforms.uDir.value.set(0, 1.2);
      r.setRenderTarget(this.bloomA);
      r.render(this.blurScene, this.orthoCam);
    }

    this.compMat.uniforms.uBloomStrength.value = reduced ? 0.0 : (this.useHDR ? 0.30 : 0.20);
    this.compMat.uniforms.uFever.value = fever;
    this.compMat.uniforms.uFrost.value = frost;

    r.setRenderTarget(null);
    r.render(this.compScene, this.orthoCam);
  }
}
