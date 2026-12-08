(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    T = Math.PI * 2,
    R = Math.random,
    clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const look = {
    treeLight: 1.39, pearlCut: 0.6, pearlTone: [1, 0.83, 0.9],
    ribbonCore: 1.62, ribbonHalo: 0.23,
    bloomStrength: 0.6, bloomRadius: 0.65, bloomThreshold: 0.30,
    stars: 1.0, glint: 0.91, stream: 1.14, ground: 1.1, aurora: 0.82,
  };
  function randomSequence(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  const field = randomSequence(73915);
  const sky = $("#sky"),
    tree = $("#tree"),
    magic = $("#magic"),
    sg = sky.getContext("2d", { alpha: false }),
    tg = tree.getContext("2d"),
    mg = magic.getContext("2d"),
    track = $("#track");
  const stage = $("#stage"),
    header = $("header"),
    garden = $("#garden"),
    reducedMotion = matchMedia("(prefers-reduced-motion: reduce)"),
    handheld = matchMedia("(pointer: coarse)").matches || innerWidth <= 700,
    profiles = [
      { dpr: 1.4, density: 1, sky: 30, fps: 60, backdrop: 1, bloomScale: 0.83 },
      {
        dpr: 1,
        density: 0.55,
        sky: 24,
        fps: 45,
        backdrop: 0.85,
        bloomScale: 0.72,
      },
      {
        dpr: 0.78,
        density: 0.33,
        sky: 20,
        fps: 30,
        backdrop: 0.65,
        bloomScale: 0.65,
      },
      {
        dpr: 0.62,
        density: 0.22,
        sky: 12,
        fps: 30,
        backdrop: 0.45,
        bloomScale: 0.68,
      },
    ];
  const skyCache = document.createElement("canvas");
  const winterSkyCache = document.createElement("canvas");
  skyCache.width = skyCache.height = 0;
  winterSkyCache.width = winterSkyCache.height = 0;
  const smooth = (a, b, value) => {
    const x = clamp((value - a) / (b - a));
    return x * x * (3 - 2 * x);
  };
  const layout = { width: 1, height: 1, treeHeight: 1, base: 1, heartY: 1 };
  let quality = handheld ? 1 : 0,
    layoutVersion = 0,
    treeLayoutVersion = -1,
    treeCropped = false,
    treeEdgeFade,
    rendererMode = "canvas",
    renderFPS = 0,
    treeFrames = 0,
    motionTime = 0,
    lastTick = 0,
    nextSky = 0,
    nextTree = 0,
    nextMagic = 0,
    hadSparks = false,
    frameTicket = 0,
    sampleFrames = 0,
    sampleTime = 0,
    slowWindows = 0,
    W,
    H,
    started = false,
    start = 0,
    energy = 0,
    angle = 0,
    target = 0,
    drag = null,
    mouse = [0, 0],
    sparks = [],
    lastSpark = 0,
    starHits = 0,
    starReveal = null,
    winter = 0,
    paletteStep = 0;
  const card = (window.christmas = {
    look,
    randomSequence,
    get started() {
      return started;
    },
    get elapsed() {
      return started ? (reducedMotion.matches ? 10 : motionTime - start) : 0;
    },
    get energy() {
      return energy;
    },
    get winter() {
      return winter;
    },
    get angle() {
      return angle;
    },
    layout,
    get layoutVersion() {
      return layoutVersion;
    },
    get profile() {
      return profiles[quality];
    },
    get quality() {
      return quality;
    },
    get reducedMotion() {
      return reducedMotion.matches;
    },
    get bloom() {
      return rendererMode === "bloom";
    },
    get renderer() {
      return rendererMode;
    },
    get fps() {
      return renderFPS;
    },
    get treeFrames() {
      return treeFrames;
    },
    get sparkCount() {
      return sparks.length;
    },
    setRenderer(mode) {
      rendererMode = mode;
      stage.dataset.renderer = mode;
      tree.hidden = mode !== "canvas";
      nextTree = 0;
    },
    playFrame: null,
    stop3D: null,
  });
  function resize() {
    const bounds = stage.getBoundingClientRect();
    W = Math.max(1, bounds.width);
    H = Math.max(1, bounds.height);
    const portrait = W / H < 0.85;
    const short = H <= 500;
    const base = H * (short ? 0.655 : portrait ? 0.708 : 0.737);
    const clearTop = header.getBoundingClientRect().bottom + (short ? 8 : 25) - bounds.top;
    const treeHeight = Math.max(
      1,
      Math.min(H * 0.55, W * (portrait ? 0.88 : 0.91), (base - clearTop) / 1.18),
    );
    Object.assign(layout, {
      width: W,
      height: H,
      treeHeight,
      base,
      heartY: base - treeHeight * 1.095,
    });
    garden.style.removeProperty("top");
    const safeGardenTop = $("#wish").offsetTop - garden.offsetHeight / 2 - 9;
    garden.style.top = Math.min(base + H * (portrait ? 0.012 : 0.018), safeGardenTop) + "px";
    layoutVersion++;
    document.body.classList.toggle(
      "compact-effects",
      quality === profiles.length - 1,
    );
    nextSky = nextTree = nextMagic = 0;
    skyCache.width = skyCache.height = winterSkyCache.width = winterSkyCache.height = 0;
    const dpr = Math.min(devicePixelRatio || 1, card.profile.dpr);
    for (const [c, g] of [
      [sky, sg],
      [magic, mg],
    ]) {
      const scale = c === sky ? Math.min(dpr, card.profile.backdrop) : dpr;
      const width = Math.max(1, Math.round(W * scale));
      const height = Math.max(1, Math.round(H * scale));
      if (c.width !== width || c.height !== height) {
        c.width = width;
        c.height = height;
      }
      g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
    }
  }
  function fitFallbackTree(elapsed) {
    const crop = quality === profiles.length - 1 && elapsed >= 7;
    if (treeLayoutVersion === layoutVersion && treeCropped === crop) return;
    treeLayoutVersion = layoutVersion;
    treeCropped = crop;
    const top = crop ? Math.max(0, Math.floor(layout.heartY - 60)) : 0;
    const bottom = crop ? Math.min(H, Math.ceil(layout.base + H * 0.16)) : H;
    const height = Math.max(1, bottom - top);
    const scale = Math.min(devicePixelRatio || 1, card.profile.dpr);
    tree.style.top = crop ? top + "px" : "";
    tree.style.height = crop ? height + "px" : "";
    tree.width = Math.max(1, Math.round(W * scale));
    tree.height = Math.max(1, Math.round(height * scale));
    tg.setTransform(
      tree.width / W,
      0,
      0,
      tree.height / height,
      0,
      (-top * tree.height) / height,
    );
    if (crop) {
      treeEdgeFade = tg.createLinearGradient(0, top, 0, bottom);
      treeEdgeFade.addColorStop(0, "transparent");
      treeEdgeFade.addColorStop(0.08, "#000");
      treeEdgeFade.addColorStop(0.84, "#000");
      treeEdgeFade.addColorStop(1, "transparent");
    }
  }
  resize();
  addEventListener("resize", resize);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(resize);
    for (const element of [header, garden, $("#wish")])
      observer.observe(element);
  }
  if (document.fonts) document.fonts.ready.then(resize);
  const skyLayers = [1360, 362, 49].map((count, depth) =>
    Array.from({ length: count }, () => {
      const x = field();
      const lane = depth < 2 && field() < 0.42;
      const band = 0.63 - x * 0.29 + Math.sin(x * 6) * 0.115;
      return [
        x, lane ? clamp(band + (field() + field() - 1) * 0.28) : field(),
        field(), field() * T, field(),
      ];
    }),
  );
  const currents = Array.from({ length: 470 }, (_, i) => [
    i % 2, i % 3, field(), (field() + field() - 1), field(), field() * T,
  ]);
  const dust = Array.from({ length: 2040 }, () => [
    field() * T, field() ** 0.9, field(), field() * T,
  ]);
  const waveDust = Array.from({ length: 102 }, () => [field() * T, field(), field()]);
  const planeGlow = Array.from({ length: 62 }, () => [field(), field(), field(), field()]);
  const introTrail = Array.from({ length: 68 }, () => [field(), field() - 0.5, field(), field()]);
  const needleRadius = (h) => (1 - h) ** 0.93;
  const pine = Array.from({ length: 8100 }, () => {
    const h = field() ** 1.08;
    const a = field() * T;
    const tier = 0.88 + 0.12 * Math.cos(h * T * 6.7 + 0.47 * Math.sin(a * 4));
    const r = needleRadius(h) * tier * (0.95 + 0.05 * Math.cos(a * 7 - h * 8)) * (0.22 + 0.78 * field() ** 0.35);
    return [h, a, r, field(), field() * T, field(), field()];
  });
  const spiral = Array.from({ length: 1160 }, (_, i) => [i / 1160, field(), field() * T]);
  const heart = Array.from({ length: 400 }, () => {
    let a = field() * T;
    return [
      16 * Math.sin(a) ** 3,
      13 * Math.cos(a) -
        5 * Math.cos(2 * a) -
        2 * Math.cos(3 * a) -
        Math.cos(4 * a),
      field(),
      field() * T,
    ];
  });
  const warmLights = [
    ["#fff3fa", "#ffc6df", "#ff70b589", "#e3418624"],
    ["#fffaf5", "#ffe4dc", "#ffb6bc85", "#b8678729"],
    ["#fff5dc", "#ffe5b5", "#fcc17f7f", "#ce867025"],
  ];
  const winterLights = [
    ["#f1f3fc", "#dfe7f0", "#b0c4e089", "#98aabd24"],
    ["#fcfcff", "#f2f3fc", "#d6ddea85", "#a9aebe29"],
    ["#fffdf9", "#efedf1", "#cfd6e27f", "#abb7cb25"],
  ];
  const colorSteps = 32;
  const paletteCache = new Map();
  function paletteColor(warm, cold) {
    if (!paletteStep) return warm;
    const key = warm + cold + paletteStep;
    if (!paletteCache.has(key)) {
      const fraction = paletteStep / colorSteps;
      const color = warm.replace(/[\da-f]{2}/gi, (pair, offset) => {
        const from = parseInt(pair, 16);
        const to = parseInt(cold.slice(offset, offset + 2), 16);
        return Math.round(from + (to - from) * fraction).toString(16).padStart(2, "0");
      });
      paletteCache.set(key, color);
    }
    return paletteCache.get(key);
  }
  function makeLight(colors) {
    const texture = document.createElement("canvas");
    texture.width = texture.height = 48;
    const context = texture.getContext("2d");
    const gradient = context.createRadialGradient(24, 24, 0, 24, 24, 24);
    [0, 0.13, 0.28, 0.6].forEach((stop, i) => gradient.addColorStop(stop, colors[i]));
    gradient.addColorStop(1, "transparent");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 48, 48);
    return texture;
  }
  const lights = warmLights.map(makeLight);
  const winterSprites = [lights];
  let activeLights = lights;
  function updatePalette() {
    if (!winterSprites[paletteStep]) {
      winterSprites[paletteStep] = warmLights.map((colors, color) =>
        makeLight(colors.map((value, stop) => paletteColor(value, winterLights[color][stop]))),
      );
    }
    activeLights = winterSprites[paletteStep];
  }
  function light(g, x, y, r, a, color = 0, themed = false) {
    g.globalAlpha = clamp(a);
    const texture = (themed || g === tg ? activeLights : lights)[color];
    g.drawImage(texture, x - r, y - r, r * 2, r * 2);
  }
  const lightBatch = Array.from({ length: 15 }, () => []);
  function queueTreeLight(g, x, y, radius, alpha, color = 0) {
    if (alpha < 0.035) return;
    const tier = Math.min(4, Math.floor(alpha * 5));
    const core = Math.max(0.32, radius * 0.24);
    const points = lightBatch[color * 5 + tier];
    points.push(x - core, y - core, core * 2);
    // Sparse soft halos retain the glimmer without drawing a scaled image for
    // every particle on software Canvas implementations.
    if (radius > 2.6 && points.length % 24 === 3)
      light(g, x, y, radius, alpha * 0.72, color);
  }
  function flushTreeLights() {
    const colors = [paletteColor("#f393c1", "#c1cede"), paletteColor("#ffe4e9", "#e9ecf8"),
      paletteColor("#ffdbad", "#e7e7ed")];
    for (let i = 0; i < lightBatch.length; i++) {
      const points = lightBatch[i];
      if (!points.length) continue;
      tg.fillStyle = colors[Math.floor(i / 5)];
      tg.globalAlpha = 0.12 + (i % 5) * 0.15;
      tg.beginPath();
      for (let j = 0; j < points.length; j += 3)
        tg.rect(points[j], points[j + 1], points[j + 2], points[j + 2]);
      tg.fill();
      points.length = 0;
    }
  }
  const mistSprites = new Map();
  function mist(g, x, y, r, color, a) {
    let texture = mistSprites.get(color);
    if (!texture) {
      texture = document.createElement("canvas");
      texture.width = texture.height = 96;
      const context = texture.getContext("2d");
      const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, "transparent");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 96, 96);
      mistSprites.set(color, texture);
    }
    g.globalAlpha = a;
    g.drawImage(texture, x - r, y - r, r * 2, r * 2);
  }
  function burst(x, y, n = 30, includeBothShapes = false) {
    if (reducedMotion.matches) n = Math.min(8, n);
    for (let i = 0; i < n; i++) {
      let a = R() * T,
        v = 20 + R() * 100;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        t: motionTime,
        life: 0.6 + R() * 1.2,
        heart: includeBothShapes && i < 2 ? i === 0 : R() < 0.35,
      });
    }
    if (sparks.length > 500) sparks.splice(0, sparks.length - 500);
  }

  function paintMeteors(t) {
    if (reducedMotion.matches) return;
    const cycle = Math.floor((t + 5) / 11);
    const progress = ((t + 5) % 11) / 1.48;
    if (progress > 1) return;
    const mirror = cycle % 2 ? 1 : -1;
    const reach = Math.min(W * 0.29, 245);
    const x = W * (0.53 + mirror * 0.22) - mirror * progress * reach;
    const y = H * (0.20 + 0.06 * (cycle % 3)) + progress * Math.min(H * 0.15, 110);
    const tail = Math.min(W * 0.16, 104);
    const endX = x + mirror * tail;
    const endY = y - tail * 0.43;
    const gradient = sg.createLinearGradient(endX, endY, x, y);
    gradient.addColorStop(0, "transparent");
    gradient.addColorStop(1, paletteColor("#ffd8e8", "#dbe4ee"));
    const opacity = Math.sin(progress * Math.PI) * 0.63 * (1 - winter * 0.71);
    sg.globalAlpha = opacity;
    sg.lineWidth = 0.9;
    sg.strokeStyle = gradient;
    sg.beginPath();
    sg.moveTo(endX, endY);
    sg.lineTo(x, y);
    sg.stroke();
    light(sg, x, y, 6, opacity, 1, true);
  }

  function cacheSky(canvas, cold = false) {
    const scale = Math.min(card.profile.backdrop, 0.66);
    canvas.width = Math.max(1, Math.round(W * scale));
    canvas.height = Math.max(1, Math.round(H * scale));
    const g = canvas.getContext("2d", { alpha: false });
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    g.fillStyle = cold ? "#050607" : "#060408";
    g.fillRect(0, 0, W, H);
    const aspect = W / H;
    const hazeWidth = aspect < 0.85 ? W * 0.69 : W * 0.43;
    for (const [x, y, warm, silver, alpha] of [
      [0.08, 0.47, "#30101f", "#222529", 0.47], [0.84, 0.31, "#251225", "#232629", 0.55],
      [0.43, 0.69, "#290d1c", "#202326", 0.56], [0.96, 0.65, "#211120", "#1e2125", 0.40],
    ]) mist(g, x * W, y * H, hazeWidth, cold ? silver : warm, alpha);
    // Branches of the nebula create density without a bright fill behind the tree.
    const lean = quality >= 2;
    for (let i = 0; i < planeGlow.length; i += lean ? 2 : 1) {
      const [x, offset, size, brightness] = planeGlow[i];
      const center = (0.63 - x * 0.29 + Math.sin(x * 6) * 0.115) * H;
      const spread = (offset - 0.5) * H * 0.22;
      const color = i % 4 === 0
        ? (cold ? "#2d3034" : "#2c1931")
        : (cold ? "#272a2e" : "#331321");
      mist(g, x * W, center + spread, hazeWidth * (0.20 + size * 0.22),
        color, 0.023 + brightness * 0.073);
    }
    g.fillStyle = cold ? "#d9e0e7" : "#f4d2e4";
    for (let i = 0; i < skyLayers[0].length; i += lean ? 2 : 1) {
      const [x, y, radius, , brilliance] = skyLayers[0][i];
      g.globalAlpha = (0.073 + brilliance ** 2 * 0.35) * look.stars * (cold ? 0.32 : 1);
      const size = 0.45 + radius ** 4 * 1.38;
      g.fillRect(x * W, y * H, size, size);
    }
  }

  function paintAurora(t) {
    const width = W / H < 0.85 ? 0.78 : 0.57;
    for (let side = 0; side < 2; side++) {
      const center = (side ? 0.91 : 0.08) * W;
      const band = (side ? 0.31 : 0.51) * H;
      const span = width * W;
      const lean = quality >= 2;
      const bands = lean ? 9 : 17;
      const shift = Math.sin(t * 0.16 + side * 1.8);
      const sway = Math.cos(t * 0.11 + side);
      const fold = side ? 1 : -1;
      const gradient = sg.createLinearGradient(center - span / 2, band, center + span / 2, band);
      gradient.addColorStop(0, "transparent");
      gradient.addColorStop(0.3, paletteColor(side ? "#8c628e" : "#9a5d75", "#747d87"));
      gradient.addColorStop(0.63, paletteColor(side ? "#996585" : "#b1728b", "#8c949c"));
      gradient.addColorStop(1, "transparent");
      sg.strokeStyle = gradient;
      sg.lineCap = "round";
      sg.lineWidth = Math.max(2, H * (lean ? 0.014 : 0.0085));
      for (let i = 0; i < bands; i++) {
        const strand = i / bands;
        const y = band + (strand - 0.5) * H * 0.081;
        const lift = H * (0.061 + strand * 0.025);
        sg.globalAlpha = Math.sin(Math.PI * (strand + 0.02)) ** 1.8 *
          (0.020 + 0.004 * shift) * look.aurora * (1 - winter * 0.32);
        sg.beginPath();
        sg.moveTo(center - span * 0.5, y - fold * H * 0.09);
        sg.bezierCurveTo(
          center - span * 0.26, y + lift * fold,
          center + span * 0.02, y + lift * (0.46 + sway * 0.26),
          center + span * 0.18, y - lift * (0.9 + shift * 0.25),
        );
        sg.bezierCurveTo(center + span * 0.34, y - lift * (1.32 + shift * 0.45),
          center + span * 0.40, y + fold * H * 0.008, center + span * 0.5, y + fold * H * 0.023);
        sg.stroke();
      }
    }
  }

  // Approximate repeated refrain windows from the bundled recording. The
  // spectrum envelope supplies the smaller within-phrase changes.
  const refrains = [[15, 22, 28, 34]];
  const snowLayers = [
    { limit: 205, speed: 10, wind: 5, radius: 1.72, opacity: 0.47 },
    { limit: 102, speed: 20, wind: 11, radius: 4.35, opacity: 0.73 },
    { limit: 34, speed: 31, wind: 16, radius: 9.4, opacity: 0.70 },
  ];
  const snowTextures = [];
  function getSnowTextures() {
    if (snowTextures.length) return snowTextures;
    const dot = document.createElement("canvas");
    dot.width = dot.height = 30;
    const brush = dot.getContext("2d");
    const soft = brush.createRadialGradient(15, 15, 0, 15, 15, 15);
    soft.addColorStop(0, "#fbfdff");
    soft.addColorStop(0.33, "#eff4f9e0");
    soft.addColorStop(0.66, "#d6dfe955");
    soft.addColorStop(1, "transparent");
    brush.fillStyle = soft;
    brush.fillRect(0, 0, 30, 30);
    const crystal = document.createElement("canvas");
    crystal.width = crystal.height = 36;
    const ink = crystal.getContext("2d");
    ink.translate(18, 18);
    ink.strokeStyle = "#f5f9fc";
    ink.lineWidth = 1.8;
    ink.lineCap = "round";
    ink.beginPath();
    for (let arm = 0; arm < 6; arm++) {
      ink.moveTo(0, 0);
      ink.lineTo(0, -15);
      ink.moveTo(-4, -11);
      ink.lineTo(0, -7);
      ink.lineTo(4, -11);
      ink.moveTo(-2.5, -7);
      ink.lineTo(0, -4);
      ink.lineTo(2.5, -7);
      ink.rotate(T / 6);
    }
    ink.stroke();
    snowTextures.push(dot, crystal);
    return snowTextures;
  }

  function winterAt(time) {
    if (time <= 15 || reducedMotion.matches) return 0;
    let phase = 0;
    for (const [start, peak, fade, end] of refrains) {
      if (time >= start && time < end) {
        phase = smooth(start, peak, time) * (1 - smooth(fade, end, time));
        break;
      }
    }
    const level = (spectrumAt(time) + spectrumAt(time - 0.15) + spectrumAt(time - 0.3)) / 3;
    return phase * (0.96 + 0.04 * level);
  }

  function snowCount(layer) {
    return Math.floor(layer.limit * card.profile.backdrop ** 1.35);
  }

  function paintSnow(time, amount) {
    if (!amount) return;
    const [dot, crystal] = getSnowTextures();
    const { treeHeight, heartY, base } = layout;
    const half = W / 2;
    const wrap = (value, span) => ((value % span) + span) % span;
    for (let depth = 0; depth < snowLayers.length; depth++) {
      const layer = snowLayers[depth];
      const count = snowCount(layer);
      for (let i = 0; i < count; i++) {
        const [startX, startY, size, phase, tint] = skyLayers[depth][i];
        const wind = layer.wind * (time * (0.35 + tint * 0.44) +
          Math.sin(time * 0.39 + phase) * 1.7);
        const x = wrap(startX * W + wind, W);
        const y = wrap(startY * H + time * layer.speed * (0.77 + tint * 0.46), H);
        const distance = Math.abs(x - half);
        const protectsCaption = y < heartY || y > base + H * 0.055;
        const shield = protectsCaption
          ? smooth(Math.min(W * 0.22, 200), Math.min(W * 0.48, 330), distance)
          : smooth(treeHeight * 0.29, treeHeight * 0.60, distance);
        const opacity = amount * layer.opacity * (0.24 + 0.76 * shield) *
          Math.sin(Math.PI * y / H) ** 0.53 * (0.56 + tint * 0.44);
        const radius = layer.radius * (0.61 + size * 0.85);
        sg.globalAlpha = opacity;
        if (depth === 0) {
          sg.fillStyle = "#e0e6eb";
          sg.fillRect(x, y, radius, radius);
        } else if ((depth === 2 && i % 2 === 0 || depth === 1 && i % 5 === 0) && shield > 0.25) {
          sg.save();
          sg.translate(x, y);
          sg.rotate(phase + time * (tint - 0.46) * 0.38);
          sg.drawImage(crystal, -radius, -radius, radius * 2, radius * 2);
          sg.restore();
        } else {
          sg.drawImage(dot, x - radius, y - radius, radius * 2, radius * 2);
        }
      }
    }
  }

  function paintDepth(t) {
    const count = quality === profiles.length - 1 ? 0.47 : card.profile.backdrop;
    const lightGold = paletteColor("#ffd9ad", "#e2e5ed");
    const lightRose = paletteColor("#f4c6e0", "#d7dee9");
    const glint = paletteColor("#ffe7ef", "#e4edf8");
    for (let depth = 1; depth < skyLayers.length; depth++) {
      const near = depth === 2;
      const points = skyLayers[depth];
      const remaining = 1 - winter * (near ? 0.72 : 0.59);
      for (let i = 0; i < points.length * count; i++) {
        const [px, py, size, phase, tint] = points[i];
        const sway = (near ? 23 : 9) * Math.sin(t * (near ? 0.18 : 0.085) + phase);
        const x = (px * W + sway + mouse[0] * (near ? 23 : 10) + W) % W;
        const y = (py * H + t * (near ? 4.8 + size * 4 : 1.2 + size * 1.6) + mouse[1] * (near ? 17 : 6) + H) % H;
        const fade = Math.sin(Math.PI * y / H) ** 0.38;
        // Fade points individually before skipping them, so snowfall takes over without a pop.
        const visibility = smooth(0, 0.20, remaining - i / (points.length * count) + 0.20);
        if (visibility === 0) break;
        const twinkle = (0.68 + 0.32 * Math.sin(t * (0.68 + size) + phase)) *
          visibility * (1 - winter * 0.53);
        const gold = tint > 0.92 ? 2 : tint > 0.46 ? 1 : 0;
        if (near || size > 0.65) {
          light(sg, x, y, near ? 3.8 + size * 7 : 2.1 + size * 3.9,
            fade * twinkle * look.stars * (near ? 0.20 + energy * 0.06 : 0.67), gold, true);
        } else {
          sg.fillStyle = gold === 2 ? lightGold : lightRose;
          sg.globalAlpha = fade * twinkle * look.stars * (0.22 + size * 0.48);
          sg.fillRect(x, y, 0.5 + size * 1.2, 0.5 + size * 1.2);
        }
        if (!near && size > 0.955) {
          const arm = 2.6 + 1.32 * look.glint;
          sg.globalAlpha = fade * twinkle * 0.63 * look.glint;
          sg.fillStyle = glint;
          sg.fillRect(x - arm, y - 0.26, 2 * arm, 0.52);
          sg.fillRect(x - 0.26, y - arm, 0.52, 2 * arm);
        }
      }
    }
  }

  function paintCurrents(t) {
    const portrait = W / H < 0.85;
    const lean = quality >= 2;
    const reach = W * (portrait ? 0.45 : 0.5);
    const count = currents.length * card.profile.backdrop;
    const currentColors = [paletteColor("#d78ea9", "#b3c3dc"), paletteColor("#ebc0de", "#d8e1f3")];
    const glint = paletteColor("#f9e2da", "#e6edf5");
    for (let i = 0; i < count; i++) {
      const [side, layer, start, offset, size, phase] = currents[i];
      const direction = side ? 1 : -1;
      const u = ((start + direction * t * (0.012 + layer * 0.006) + mouse[0] * 0.026) % 1 + 1) % 1;
      const fade = Math.sin(u * Math.PI) ** 0.72;
      const x = W / 2 + direction * (W * (portrait ? 0.09 : 0.12) + u * reach);
      const arc = Math.sin(u * 4.7 - 0.8 + layer * 0.27 + t * (0.06 + layer * 0.008));
      const section = side ? 0.31 + layer * 0.087 : 0.42 + layer * 0.07;
      const separation = (layer - 1) * fade * (portrait ? 0.005 : 0.009);
      const y = H * (section + separation + arc * (0.055 + layer * 0.006) + offset * (0.08 + layer * 0.035))
        + Math.sin(t * 0.29 + phase) * (3 + layer);
      const twinkle = 0.72 + 0.28 * Math.sin(t * (0.8 + layer * 0.17) + phase);
      // Separate the lanes and put a little more light into the middle distance.
      const laneLight = layer === 1 ? 1 + smooth(0.32, 0.68, u) * 0.14 : 0.968;
      const alpha = fade * twinkle * look.stream * laneLight *
        (0.17 + size ** 1.4 * 0.53) * (1 - winter * 0.73);
      if (!lean && size > 0.74) {
        light(sg, x, y, 2 + size * 4.4, alpha * 0.96, size > 0.95 ? 2 : 0, true);
        if (size > 0.967) {
          const arm = 1.8 + 1.4 * look.glint;
          sg.globalAlpha = alpha * look.glint * 0.62;
          sg.fillStyle = glint;
          sg.fillRect(x - arm, y - 0.2, 2 * arm, 0.4);
          sg.fillRect(x - 0.2, y - arm, 0.4, 2 * arm);
        }
      } else {
        sg.globalAlpha = alpha;
        sg.fillStyle = currentColors[layer === 2 ? 1 : 0];
        sg.fillRect(x, y, 0.58 + size * 1.2, 0.52 + size * 0.75);
      }
    }
    if (reducedMotion.matches || lean) return;
    const clock = t + 3.7;
    const phase = (clock % 8.7) / 2.7;
    if (phase > 1) return;
    const side = Math.floor(clock / 8.7) % 2 ? 1 : -1;
    const length = Math.min(W * 0.15, 143);
    const x = W * (0.5 + side * (0.18 + phase * 0.3));
    const y = H * (side > 0 ? 0.40 : 0.56) - H * Math.sin(phase * 2.15) * 0.068;
    const from = x - side * length;
    const tail = sg.createLinearGradient(from, y + 13, x, y);
    tail.addColorStop(0, "transparent");
    tail.addColorStop(1, paletteColor("#eb9cc6", "#d7e2f4"));
    sg.globalAlpha = Math.sin(phase * Math.PI) ** 1.8 * look.stream * 0.37 * (1 - winter * 0.75);
    sg.strokeStyle = tail;
    sg.lineWidth = 0.83;
    sg.beginPath();
    sg.moveTo(from, y + 13);
    sg.quadraticCurveTo(x - side * length * 0.3, y + 5, x, y);
    sg.stroke();
    light(sg, x, y, 4.3, sg.globalAlpha * 1.3, 0, true);
  }

  function paintGround(t, elapsed) {
    const { base, treeHeight } = layout;
    const cx = W / 2;
    const y = base + Math.min(13, H * 0.012);
    const span = Math.max(W * 0.83, treeHeight * 0.87);
    const depth = Math.min(H * 0.21, treeHeight * 0.51);
    const presence = 0.33 + smooth(1.18, 3.78, elapsed) * 0.67;
    const scale = 0.86 + presence * 0.14;
    const lean = quality >= 2;
    sg.save();
    sg.translate(cx, y);
    sg.scale(1, 0.26);
    mist(sg, 0, 23, span * 0.78, paletteColor("#4c1e37", "#3f454d"), presence * look.ground * 0.20);
    mist(sg, 0, 4, treeHeight * 0.59, paletteColor("#965071", "#6c737b"), presence * look.ground * (0.26 + energy * 0.06));
    sg.restore();
    const dustColors = [paletteColor("#d893b8", "#bfc8dc"),
      paletteColor("#ffe0ed", "#e4eaf4"), paletteColor("#ffe0b7", "#e8eaf5")];
    for (let i = 0; i < dust.length * card.profile.backdrop; i += lean ? 2 : 1) {
      const [angle, radius, weight, phase] = dust[i];
      const a = angle + t * (0.06 - radius * 0.036) + radius * 3.2;
      const forward = Math.sin(a);
      const side = Math.cos(a);
      const perspective = 1 / (1 - forward * radius * 0.37);
      const outer = smooth(0.29, 0.77, Math.abs(side) * radius);
      const x = cx + side * span * radius * scale * perspective * (1 + 0.047 * outer);
      const py = y + forward * depth * radius * perspective - weight * (3 + 7 * radius)
        + Math.sin(t * 0.41 + phase) * outer * (0.6 + weight * 2.2);
      const falloff = Math.sin(Math.PI * Math.min(0.999, 0.04 + radius)) ** 0.5;
      const depthLight = 0.982 + outer * weight * 0.14;
      const alpha = falloff * presence * look.ground * depthLight *
        (0.18 + 0.49 * weight) * (0.73 + 0.27 * Math.sin(t * 0.9 + phase));
      const color = weight > 0.94 ? 2 : weight > 0.75 ? 1 : 0;
      if (!lean && weight > 0.78) {
        light(sg, x, py, 1.9 + perspective * weight * 3.1, alpha * 0.99, color, true);
      } else {
        sg.globalAlpha = alpha;
        sg.fillStyle = dustColors[color];
        const size = (0.49 + weight * 0.58) * perspective;
        sg.fillRect(x, py, size, size);
      }
    }
    if (!started) return;
    const impact = elapsed - 1.56;
    for (let i = 0; i < 3; i++) {
      const age = impact - i * (impact < 3.2 ? 0.51 : 1.75);
      if (age < 0) break;
      const u = (age / 5.8) % 1;
      const swell = 1 - (1 - u) ** 1.35;
      const intensity = Math.sin(u * Math.PI) * look.ground * (impact < 2.7 ? 0.88 : 0.48);
      for (let j = 0; j < waveDust.length; j += lean ? 3 : 1) {
        const [turn, jitter, size] = waveDust[(j + i * 26) % waveDust.length];
        const a = turn + i * 0.35 + t * 0.06;
        const forward = Math.sin(a);
        const perspective = 1 / (1 - forward * swell * 0.24);
        const px = cx + Math.cos(a) * span * (0.035 + swell * 0.91 + jitter * u * 0.04) * perspective;
        const py = y + forward * depth * (0.051 + swell * 0.76) * perspective
          + (jitter - 0.5) * (1.5 + u * 9);
        const alpha = intensity * (0.25 + size * 0.65) * (0.71 + forward * 0.22);
        light(sg, px, py, 1.05 + size * 3.25, alpha, size > 0.82 ? 1 : 0, true);
      }
    }
  }

  function paintArrival(elapsed) {
    const time = elapsed - 0.16;
    if (time < 0 || time > 2.15) return;
    const { base } = layout;
    const end = 1.42;
    const xAt = (u) => W * (0.50 - 0.59 * (1 - u) ** 1.65 + 0.10 * Math.sin(u * Math.PI));
    const yAt = (u) => H * (0.29 - 0.13 * Math.sin(u * Math.PI)) + (base - H * 0.29) * u ** 2.35;
    const u = clamp(time / end);
    const x = xAt(u);
    const y = yAt(u);
    const fade = smooth(0, 0.3, u) * (1 - smooth(end + 0.025, end + 0.5, time));
    for (const [lag, spread, size, shimmer] of introTrail) {
      const point = Math.max(0, u - lag ** 1.65 * 0.33);
      const tail = 1 - lag;
      light(sg, xAt(point) + spread * Math.min(H * 0.067, 51) * lag,
        yAt(point) + spread * Math.min(H * 0.054, 42) * (0.28 + lag),
        1.8 + size * 5.9 * tail, fade * tail ** 1.45 * (0.48 + shimmer * 0.5), shimmer > 0.91 ? 2 : 0);
    }
    mist(sg, x, y, 64 + 21 * u, "#a24d75", fade * 0.46);
    light(sg, x, y, 12 + 5 * u, fade, 1);
    const impact = 1 - smooth(end, end + 0.69, time);
    if (time >= end) mist(sg, x, y, 84 + 65 * (1 - impact), "#d883a1", impact * 0.43);
  }

  function paintSky(t, elapsed) {
    const blend = clamp(winter / 0.96);
    const x = 3 * Math.sin(t * 0.091) + mouse[0] * 3;
    const y = 3 * Math.cos(t * 0.079) + mouse[1] * 3;
    sg.globalAlpha = 1;
    sg.globalCompositeOperation = "source-over";
    if (blend < 1) {
      if (!skyCache.width) cacheSky(skyCache);
      sg.drawImage(skyCache, x - 7, y - 7, W + 14, H + 14);
    }
    if (blend > 0) {
      if (!winterSkyCache.width) cacheSky(winterSkyCache, true);
      sg.globalAlpha = blend;
      sg.drawImage(winterSkyCache, x - 7, y - 7, W + 14, H + 14);
    }
    sg.globalCompositeOperation = "screen";
    paintAurora(t);
    const audioTime = track.currentTime;
    const snow = blend * (0.85 + 0.15 * spectrumAt(audioTime));
    paintDepth(t);
    paintCurrents(t);
    paintGround(t, elapsed);
    paintMeteors(t);
    paintSnow(audioTime, snow);
    if (started) paintArrival(elapsed);
    sg.globalCompositeOperation = "source-over";
  }

  function paintTree(t, e) {
    fitFallbackTree(e);
    const lean = quality === profiles.length - 1;
    const particle = lean ? queueTreeLight : light;
    const { base, treeHeight: height, heartY } = layout;
    const cx = W / 2;
    const radius = height * 0.538;
    const rotation = e * 0.115 + angle;
    const reveal = smooth(3.13, 6.04, e);
    const heartLight = smooth(5.62, 6.76, e);
    tg.clearRect(0, 0, W, H);
    tg.globalCompositeOperation = "lighter";
    function project(h, angle, radiusFraction, lift = 1) {
      const z = Math.sin(angle) * radiusFraction;
      const k = 1 / (1 - z * 0.16);
      return [
        cx + Math.cos(angle) * radius * radiusFraction * k,
        base - h * height * k * lift + z * radius * 0.12,
      ];
    }
    if (e >= 1.36) {
      const limit = pine.length * (lean ? 0.25 : card.profile.backdrop);
      for (let i = 0; i < limit; i++) {
        const [h, a, r, size, phase, tint, drift] = pine[i];
        const form = smooth(1.46 + h * 1.22 + drift * 0.35, 3.56 + h * 1.37, e);
        const fade = smooth(1.36 + tint * 0.43, 2.1 + tint * 0.43, e);
        const [x, y] = project(h, a + rotation + (1 - form) * (1.1 + drift * 0.55),
          r * (1 + (1 - form) * (1.12 + drift * 0.68)), form);
        const color = tint > 0.94 ? 2 : tint > look.pearlCut + 0.07 ? 1 : 0;
        const twinkle = 0.71 + 0.29 * Math.sin(t * (1.08 + drift * 2) + phase);
        const opacity = fade * twinkle * (0.29 + 0.50 * form) * (1 + energy * 0.13) *
          (1 - 0.7 * smooth(0.76, 1, h));
        const pearl = color === 1 && tint > 0.8 && drift > 0.77
          ? 1 + 0.13 * (1 - smooth(0.7, 0.95, h))
          : 1;
        particle(tg, x + Math.sin(t * 0.83 + phase) * 2, y, 1.3 + size ** 5 * 3.8,
          opacity * (color === 1 ? look.treeLight * 0.88 * pearl : 0.88), color);
        if (i % (lean ? 17 : 8) === 0 && e > 2.1) {
          const reflect = 0.17 * Math.exp(-h * 4) * smooth(2.1, 4.9, e);
          particle(tg, x + 5 * Math.sin(phase + t), base + (base - y) * 0.32 + 5,
            1.2 + size * 1.7, opacity * reflect, color);
        }
      }
    }
    if (e >= 3.05) {
      const strength = smooth(3.05, 3.48, e);
      for (let i = 0; i < spiral.length; i += lean ? 3 : 1) {
        const [h, size, phase] = spiral[i];
        if (h > reveal + 0.018) break;
        const a = h * T * 4.6 + rotation;
        const tail = size < 0.23;
        const [x, y] = project(h, a, needleRadius(h) + 0.016);
        const front = 0.75 + 0.25 * Math.sin(a);
        const pulse = 0.78 + 0.22 * Math.sin(h * 54 - t * 2.65 + phase * 0.27);
        const alpha = smooth(h - 0.04, h + 0.018, reveal) * strength * front * pulse *
          (1 - 0.72 * smooth(0.77, 1, h));
        particle(tg, x + (tail ? Math.sin(phase) * 3 : 0),
          y + (tail ? Math.cos(phase) * 5 : 0), tail ? 2.3 : 2.5 + size * 2.05,
          alpha * (tail ? look.ribbonHalo * 1.45 : look.ribbonCore * 0.66 + energy * 0.11), tail ? 0 : 1);
      }
    }
    if (heartLight > 0) {
      const k = height * 0.00375 * (1 + 0.028 * Math.sin(t * 1.65));
      const hy = heartY + 2 * k;
      const breath = 0.88 + 0.12 * Math.sin(t * 1.65);
      mist(tg, cx, hy, 62, paletteColor("#b04477", "#8395b1"), heartLight * breath * look.bloomStrength * 0.35);
      for (let i = 0; i < heart.length; i += lean ? 2 : 1) {
        const [x, y, size, phase] = heart[i];
        particle(tg, cx + x * k, hy - y * k, 1.65 + size * 2.15,
          (0.61 + 0.37 * Math.sin(t * 1.8 + phase)) * heartLight * breath, i % 3 === 0 ? 0 : 1);
      }
    }
    if (lean) flushTreeLights();
    if (treeCropped) {
      tg.globalCompositeOperation = "destination-in";
      tg.globalAlpha = 1;
      tg.fillStyle = treeEdgeFade;
      tg.fillRect(0, 0, W, H);
    }
    tg.globalCompositeOperation = "source-over";
  }
  const revealPoints = Array.from({ length: 90 }, (_, i) => {
    const edge = (i % 10), at = (Math.floor(i / 10) + 0.3) / 9;
    const corner = (index) => {
      const angle = index * Math.PI / 5 - Math.PI / 2;
      const radius = index % 2 ? 0.47 : 1;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    };
    const [x1, y1] = corner(edge), [x2, y2] = corner(edge + 1);
    return [x1 + (x2 - x1) * at, y1 + (y2 - y1) * at, i * 2.39996,
      0.32 + (i * 0.38197 % 1) * 0.68];
  });
  function paintStarReveal(t) {
    const age = t - starReveal;
    const converge = smooth(0.22, 1.04, age);
    const alpha = smooth(0, 0.32, age) * (1 - smooth(1.17, 1.62, age));
    const [pearl] = getSnowTextures();
    const centerX = W * 0.5, centerY = H * 0.48;
    const radius = Math.min(W, H) * 0.162;
    const bloom = smooth(0.86, 1.12, age) * (1 - smooth(1.13, 1.58, age));
    for (let i = 0; i < revealPoints.length; i += quality >= 2 ? 2 : 1) {
      const [sx, sy, angle, spread] = revealPoints[i];
      const x = centerX + (1 - converge) * Math.cos(angle) * W * 0.51 * spread + converge * sx * radius;
      const y = centerY + (1 - converge) * Math.sin(angle) * H * 0.48 * spread + converge * sy * radius;
      const size = 2 + spread * 3.3;
      mg.globalAlpha = alpha * (0.30 + 0.45 * spread);
      mg.drawImage(pearl, x - size, y - size, size * 2, size * 2);
    }
    if (bloom > 0) {
      mg.font = `${radius * 0.66}px Georgia`;
      mg.textAlign = "center";
      mg.textBaseline = "middle";
      mg.globalAlpha = bloom * 0.68;
      mg.fillStyle = paletteColor("#ffd7eb", "#f1f6fc");
      mg.fillText("♡", centerX, centerY + radius * 0.09);
    }
  }
  function paintMagic(t) {
    mg.clearRect(0, 0, W, H);
    mg.globalCompositeOperation = "lighter";
    mg.textAlign = "start";
    mg.textBaseline = "alphabetic";
    sparks = sparks.filter((p) => t - p.t < p.life);
    for (const p of sparks) {
      let d = t - p.t,
        x = p.x + (reducedMotion.matches ? 0 : p.vx * d),
        y = p.y + (reducedMotion.matches ? 0 : p.vy * d + 24 * d * d),
        a = clamp(1 - d / p.life);
      if (p.heart) {
        if (winter < 1) {
          mg.globalAlpha = a * (1 - winter);
          mg.font = "13px Georgia";
          mg.fillStyle = paletteColor("#ffb6db", "#edf3fc");
          mg.fillText("♡", x, y);
        }
        if (winter > 0) {
          const [, crystal] = getSnowTextures();
          mg.globalAlpha = a * winter;
          mg.drawImage(crystal, x - 4, y - 4, 8, 8);
        }
      } else light(mg, x, y, 4, a, 0, true);
    }
    if (starReveal !== null) paintStarReveal(t);
    mg.globalCompositeOperation = "source-over";
    hadSparks = sparks.length > 0 || starReveal !== null;
  }
  function updateQuality(delta, elapsed) {
    if (elapsed < 3 || reducedMotion.matches) return;
    sampleTime += delta;
    sampleFrames++;
    if (sampleTime < 2200) return;
    renderFPS = Math.round((1000 * sampleFrames) / sampleTime);
    sampleTime = sampleFrames = 0;
    const floor = quality === 0 ? 48 : quality === 1 ? 39 : 25;
    slowWindows = renderFPS < floor ? slowWindows + 1 : 0;
    if (
      (slowWindows >= 2 || renderFPS < floor * 0.55) &&
      quality < profiles.length - 1
    ) {
      quality++;
      slowWindows = 0;
      resize();
    } else if (
      slowWindows >= 2 &&
      quality === profiles.length - 1 &&
      renderFPS < 19 &&
      card.bloom &&
      card.stop3D
    ) {
      card.stop3D();
      slowWindows = 0;
    }
  }
  function nextFrameAt(previous, now, fps) {
    const interval = 1000 / fps;
    return previous
      ? Math.max(previous + interval, now + interval * 0.3)
      : now + interval;
  }
  function spectrumAt(seconds) {
    const envelope = window.christmasMusicEnvelope;
    if (!envelope) return 0;
    const position = seconds * envelope.rate;
    const index = Math.min(Math.floor(position), envelope.data.length - 1);
    const next = Math.min(index + 1, envelope.data.length - 1);
    return (envelope.data[index] +
      (envelope.data[next] - envelope.data[index]) * (position % 1)) / 255;
  }

  function frame(ms) {
    frameTicket = 0;
    if (document.hidden) return;
    const delta = lastTick ? ms - lastTick : 0;
    lastTick = ms;
    motionTime += delta / 1000;
    const e = card.elapsed;
    const t = reducedMotion.matches ? 0 : motionTime;
    if (started) updateQuality(delta, e);
    const musicLevel = track.paused ? 0 : spectrumAt(track.currentTime);
    winter = winterAt(track.currentTime);
    const shade = Math.round(clamp(winter / 0.96) * colorSteps);
    if (paletteStep !== shade) {
      paletteStep = shade;
      updatePalette();
      garden.style.setProperty("--reflection", paletteColor("#f2a5bd48", "#d7e6f448"));
      garden.style.setProperty("--bunny-aura", paletteColor("#f9acd43c", "#e3edf73c"));
      garden.style.setProperty("--gift-aura", paletteColor("#ed86c570", "#d4e0ee70"));
      garden.style.setProperty("--opened-aura", paletteColor("#ffc9cc6e", "#e2edf76e"));
      garden.style.setProperty("--opened-compact-aura", paletteColor("#ffdeae", "#dce8f3"));
      garden.style.setProperty("--opened-filter", paletteColor("#edbdd6", "#dde8f2"));
    }
    energy += (musicLevel - energy) * (1 - Math.exp(-delta / 95));
    angle += (target - angle) * 0.05;
    const revealed = started && e >= 6.05;
    const grown = started && e >= 6.42;
    if (document.body.classList.contains("revealed") !== revealed) {
      document.body.classList.toggle("revealed", revealed);
    }
    if (garden.inert === grown) {
      garden.inert = !grown;
      document.body.classList.toggle("grown", grown);
    }
    if (ms + 1 >= nextSky) {
      paintSky(t, e);
      nextSky = reducedMotion.matches
        ? Infinity
        : nextFrameAt(nextSky, ms, card.profile.sky);
    }
    if (started && ms + 1 >= nextTree) {
      if (card.playFrame) card.playFrame();
      if (rendererMode === "canvas") paintTree(t, e);
      treeFrames++;
      const fps =
        rendererMode === "canvas"
          ? Math.min(30, card.profile.fps)
          : card.profile.fps;
      nextTree =
        reducedMotion.matches && e >= 10
          ? Infinity
          : nextFrameAt(nextTree, ms, fps);
    }
    if (starReveal !== null && motionTime - starReveal >= 1.62) {
      starReveal = null;
      openLetter(...starLetter, "easter");
    }
    if ((sparks.length || hadSparks || starReveal !== null) && ms >= nextMagic) {
      paintMagic(motionTime);
      nextMagic = ms + (handheld ? 30 : 14);
    }
    frameTicket = requestAnimationFrame(frame);
  }
  function wake() {
    lastTick = sampleTime = sampleFrames = 0;
    nextSky = nextTree = 0;
    if (!document.hidden && !frameTicket)
      frameTicket = requestAnimationFrame(frame);
  }
  function sleep() {
    cancelAnimationFrame(frameTicket);
    frameTicket = 0;
    drag = null;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) sleep();
    else wake();
  });
  addEventListener("pagehide", sleep);
  addEventListener("pageshow", wake);
  if (reducedMotion.addEventListener)
    reducedMotion.addEventListener("change", wake);
  garden.inert = true;
  wake();
  const musicButton = $("#music"),
    status = $("#status"),
    world = $("#world"),
    cover = $("#cover"),
    dialog = $("#letter"),
    shade = $("#dialogShade"),
    closeButton = $("#close"),
    wishForm = document.forms["christmas-wish"],
    wishInput = $("#wishInput"),
    wishFeedback = $("#wishFeedback"),
    wishSend = $("#sendWish");
  let dialogTrigger,
    playAfterSeek = false;
  function syncMusic() {
    musicButton.textContent = track.paused ? "♫ 播放" : "♫ 暂停";
  }
  function audioError(error) {
    syncMusic();
    if (!error || error.name !== "AbortError")
      status.textContent = "音乐未能播放，请点击音乐按钮重试";
  }
  function playAudio() {
    status.textContent = "";
    try {
      if (track.error) track.load();
      const playback = track.play();
      if (playback) playback.catch(audioError);
    } catch (error) {
      audioError(error);
    }
  }
  function rewindAudio(fromGesture = false) {
    if (track.currentTime <= 0.01) {
      playAudio();
      return;
    }
    playAfterSeek = true;
    try {
      track.currentTime = 0;
    } catch {
      playAfterSeek = false;
      playAudio();
      return;
    }
    if (fromGesture) playAudio();
  }
  ["play", "pause", "ended"].forEach((event) =>
    track.addEventListener(event, syncMusic),
  );
  track.addEventListener("playing", () => {
    syncMusic();
    status.textContent = "";
  });
  track.addEventListener("ended", () => rewindAudio());
  track.addEventListener("seeked", () => {
    if (!playAfterSeek) return;
    playAfterSeek = false;
    // Some media backends pause while returning from the end of the file.
    if (track.paused) playAudio();
  });
  track.addEventListener("error", () => audioError());
  $("#open").onclick = () => {
    if (started) return;
    started = true;
    start = motionTime;
    document.body.classList.add("started");
    resize();
    world.removeAttribute("inert");
    $("#open").blur();
    cover.classList.add("closed");
    cover.setAttribute("aria-hidden", "true");
    cover.setAttribute("inert", "");
    $("#open").tabIndex = -1;
    playAudio();
    wake();
  };
  musicButton.onclick = () => {
    if (playAfterSeek) {
      playAfterSeek = false;
      track.pause();
      syncMusic();
    } else if (track.paused) playAudio();
    else {
      track.pause();
      syncMusic();
    }
  };
  $("#replay").onclick = () => {
    start = motionTime;
    target = angle = 0;
    starHits = 0;
    starReveal = null;
    rewindAudio(true);
    wake();
  };

  const fullButton = $("#full"),
    restoreButton = $("#restore"),
    controlsToggle = $("#controlsToggle");
  controlsToggle.onclick = () => {
    const open = controlsToggle.getAttribute("aria-expanded") === "true";
    controlsToggle.setAttribute("aria-expanded", String(!open));
  };
  controlsToggle.closest("nav").addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || controlsToggle.getAttribute("aria-expanded") !== "true") return;
    controlsToggle.setAttribute("aria-expanded", "false");
    controlsToggle.focus();
  });
  const fullscreenElement = () =>
    document.fullscreenElement || document.webkitFullscreenElement;
  const syncFullscreen = () => {
    fullButton.textContent = fullscreenElement() ? "⛶ 退出全屏" : "⛶ 全屏";
  };
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("webkitfullscreenchange", syncFullscreen);
  function immersive(active) {
    document.body.classList.toggle("immersive", active);
    restoreButton.hidden = !active;
    if (active) controlsToggle.setAttribute("aria-expanded", "false");
    const returnFocus = controlsToggle.getClientRects().length ? controlsToggle : $("#hide");
    (active ? restoreButton : returnFocus).focus({ preventScroll: true });
  }
  fullButton.onclick = async () => {
    const root = document.documentElement;
    try {
      if (fullscreenElement()) {
        await (document.exitFullscreen || document.webkitExitFullscreen).call(
          document,
        );
      } else {
        const request = root.requestFullscreen || root.webkitRequestFullscreen;
        if (!request) return immersive(true);
        const fallback = setTimeout(() => {
          if (!fullscreenElement()) immersive(true);
        }, 1500);
        try {
          const pending = request.call(root);
          if (pending) {
            await pending;
            if (!fullscreenElement()) immersive(true);
            clearTimeout(fallback);
          }
        } catch (error) {
          clearTimeout(fallback);
          throw error;
        }
      }
      syncFullscreen();
      status.textContent = "";
    } catch {
      immersive(true);
    }
  };
  $("#hide").onclick = () => immersive(true);
  restoreButton.onclick = () => immersive(false);

  const gifts = [
      ["一只专属兔兔 ♡", "送你一只不会融化的小兔兔。"],
      ["一封圣诞信", "圣诞快乐！愿每一天都有温暖的光。"],
      ["一个圣诞愿望 ✧", "把一个小愿望留给今年的星空吧。"],
    ];
    const starLetter = ["抓到一颗属于你的星星啦！✨", "愿星光陪伴你的每一天。"];

  const letterScroll = $("#letterScroll");
  function openLetter(title, body, kind) {
    if (dialog.hasAttribute("open")) return;
    $("#letterTitle").textContent = title;
    $("#letterMessage").textContent = body;
    dialog.dataset.kind = kind;
    wishForm.hidden = kind !== "wish";
    dialogTrigger = document.activeElement;
    document.body.classList.add("letter-open");
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
      dialog.setAttribute("aria-modal", "true");
      dialog.classList.add("dialog-fallback");
      shade.hidden = false;
      world.setAttribute("inert", "");
    }
    letterScroll.scrollTop = 0;
    closeButton.focus({ preventScroll: true });
  }
  function restoreFocus() {
    document.body.classList.remove("letter-open");
    if (dialogTrigger) dialogTrigger.focus({ preventScroll: true });
    dialogTrigger = null;
  }
  function closeLetter() {
    if (
      typeof dialog.close === "function" &&
      !dialog.classList.contains("dialog-fallback")
    ) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
      dialog.removeAttribute("aria-modal");
      shade.hidden = true;
      world.removeAttribute("inert");
      restoreFocus();
    }
  }
  dialog.addEventListener("close", restoreFocus);
  if (window.visualViewport) {
    const fitDialog = () => {
      dialog.style.setProperty(
        "--dialog-max-height",
        Math.floor(window.visualViewport.height * 0.86) + "px",
      );
    };
    window.visualViewport.addEventListener("resize", fitDialog);
    fitDialog();
  }
  closeButton.onclick = closeLetter;
  shade.onclick = closeLetter;
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      closeLetter();
  });
  dialog.addEventListener("keydown", (event) => {
    if (!dialog.classList.contains("dialog-fallback")) return;
    if (event.key === "Escape") closeLetter();
    if (event.key !== "Tab") return;
    const focusable = [closeButton, letterScroll, wishInput, wishSend].filter(
      (element) => element.getClientRects().length && !element.disabled,
    );
    const first = focusable[0],
      last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const offline = document.body.hasAttribute("data-offline");
  let sending = false,
    wishSent = false;
  wishInput.addEventListener("input", () => {
    wishInput.setCustomValidity("");
    if (!sending && !wishSent) {
      wishFeedback.textContent = "";
      wishFeedback.removeAttribute("data-result");
      wishSend.textContent = offline ? "复制愿望 ♡" : "送给星空 ♡";
    }
  });
  wishForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending || wishSent) return;
    const wish = wishInput.value.trim();
    if (!wish) {
      wishInput.setCustomValidity("请先写下一个愿望。");
      wishInput.reportValidity();
      return;
    }
    if (offline) {
      let copied = false;
      try {
        await navigator.clipboard.writeText(wish);
        copied = true;
      } catch {
        wishInput.focus();
        wishInput.select();
        try {
          copied = document.execCommand("copy");
        } catch {
          // The selected text is available for the system's manual copy menu.
        }
      }
      wishFeedback.textContent = copied
        ? "已复制。请打开微信，粘贴到聊天中手动发送。"
        : "请长按输入框复制，然后打开微信，粘贴到聊天中手动发送。";
      return;
    }

  });

  function burstAt(button, count, yOffset = 0) {
    const rect = button.getBoundingClientRect();
    burst(rect.left + rect.width / 2, rect.top + yOffset, count);
  }
  document.querySelectorAll(".gift").forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.gift);
      button.classList.add("opened");
      burstAt(button, 60);
      openLetter(...gifts[index], ["rabbit", "letter", "wish"][index]);
    };
  });
  document.querySelectorAll(".bunny").forEach((button) => {
    button.onclick = () => {
      button.classList.remove("jump");
      void button.offsetWidth;
      button.classList.add("jump");
      burstAt(button, 45, 20);
    };
    button.addEventListener("animationend", () =>
      button.classList.remove("jump"),
    );
  });
  const onSurface = (element) =>
    started &&
    !dialog.hasAttribute("open") &&
    element && !element.closest("button,nav,dialog,#cover");
  function inStarfield(x, y) {
    const { base, treeHeight, heartY } = layout;
    const side = Math.abs(x - W / 2);
    if (side < 37 && Math.abs(y - heartY) < 39) return false;
    if (y < heartY && side < Math.min(W * 0.40, 290)) return false;
    const branch = (y - base + treeHeight) / treeHeight;
    if (branch >= 0 && branch <= 1.08 && side < treeHeight * (0.07 + 0.49 * branch)) return false;
    return y < base + H * 0.07 || side > Math.min(W * 0.39, 285);
  }
  function beginDrag(id, x, y) {
    drag = { id, x, originX: x, originY: y, time: performance.now(), moved: false };
  }
  function moveOnSurface(id, x, y, isMouse) {
    mouse[0] = x / W - 0.5;
    mouse[1] = y / H - 0.5;
    if (drag && drag.id === id) {
      if (Math.hypot(x - drag.originX, y - drag.originY) > 10) drag.moved = true;
      target += (x - drag.x) * 0.008;
      drag.x = x;
    } else if (isMouse) target = mouse[0] * 0.85;
    if (performance.now() - lastSpark > 95) {
      lastSpark = performance.now();
      burst(x, y, 3);
    }
  }
  function endDrag(id, x, y, cancelled) {
    if (!drag || drag.id !== id) return;
    const gesture = drag;
    drag = null;
    if (cancelled || gesture.moved || performance.now() - gesture.time > 650 ||
        Math.hypot(x - gesture.originX, y - gesture.originY) > 10 ||
        !onSurface(document.elementFromPoint(x, y))) return;
    const starfield = inStarfield(x, y);
    burst(x, y, 10, starfield);
    if (starHits >= 3 || !starfield) return;
    if (++starHits === 3) {
      if (reducedMotion.matches) openLetter(...starLetter, "easter");
      else starReveal = motionTime;
    }
  }
  addEventListener("blur", () => {
    drag = null;
  });
  if (typeof window.PointerEvent === "function") {
    addEventListener("pointerdown", (event) => {
      if (!event.isPrimary) drag = null;
      else if (event.button === 0 && onSurface(event.target))
        beginDrag(event.pointerId, event.clientX, event.clientY);
    });
    addEventListener("pointermove", (event) => {
      if (event.isPrimary && onSurface(event.target))
        moveOnSurface(
          event.pointerId,
          event.clientX,
          event.clientY,
          event.pointerType === "mouse",
        );
    });
    addEventListener("pointerup", (event) =>
      endDrag(event.pointerId, event.clientX, event.clientY, false));
    addEventListener("pointercancel", (event) => endDrag(event.pointerId, 0, 0, true));
  } else {
    addEventListener(
      "touchstart",
      (event) => {
        if (event.touches.length !== 1) {
          drag = null;
          return;
        }
        if (!onSurface(event.target)) return;
        const touch = event.touches[0];
        beginDrag(touch.identifier, touch.clientX, touch.clientY);
      },
      { passive: true },
    );
    addEventListener(
      "touchmove",
      (event) => {
        if (!drag || event.touches.length !== 1 || !onSurface(event.target))
          return;
        const touch = event.touches[0];
        if (drag.id === touch.identifier)
          moveOnSurface(touch.identifier, touch.clientX, touch.clientY, false);
      },
      { passive: true },
    );
    const endTouches = (event) => {
      for (const touch of Array.from(event.changedTouches)) {
        endDrag(touch.identifier, touch.clientX, touch.clientY, event.type === "touchcancel");
      }
    };
    addEventListener("touchend", endTouches);
    addEventListener("touchcancel", endTouches);
  }
})();
