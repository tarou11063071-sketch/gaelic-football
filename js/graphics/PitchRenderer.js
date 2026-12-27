'use strict';
/* ---------------------------------------------------------------------
   PitchRenderer  (空・芝・白線・スタジアムを WebGL2 で描く)
   --------------------------------------------------------------------- */
class MeshBuilder {
  constructor() { this.v = []; }
  quad(a, b, c, d, col, ao, uv, normal) {
    const n = normal || norm3(cross3([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]));
    const P = [a, b, c, d], U = uv || [[0, 0], [1, 0], [1, 1], [0, 1]], A = Array.isArray(ao) ? ao : [ao, ao, ao, ao];
    for (const i of [0, 1, 2, 0, 2, 3]) this.v.push(...P[i], ...n, ...U[i], ...col, A[i]);
  }
  box(x0, y0, z0, x1, y1, z1, col, ao = 0.9) {
    const q = (a, b, c, d) => this.quad(a, b, c, d, col, ao);
    q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    q([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]); q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  }
}

class PitchRenderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WEBGL2_UNAVAILABLE');
    this.canvas = canvas; this.gl = gl; this.scale = 1; this.steps = 9; this.cheer = 0;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => location.reload());
  }

  async init(onProgress) {
    const gl = this.gl;
    onProgress(0.02, '芝を生成しています'); await nextFrame();
    const turf = await TextureFactory.turf(p => onProgress(0.05 + p * 0.55, '芝を生成しています'));
    onProgress(0.64, '草の葉を生成しています'); await nextFrame();
    const blades = TextureFactory.blades();
    onProgress(0.76, '観客席を生成しています'); await nextFrame();
    const crowdA = TextureFactory.crowd(301, ['#4f87b4', '#86abc8', '#1b2f4d', '#3a6d9c']), crowdB = TextureFactory.crowd(502, ['#a8863c', '#2b5a3a', '#b89c56', '#1d4229']);
    onProgress(0.88, 'スタジアムを組み立てています'); await nextFrame();
    this.tex = {
      turf: this.texture(turf.color, true, false), mask: this.texture(turf.mask, false, false), blade: this.texture(blades, false, true),
      crowdA: this.texture(crowdA, true, true), crowdB: this.texture(crowdB, true, true), boards: this.texture(TextureFactory.boards(), true, true),
      terrace: this.texture(TextureFactory.terrace(), true, true), facade: this.texture(TextureFactory.facade(), true, true), lamps: this.texture(TextureFactory.lamps(), true, false),
      benchA: this.texture(TextureFactory.bench(5, '#e4dccb'), true, false), benchB: this.texture(TextureFactory.bench(9, '#cf5a24'), true, false),
      noise: this.texture(TextureFactory.noise(), false, true)
    };
    this.progGround = this.program(GROUND_VS, GROUND_FS()); this.progMesh = this.program(MESH_VS, MESH_FS);
    this.vaoEmpty = gl.createVertexArray();
    this.buildStadium();
  }

  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  texture(src, srgb, repeat) {
    const gl = this.gl, t = gl.createTexture(), fmt = srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (src.data) gl.texImage2D(gl.TEXTURE_2D, 0, fmt, src.size, src.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.data);
    else {
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE); let c = src;
      if (c.width > max) { c = makeCanvas(max, Math.round(src.height * max / src.width)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, fmt, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return t;
  }

  buildStadium() {
    const P = CONFIG.pitch, WX = P.wallX, WY = P.wallY, RC = 14;
    const ter = new MeshBuilder(), solid = new MeshBuilder(), cA = new MeshBuilder(), cB = new MeshBuilder(), boards = new MeshBuilder(), facade = new MeshBuilder(), lamps = new MeshBuilder(), bA = new MeshBuilder(), bB = new MeshBuilder();
    /* --- 屋根付きスタンド: 断面を 奥 → 右奥の角 → 右 へ沿わせる --- */
    const path = []; let s = 0;
    const add = (x, y, nx, ny) => { const l = path[path.length - 1]; if (l) s += Math.hypot(x - l.x, y - l.y); path.push({ x, y, nx, ny, s }); };
    for (let i = 0; i <= 12; i++) add(lerp(-WX + 4, WX - RC, i / 12), WY, 0, 1);
    for (let i = 1; i <= 10; i++) { const a = Math.PI / 2 * (1 - i / 10); add(WX - RC + Math.cos(a) * RC, WY - RC + Math.sin(a) * RC, Math.cos(a), Math.sin(a)); }
    for (let i = 1; i <= 8; i++) add(WX, lerp(WY - RC, -WY - 8, i / 8), 1, 0);
    const at = (p, d, z) => [p.x + p.nx * d, p.y + p.ny * d, z];
    const conc = [0.30, 0.30, 0.285], dark = [0.05, 0.055, 0.06], metal = [0.55, 0.57, 0.58];
    const strip = (mb, d0, z0, d1, z1, col, ao0, ao1, uvLen, v0, v1) => {
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1], u0 = a.s / uvLen, u1 = b.s / uvLen;
        mb.quad(at(a, d0, z0), at(b, d0, z0), at(b, d1, z1), at(a, d1, z1), col, [ao0, ao0, ao1, ao1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      }
    };
    const white = [1, 1, 1], who = p => p.x < 8 ? cA : cB;
    /* 観客席 1 層: 段床の上に、列ごとの切り抜きを垂直に立てる */
    const tier = (P0, d0, z0, d1, z1, rows, ao0, ao1, pickMesh) => {
      const dd = (d1 - d0) / rows, dz = (z1 - z0) / rows;
      for (let i = 0; i < P0.length - 1; i++) {
        const a = P0[i], b = P0[i + 1], u0 = a.s / 48, u1 = b.s / 48;
        ter.quad(at(a, d0, z0), at(b, d0, z0), at(b, d1, z1), at(a, d1, z1), white, [ao0, ao0, ao1, ao1], [[a.s / 12, 0], [b.s / 12, 0], [b.s / 12, rows / 4], [a.s / 12, rows / 4]]);
        for (let r = 0; r < rows; r++) {
          const d = d0 + (r + 0.55) * dd, bend = a.nx * b.ny !== a.ny * b.nx, z = z0 + (r + 0.35) * dz, ao = lerp(ao0, ao1, r / rows), row = (r * 5 + (r >> 3)) % 8, du = ((r * 7 + (r >> 2)) % 4) * 0.25, v0 = row / 8 + 0.001, v1 = (row + 1) / 8 - 0.001;
          // 角は区画ごとに幅が変わる。席数を整数にそろえ、通路 (24 席中の 22, 23 番) を避けて区画ごとに違う人を並べる
          const seats = Math.round(Math.hypot(b.x + b.nx * d - a.x - a.nx * d, b.y + b.ny * d - a.y - a.ny * d) * 2), s0 = ((i * 3 + r) % 4) * 24 + (i * 5 + r * 3) % Math.max(1, 23 - seats);
          pickMesh(a).quad(at(a, d, z), at(b, d, z), at(b, d, z + 1.5), at(a, d, z + 1.5), white, ao, ((A, B) => [[A, v0], [B, v0], [B, v1], [A, v1]])(bend ? s0 / 96 : u0 + du, bend ? (s0 + seats) / 96 : u1 + du), norm3([-a.nx, -a.ny, 0.55]));
        }
      }
    };
    strip(solid, 0, 0, 0, 1.25, conc, 0.75, 0.95, 48, 0, 1);
    tier(path, 0, 1.25, 20.5, 12.6, 24, 1.0, 0.62, who);
    strip(facade, 20.5, 12.6, 20.5, 16.6, white, 0.4, 0.4, 64, 0, 1);
    strip(solid, 20.5, 16.6, 16.8, 16.9, dark, 0.2, 0.4, 48, 0, 1);
    strip(solid, 16.8, 16.4, 16.8, 18.0, [0.62, 0.63, 0.62], 0.95, 0.95, 48, 0, 1);
    tier(path, 16.8, 17.2, 36, 33.0, 23, 0.92, 0.30, who);
    strip(solid, 36, 33, 36, 40.4, dark, 0.2, 0.2, 48, 0, 1);
    strip(solid, 36, 40.4, 12.5, 37.6, [0.12, 0.125, 0.13], 0.10, 0.38, 48, 0, 1);
    strip(solid, 12.5, 37.5, 12.5, 39.0, metal, 1, 1, 48, 0, 1);
    strip(solid, 12.5, 39.0, 38, 42.0, [0.42, 0.44, 0.46], 1, 1, 48, 0, 1);
    { // 左端の断面を塞ぐ
      const p = path[0], q = (d0, z0, d1, z1, z2, z3) => solid.quad(at(p, d0, z0), at(p, d1, z1), at(p, d1, z2), at(p, d0, z3), conc, 0.75);
      q(0, 0, 20.5, 0, 12.6, 1.25); q(20.5, 0, 38, 0, 16.6, 16.6); q(20.5, 16.6, 36, 16.6, 33, 18.6); q(36, 0, 38, 0, 42, 40.4);
    }
    for (let i = 1; i < path.length; i += 2) { // 屋根を支えるトラス
      const p = path[i], w = 0.25, tx = -p.ny * w, ty = p.nx * w, a = at(p, 35, 33.5), b = at(p, 14, 37.7);
      solid.quad([a[0] - tx, a[1] - ty, a[2]], [a[0] + tx, a[1] + ty, a[2]], [b[0] + tx, b[1] + ty, b[2]], [b[0] - tx, b[1] - ty, b[2]], metal, 0.45);
    }
    /* --- 屋根のない席: 左のゴール裏の立ち見席と、手前のスタンド前列 --- */
    const open = (x0, y0, x1, y1, nx, ny, depth, top, rows, rail, wall, pickMesh) => {
      const n = 8, L = Math.hypot(x1 - x0, y1 - y0), q = Array.from({ length: n + 1 }, (_, i) => ({ x: lerp(x0, x1, i / n), y: lerp(y0, y1, i / n), nx, ny, s: L * i / n + 3 }));
      for (let i = 0; i < n; i++) {
        solid.quad(at(q[i], 0, 0), at(q[i + 1], 0, 0), at(q[i + 1], 0, 1.25), at(q[i], 0, 1.25), conc, 0.9);
        solid.quad(at(q[i], depth, top), at(q[i + 1], depth, top), at(q[i + 1], depth, top + rail), at(q[i], depth, top + rail), wall, 0.95);
        solid.quad(at(q[i], depth + 0.3, 0), at(q[i + 1], depth + 0.3, 0), at(q[i + 1], depth + 0.3, top + rail), at(q[i], depth + 0.3, top + rail), wall, 0.8);
      }
      tier(q, 0, 1.25, depth, top, rows, 1, 1, pickMesh);
      for (const e of [q[0], q[n]]) solid.quad(at(e, 0, 0), at(e, depth, 0), at(e, depth, top + 1.2), at(e, 0, 1.25), conc, 0.8);
    };
    open(-WX, -WY + 2, -WX, WY - 9, -1, 0, 17.5, 10.2, 20, 1.2, conc, () => cA);
    open(WX - 4, -WY, -WX + 4, -WY, 0, -1, 20, 12.4, 23, 0.1, [0.012, 0.014, 0.016], p => p.x < 0 ? cA : cB);
    /* --- 広告ボード --- */
    const h = P.boardH, bx = P.boardX, by = P.boardY;
    const ad = (ax, ay, cx, cy, off) => {
      const len = Math.hypot(cx - ax, cy - ay), n = Math.round(len / 7);
      for (let i = 0; i < n; i++) {
        const f0 = i / n, f1 = (i + 1) / n, k = (i + off) % 8, a = [lerp(ax, cx, f0), lerp(ay, cy, f0)], b = [lerp(ax, cx, f1), lerp(ay, cy, f1)];
        boards.quad([a[0], a[1], 0.05], [b[0], b[1], 0.05], [b[0], b[1], h], [a[0], a[1], h], white, 0.95, [[k / 8, 0], [(k + 1) / 8, 0], [(k + 1) / 8, 1], [k / 8, 1]]);
      }
    };
    ad(-bx, by, bx, by, 0); ad(bx, by, bx, -by, 3); ad(-bx, -by, -bx, by, 5);
    solid.quad([-bx, -by, 0], [bx, -by, 0], [bx, -by, h], [-bx, -by, h], [0.07, 0.075, 0.08], 0.9);
    solid.quad([-bx, by, h], [bx, by, h], [bx, by + 0.3, h], [-bx, by + 0.3, h], [0.10, 0.10, 0.11], 0.9);
    /* --- ベンチ (ダッグアウト) --- */
    for (const [x0, x1, mb] of [[-23, -11, bA], [11, 23, bB]]) {
      const y0 = 45.7, y1 = 47.35, top = 2.15, frame = [0.52, 0.54, 0.55];
      solid.quad([x0, y1, 0], [x1, y1, 0], [x1, y1, top], [x0, y1, top], [0.035, 0.05, 0.075], 0.55);
      solid.quad([x0, y1, top], [x1, y1, top], [x1, y0 + 0.35, top + 0.08], [x0, y0 + 0.35, top + 0.08], [0.24, 0.28, 0.32], 1);
      solid.quad([x0, y0 + 0.35, top - 0.08], [x1, y0 + 0.35, top - 0.08], [x1, y0 + 0.35, top + 0.08], [x0, y0 + 0.35, top + 0.08], frame, 1);
      solid.box(x0 + 0.1, 46.55, 0, x1 - 0.1, 47.0, 0.45, [0.05, 0.05, 0.055], 0.6);
      for (const x of [x0, x1, (x0 + x1) / 2]) solid.box(x - 0.05, y0 + 0.3, 0, x + 0.05, y0 + 0.42, top, frame, 1);
      mb.quad([x0 + 0.3, 46.5, 0.05], [x1 - 0.3, 46.5, 0.05], [x1 - 0.3, 46.5, 1.55], [x0 + 0.3, 46.5, 1.55], white, 0.72, null, [0, -0.8, 0.6]);
    }
    /* --- 照明塔 --- */
    for (const [x, y, z] of CONFIG.floods) {
      const w = 0.5; solid.box(x - w, y - w, 0, x + w, y + w, z - 4, [0.30, 0.32, 0.33], 0.9);
      const n = norm3([-x, -y, 0]), r = [-n[1], n[0], 0], c = (i, j) => [x + r[0] * i + n[0] * (1.4 - j * 0.12), y + r[1] * i + n[1] * (1.4 - j * 0.12), z + j];
      lamps.quad(c(-6, -4.5), c(6, -4.5), c(6, 4.5), c(-6, 4.5), white, 1);
    }
    const up = (mb, tex, mode, em) => ({ ...this.upload(mb), tex, mode, em });
    this.meshes = [up(solid, 'noise', 0, 'none'), up(ter, 'terrace', 1, 'none'), up(cA, 'crowdA', 2, 'none'), up(cB, 'crowdB', 2, 'none'), up(facade, 'facade', 1, 'facade'), up(boards, 'boards', 1, 'boards'), up(bA, 'benchA', 1, 'none'), up(bB, 'benchB', 1, 'none'), up(lamps, 'lamps', 1, 'lamps')];
  }

  upload(mb) {
    const gl = this.gl, vao = gl.createVertexArray(), b = gl.createBuffer(), st = 48;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mb.v), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 4, 32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, st, o); });
    gl.bindVertexArray(null);
    return { vao, n: mb.v.length / 12 };
  }

  common(u, cam, light, weather, time) {
    const gl = this.gl, c = light.cur;
    gl.uniform3f(u.uCam, cam.px, cam.py, cam.pz); gl.uniform1f(u.uTime, time);
    gl.uniform3fv(u.uSunDir, c.sunDir); gl.uniform3fv(u.uSunCol, c.sunCol); gl.uniform3fv(u.uAmb, c.amb);
    gl.uniform3fv(u.uSkyTop, c.skyTop); gl.uniform3fv(u.uSkyHor, c.skyHor); gl.uniform3fv(u.uFogCol, c.fogCol);
    gl.uniform1f(u.uFogDen, c.fogDen); gl.uniform1f(u.uNight, c.night); gl.uniform1f(u.uWet, weather.wet); gl.uniform1f(u.uRain, weather.rain);
    gl.uniform1f(u.uCloud, c.cloud); gl.uniform1f(u.uOvercast, c.overcast); gl.uniform1f(u.uExposure, c.exposure);
    gl.uniform3fv(u.uFlood, CONFIG.floods.flat()); gl.uniform2fv(u.uCloudOff, weather.cloudOff);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.noise); gl.uniform1i(u.uNoise, 0);
  }

  render(cam, light, weather, time, pixelRatio) {
    if (this.lost) return;
    const gl = this.gl, k = pixelRatio * this.scale, w = Math.max(1, Math.round(cam.W * k)), h = Math.max(1, Math.round(cam.H * k));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    /* 空と地面 (全画面) */
    let { p, u } = this.progGround;
    gl.useProgram(p); gl.disable(gl.DEPTH_TEST); this.common(u, cam, light, weather, time);
    gl.uniform3fv(u.uR, cam.R); gl.uniform3fv(u.uU, cam.U); gl.uniform3fv(u.uF, cam.F); gl.uniform1f(u.uFocal, cam.f * h / cam.H); gl.uniform2f(u.uCenter, cam.cx * w / cam.W, h / 2); gl.uniform1i(u.uSteps, this.steps);
    const S = CONFIG.stand; gl.uniform4f(u.uStand, S.near, S.far, S.left, S.right);
    ['turf', 'mask', 'blade'].forEach((t, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[t]); gl.uniform1i(u[['uTurf', 'uMask', 'uBlade'][i]], 1 + i); });
    gl.bindVertexArray(this.vaoEmpty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    /* スタジアム */
    ({ p, u } = this.progMesh);
    gl.useProgram(p); gl.enable(gl.DEPTH_TEST); this.common(u, cam, light, weather, time);
    gl.uniformMatrix4fv(u.uVP, false, cam.viewProjection()); gl.uniform1f(u.uCheer, this.cheer); gl.uniform1i(u.uTex, 1);
    const c = light.cur, em = { none: 0, facade: c.inner * 0.75, boards: 0.10 + c.lamps * 0.42, lamps: 0.3 + c.lamps * 9 };
    gl.activeTexture(gl.TEXTURE1);
    for (const m of this.meshes) { m.mode === 2 ? gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE) : gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.uniform1i(u.uMode, m.mode); gl.uniform1f(u.uEmissive, em[m.em]); gl.bindTexture(gl.TEXTURE_2D, this.tex[m.tex]); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.bindVertexArray(null);
  }
}
