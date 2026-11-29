export function createRenderer() {
  const sceneWidth = 3840;
  const sceneHeight = 2160;
  const tieBox = [2119, 837, 549, 356];
  const eyeBox = [2819, 1241, 273, 292];
  const frameMs = 1000 / 30;
  const attribute = "data-codex-p3r";
  const palette = { base: "#040D22", deep: "#031130", blue: "#1269CC", water: "#0EB1F4", light: "#51EEFC" };
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  function layout(width, height) {
    const scale = Math.max(width / sceneWidth, height / sceneHeight);
    const drawWidth = sceneWidth * scale;
    const drawHeight = sceneHeight * scale;
    const x = width - drawWidth;
    const y = (height - drawHeight) * 0.55;
    const box = ([bx, by, bw, bh]) => [x + bx * scale, y + by * scale, bw * scale, bh * scale];
    return { body: [x, y, drawWidth, drawHeight], tie: box(tieBox), eye: box(eyeBox) };
  }

  function blink(time) {
    const cycle = time % 5.8;
    return cycle > 5.56 ? Math.sin((cycle - 5.56) / 0.24 * Math.PI) : 0;
  }

  function clock() {
    let next = -Infinity;
    return now => {
      if (now < next - 0.15) return false;
      if (!Number.isFinite(next)) next = now;
      next += (Math.floor(Math.max(0, now - next + 0.15) / frameMs) + 1) * frameMs;
      return true;
    };
  }

  function createBackend(makeCanvas, webgl, canvas2d) {
    const first = makeCanvas();
    try {
      const renderer = webgl(first);
      if (renderer) return { ...renderer, canvas: first, mode: "webgl" };
    } catch {
      // A canvas with an acquired WebGL context cannot be reused for Canvas2D.
    }
    const second = makeCanvas();
    const renderer = canvas2d(second);
    if (!renderer) throw new Error("Neither WebGL nor Canvas2D is available.");
    return { ...renderer, canvas: second, mode: "canvas2d" };
  }

  const vertexSource = [
    "attribute vec2 a_position;",
    "varying vec2 v_uv;",
    "void main(){ v_uv=vec2(a_position.x*.5+.5,.5-a_position.y*.5); gl_Position=vec4(a_position,0.,1.); }",
  ].join("\n");

  // Source boxes, motion periods, and face protection come from the supplied Antigravity shader.
  const fragmentSource = [
    "precision highp float;",
    "varying vec2 v_uv;",
    "uniform vec2 u_size;",
    "uniform vec4 u_scene;",
    "uniform vec2 u_offset;",
    "uniform float u_time,u_intro,u_blink,u_actor;",
    "uniform sampler2D u_body,u_tie,u_eye;",
    "const vec4 tieBox=vec4(2119./3840.,837./2160.,549./3840.,356./2160.);",
    "const vec4 eyeBox=vec4(2819./3840.,1241./2160.,273./3840.,292./2160.);",
    "vec4 sampleBox(sampler2D img,vec2 p){",
    " if(any(lessThan(p,vec2(0.)))||any(greaterThan(p,vec2(1.)))) return vec4(0.);",
    " return texture2D(img,p);",
    "}",
    "vec4 over(vec4 under,vec4 top){",
    " float a=top.a+under.a*(1.-top.a);",
    " return vec4((top.rgb*top.a+under.rgb*under.a*(1.-top.a))/max(a,.0001),a);",
    "}",
    "void main(){",
    " if(u_actor<.5){",
    "   vec3 deep=vec3(3.,17.,48.)/255.;",
    "   vec3 blue=vec3(18.,105.,204.)/255.;",
    "   vec3 water=vec3(14.,177.,244.)/255.;",
    "   vec3 base=vec3(4.,13.,34.)/255.;",
    "   float crest=mix(1.10,-.14,u_intro)+sin(v_uv.x*7.5+u_time*3.4)*.014*(1.-u_intro);",
    "   float top=pow(max(0.,1.-v_uv.y),3.2);",
    "   float wave=.5+.5*sin(v_uv.x*37.+v_uv.y*21.-u_time*.55);",
    "   float glow=top*(.34+.12*wave)*smoothstep(.10,1.,v_uv.x);",
    "   vec3 sea=mix(deep,blue,top*.53); sea=mix(sea,water,glow);",
    "   float reveal=smoothstep(crest-.036,crest+.036,v_uv.y);",
    "   float rim=exp(-pow((v_uv.y-crest)/.034,2.))*(1.-u_intro);",
    "   gl_FragColor=vec4(mix(mix(base,sea,reveal),water,rim*.29),1.); return;",
    " }",
    " vec2 p=(v_uv*u_size-u_offset-u_scene.xy)/u_scene.zw;",
    " float face=length((p-vec2(.755,.62))*vec2(1.4,1.));",
    " float mask=smoothstep(.10,.28,face);",
    " vec2 warped=p+vec2(sin(p.y*16.-u_time*2.2)*.0022,cos(p.x*13.+u_time*1.8)*.0020)*mask;",
    " vec4 character=sampleBox(u_body,warped);",
    " vec2 tie=(p-tieBox.xy)/tieBox.zw;",
    " float bend=1.-smoothstep(.15,.95,tie.y);",
    " tie.x+=(sin(tie.y*9.-u_time*3.1)*.022+cos(tie.y*4.5+u_time*1.9)*.012)*bend;",
    " tie.y+=sin(tie.x*7.+u_time*2.4)*.008*bend;",
    " character=over(character,sampleBox(u_tie,tie));",
    " vec2 eye=(warped-eyeBox.xy)/eyeBox.zw;",
    " eye.y=(eye.y-.5)/max(1.-u_blink*.88,.12)+.5;",
    " character=over(character,sampleBox(u_eye,eye));",
    " gl_FragColor=vec4(character.rgb,character.a*smoothstep(.04,.72,u_intro));",
    "}",
  ].join("\n");

  function sceneState(seconds, x, y) {
    const progress = clamp(seconds / 2.2, 0, 1);
    const intro = 1 - (1 - progress) ** 4;
    const opacity = clamp((intro - 0.04) / 0.68, 0, 1);
    return {
      time: seconds, intro, opacity: opacity * opacity * (3 - 2 * opacity), blink: blink(seconds),
      x: x * 10 + Math.sin(seconds * 0.85) * 3,
      y: y * 10 + Math.cos(seconds * 1.05) * 3.5 + (1 - opacity) * 16,
    };
  }

  function particles(width, height, scene) {
    const points = [];
    for (let index = 0; index < 18; index++) {
      const phase = index * 2.39996;
      const x = (0.04 + (index * 0.61803398875) % 0.96) * width;
      const y = 1 - ((index * 0.173 + scene.time * (0.014 + index % 4 * 0.006)) % 1);
      const alpha = (0.12 + index % 5 * 0.027) * scene.opacity * Math.sin(y * Math.PI);
      points.push(x + Math.sin(scene.time * 0.45 + phase) * 9 - scene.x * 0.35,
        y * height, 1.2 + index % 4 * 0.42, alpha);
    }
    return points;
  }

  function webglFactory(canvas, images) {
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) return null;
    const shaders = [], programs = [], buffers = [], textures = [];
    function dispose() {
      for (const texture of textures) gl.deleteTexture(texture);
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      for (const program of programs) gl.deleteProgram(program);
      for (const shader of shaders) gl.deleteShader(shader);
    }
    function compile(type, source) {
      const shader = gl.createShader(type);
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    }
    function link(vertex, fragment) {
      const program = gl.createProgram();
      programs.push(program);
      gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      return program;
    }
    try {
      const main = link(vertexSource, fragmentSource);
      const point = link([
        "attribute vec4 a_point; uniform vec2 u_size; uniform float u_dpr; varying float v_alpha;",
        "void main(){vec2 p=a_point.xy/u_size; gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);",
        "gl_PointSize=a_point.z*u_dpr*2.; v_alpha=a_point.w;}",
      ].join("\n"), [
        "precision mediump float; varying float v_alpha;",
        "void main(){float a=1.-smoothstep(.08,.5,distance(gl_PointCoord,vec2(.5)));",
        "gl_FragColor=vec4(.55,.94,1.,a*v_alpha);}",
      ].join("\n"));
      const quad = gl.createBuffer(), dots = gl.createBuffer();
      buffers.push(quad, dots);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.useProgram(main);
      ["body", "tie", "eye"].forEach((key, index) => {
        const texture = gl.createTexture();
        textures.push(texture);
        gl.activeTexture(gl.TEXTURE0 + index);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images[key]);
        gl.uniform1i(gl.getUniformLocation(main, "u_" + key), index);
      });
      const uniforms = Object.fromEntries(["size", "scene", "offset", "time", "intro", "blink", "actor"]
        .map(key => [key, gl.getUniformLocation(main, "u_" + key)]));
      const position = gl.getAttribLocation(main, "a_position");
      const pointPosition = gl.getAttribLocation(point, "a_point");
      const pointSize = gl.getUniformLocation(point, "u_size");
      const pointDpr = gl.getUniformLocation(point, "u_dpr");
      let firstDraw = true;
      const quadPass = actor => {
        gl.useProgram(main);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        gl.uniform1f(uniforms.actor, actor);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      return {
        draw(size, scene, box) {
          if (gl.isContextLost()) throw new Error("The WebGL context was lost.");
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.disable(gl.BLEND);
          gl.useProgram(main);
          gl.uniform2f(uniforms.size, size.width, size.height);
          gl.uniform4f(uniforms.scene, ...box.body);
          gl.uniform2f(uniforms.offset, scene.x, scene.y);
          gl.uniform1f(uniforms.time, scene.time);
          gl.uniform1f(uniforms.intro, scene.intro);
          gl.uniform1f(uniforms.blink, scene.blink);
          quadPass(0);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          gl.useProgram(point);
          gl.uniform2f(pointSize, size.width, size.height);
          gl.uniform1f(pointDpr, size.dpr);
          gl.bindBuffer(gl.ARRAY_BUFFER, dots);
          const vertices = new Float32Array(particles(size.width, size.height, scene));
          gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(pointPosition);
          gl.vertexAttribPointer(pointPosition, 4, gl.FLOAT, false, 0, 0);
          gl.drawArrays(gl.POINTS, 0, vertices.length / 4);
          gl.disableVertexAttribArray(pointPosition);
          quadPass(1);
          if (firstDraw && gl.getError() !== gl.NO_ERROR) throw new Error("WebGL rejected the first wallpaper frame.");
          firstDraw = false;
        },
        dispose,
      };
    } catch (error) {
      dispose();
      throw error;
    }
  }

  function drawBody2d(ctx, body, box, time) {
    const [x, y, width, height] = box;
    const strip = (from, to, wave) => {
      ctx.drawImage(body, 0, from * body.naturalHeight, body.naturalWidth, (to - from) * body.naturalHeight,
        x + wave, y + from * height, width, (to - from) * height);
    };
    // Draw the face-bearing center at its exact coordinates; deform only the outside bands.
    strip(0.36, 0.91, 0);
    for (const [start, end] of [[0, 0.36], [0.91, 1]]) {
      for (let index = 0; index < 8; index++) {
        const from = start + (end - start) * index / 8;
        const to = start + (end - start) * (index + 1) / 8;
        const flex = Math.sin((index + 0.5) * Math.PI / 8);
        strip(from, to, Math.sin(from * 16 - time * 2.2) * width * 0.0022 * flex);
      }
    }
  }

  function canvas2dFactory(canvas, images) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    return {
      draw({ width, height, dpr }, scene, box) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = palette.base;
        ctx.fillRect(0, 0, width, height);
        const crest = (1.1 - 1.24 * scene.intro) * height;
        const gradient = ctx.createLinearGradient(width * 0.75, 0, width * 0.5, height);
        gradient.addColorStop(0, palette.water);
        gradient.addColorStop(0.35, palette.blue);
        gradient.addColorStop(0.85, palette.deep);
        ctx.globalAlpha = Math.min(1, 0.48 + scene.intro * 0.52);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, Math.max(0, crest), width, Math.max(0, height - Math.max(0, crest)));
        const dots = particles(width, height, scene);
        ctx.fillStyle = palette.light;
        for (let i = 0; i < dots.length; i += 4) {
          ctx.globalAlpha = dots[i + 3];
          ctx.beginPath();
          ctx.arc(dots[i], dots[i + 1], dots[i + 2], 0, 2 * Math.PI);
          ctx.fill();
        }
        ctx.globalAlpha = scene.opacity;
        ctx.save();
        ctx.translate(scene.x, scene.y);
        drawBody2d(ctx, images.body, box.body, scene.time);
        const [tx, ty, tw, th] = box.tie;
        ctx.save();
        ctx.translate(tx + tw * 0.83, ty + th * 0.91);
        ctx.rotate(Math.sin(scene.time * 2.2) * 0.020);
        ctx.drawImage(images.tie, -tw * 0.83, -th * 0.91, tw, th);
        ctx.restore();
        const [ex, ey, ew, eh] = box.eye;
        const blinkHeight = eh * (1 - scene.blink * 0.88);
        ctx.drawImage(images.eye, ex, ey + (eh - blinkHeight) / 2, ew, blinkHeight);
        ctx.restore();
        ctx.globalAlpha = 1;
      },
      dispose() {},
    };
  }

  function waitForHost(win, signal) {
    const doc = win.document;
    const ready = () => doc.body && doc.getElementById("root")?.childElementCount;
    if (ready()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const finish = error => {
        observer.disconnect();
        win.clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      };
      const observer = new win.MutationObserver(() => { if (ready()) finish(); });
      const abort = () => finish(new Error("Installation was cancelled."));
      const timer = win.setTimeout(() => finish(new Error("Codex did not render its app shell.")), 12000);
      signal.addEventListener("abort", abort, { once: true });
      observer.observe(doc, { childList: true, subtree: true });
    });
  }

  async function install({ css, assets, token, parent, signal }, win = window) {
    if (win.top !== win) return { supported: false };
    const doc = win.document;
    const key = parent ? "__codexP3rFallback" : "__codexP3r";
    const pendingKey = key + "Pending";
    if (win[key]?.token === token) return { ...win[key].info(), cleanup: win[key].cleanup };
    win[pendingKey]?.abort();
    const pending = new win.AbortController();
    win[pendingKey] = pending;
    let backend, sheet, observer, images, raf = 0, disposed = false, active = false, frames = 0;
    let epoch, previous, pausedAt, drawNow = clock(), targetX = 0, targetY = 0, x = 0, y = 0;
    let currentBox, width = 0, height = 0;
    const motion = win.matchMedia("(prefers-reduced-motion: reduce)");
    const events = new win.AbortController();
    const makeCanvas = () => {
      const canvas = doc.createElement("canvas");
      canvas.setAttribute(parent ? "data-codex-p3r-fallback" : "data-codex-p3r-wallpaper", token);
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText = (parent ? "position:absolute;z-index:0;" : "position:fixed;z-index:-1;") +
        "inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden";
      return canvas;
    };
    const info = () => ({
      token, mode: backend?.mode, frames, width, height, active,
      mounted: !!backend?.canvas.isConnected,
      layers: doc.querySelectorAll("[data-codex-p3r-wallpaper]").length,
      styles: doc.querySelectorAll("style[data-codex-p3r-style]").length,
    });
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      pending.abort();
      events.abort();
      observer?.disconnect();
      if (raf) win.cancelAnimationFrame(raf);
      backend?.dispose();
      backend?.canvas.remove();
      sheet?.remove();
      if (!parent && doc.documentElement.getAttribute(attribute) === token) doc.documentElement.removeAttribute(attribute);
      if (win[key]?.token === token) delete win[key];
      if (win[pendingKey] === pending) delete win[pendingKey];
      active = false;
    };
    const pointer = event => {
      if (motion.matches) return;
      targetX = clamp(event.clientX / Math.max(1, win.innerWidth) * 2 - 1, -1, 1);
      targetY = clamp(event.clientY / Math.max(1, win.innerHeight) * 2 - 1, -1, 1);
    };
    function draw(now, initial = false) {
      const dpr = Math.min(win.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, parent?.clientWidth ?? win.innerWidth);
      const h = Math.max(1, parent?.clientHeight ?? win.innerHeight);
      const physicalWidth = Math.round(w * dpr), physicalHeight = Math.round(h * dpr);
      if (backend.canvas.width !== physicalWidth) backend.canvas.width = physicalWidth;
      if (backend.canvas.height !== physicalHeight) backend.canvas.height = physicalHeight;
      if (width !== w || height !== h || !currentBox) currentBox = layout(w, h);
      width = w;
      height = h;
      const delta = previous === undefined ? 1 / 30 : Math.min(0.1, Math.max(0, now - previous) / 1000);
      previous = now;
      if (!initial) epoch ??= now;
      const smoothing = 1 - Math.exp(-delta * 7);
      x += (targetX - x) * smoothing;
      y += (targetY - y) * smoothing;
      const state = motion.matches
        ? { time: 0, intro: 1, opacity: 1, blink: 0, x: 0, y: 0 }
        : sceneState(initial ? 0 : (now - epoch) / 1000, x, y);
      backend.draw({ width, height, dpr }, state, currentBox);
      frames++;
    }
    function ensureMounted() {
      if (disposed || !active || !doc.body) return;
      if (sheet && !sheet.isConnected) (doc.head || doc.documentElement).append(sheet);
      if (!backend.canvas.isConnected) (parent || doc.body).prepend(backend.canvas);
    }
    function switchTo2d(now) {
      const old = backend;
      const canvas = makeCanvas();
      try {
        const next = canvas2dFactory(canvas, images);
        if (!next) throw new Error("Canvas2D is unavailable after WebGL failure.");
        backend = { ...next, canvas, mode: "canvas2d" };
        draw(now, !active);
        if (old.canvas.isConnected) old.canvas.replaceWith(canvas);
        else ensureMounted();
        if (active) canvas.style.visibility = "visible";
      } finally {
        old.dispose();
        old.canvas.remove();
      }
    }
    function frame(now) {
      raf = 0;
      if (disposed || doc.hidden || motion.matches) return;
      if (drawNow(now)) {
        try { draw(now); }
        catch {
          try {
            if (backend.mode !== "webgl") throw new Error("Canvas2D draw failed.");
            switchTo2d(now);
          } catch { cleanup(); return; }
        }
      }
      raf = win.requestAnimationFrame(frame);
    }
    function resume() {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      if (disposed) return;
      const now = win.performance.now();
      if (doc.hidden) {
        pausedAt ??= now;
        return;
      }
      if (pausedAt !== undefined && epoch !== undefined) epoch += now - pausedAt;
      pausedAt = undefined;
      previous = undefined;
      drawNow = clock();
      if (motion.matches) draw(now);
      else raf = win.requestAnimationFrame(frame);
    }
    try {
      if (signal?.aborted) throw new Error("Installation was cancelled.");
      signal?.addEventListener("abort", cleanup, { signal: events.signal, once: true });
      const decode = async ([name, data]) => {
        const img = new win.Image();
        img.src = data;
        await img.decode();
        return [name, img];
      };
      const [pairs] = await Promise.all([Promise.all(Object.entries(assets).map(decode)), waitForHost(win, pending.signal)]);
      if (pending.signal.aborted) throw new Error("Installation was cancelled.");
      images = Object.fromEntries(pairs);
      backend = createBackend(makeCanvas, canvas => webglFactory(canvas, images), canvas => canvas2dFactory(canvas, images));
      if (!parent) {
        sheet = doc.createElement("style");
        sheet.setAttribute("data-codex-p3r-style", token);
        sheet.textContent = css.replaceAll("__P3R_TOKEN__", token);
        (doc.head || doc.documentElement).append(sheet);
      }
      (parent || doc.body).prepend(backend.canvas);
      try { draw(win.performance.now(), true); }
      catch (error) {
        if (backend.mode !== "webgl") throw error;
        switchTo2d(win.performance.now());
      }
      if (frames !== 1) throw new Error("The wallpaper could not draw its first frame.");
      ensureLossHandler();
      // Commit after decoding and a complete first frame. A failed reload leaves the old layer usable.
      win[key]?.cleanup();
      if (!parent) doc.documentElement.setAttribute(attribute, token);
      backend.canvas.style.visibility = "visible";
      active = true;
      win[key] = { token, info, cleanup };
      observer = new win.MutationObserver(ensureMounted);
      observer.observe(doc.documentElement, { childList: true, subtree: true });
      const options = { signal: events.signal };
      win.addEventListener("pointermove", pointer, { ...options, passive: true });
      win.addEventListener("resize", () => { if (motion.matches) resume(); }, options);
      doc.addEventListener("visibilitychange", resume, options);
      motion.addEventListener("change", resume, options);
      resume();
      return parent ? { ...info(), cleanup } : info();
      function ensureLossHandler() {
        if (backend.mode !== "webgl") return;
        backend.canvas.addEventListener("webglcontextlost", event => {
          event.preventDefault();
          if (disposed) return;
          try { switchTo2d(win.performance.now()); }
          catch { cleanup(); }
        }, { signal: events.signal });
      }
    } catch (error) {
      cleanup();
      throw error;
    } finally {
      if (win[pendingKey] === pending) delete win[pendingKey];
    }
  }

  return { layout, blink, clock, createBackend, install };
}
