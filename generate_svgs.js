const fs = require("fs");
const path = require("path");

const POSTER_RATIO = 297 / 420;
const SOUNDTRACK_SKIP_INTRO_SEC = 5;
const ESTIMATED_DURATION_SEC = 172.878367 - SOUNDTRACK_SKIP_INTRO_SEC;
const EXPORT_COUNT = 12;
const EXPORT_DIR = path.join(__dirname, "svgs");
const POSTER_W = 1000;
const POSTER_H = POSTER_W / POSTER_RATIO;
const TOTAL_FRAMES = Math.round(ESTIMATED_DURATION_SEC * 60);
const TAU = Math.PI * 2;

const BRUSH = {
  lineDelayFrames: 30,
  fadeInLerp: 0.08,
  strokeAlpha: 0.9,
  strokeWeightFrac: 0.04,
  trailDrive: 0.05,
  trailMod: 2,
  stepMin: 0.0095,
  stepMax: 2.85,
  stepPeakMult: 0.9,
  stepPosterDiv: 1000,
  stepLerpLow: 0.19,
  stepLerpHigh: 0.68,
  stepBias: 0.08,
  turnNoiseEvery: 10,
  turnNoiseInit: -1000,
  turnJitterMin: 0.0001,
  turnJitterMax: 0.015,
  turnPeakMult: 0.007,
  turnFarDampMin: 0.22,
  turnFarDampMax: 1,
  turnVelLerp: 0.028,
  turnVelDecay: 0.986,
  maxSpinLow: 0.011,
  maxSpinHigh: 0.028,
  sweepFarDiv: 0.55,
  sweepPullBase: 0.009,
  sweepPullFar: 0.018,
  sweepPullDrive: 0.005,
  sweepMinDistFrac: 0.32,
  sweepRandomAttempts: 14,
  sweepMargin: 0.02,
  sweepCornerLo: 0.06,
  sweepCornerHi: 0.94,
  retargetFirstMin: 220,
  retargetFirstMax: 380,
  retargetMin: 220,
  retargetMax: 400,
  arrivedFrac: 0.045,
  edgePadFrac: 0.032,
  edgeSteer: 0.004,
  wallBounceLerp: 0.38,
  wallJitter: 0.022,
  wallSpinDamp: -0.16
};

function mulberry32(seed) {
  let t = seed >>> 0;
  return function rand() {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

class SmoothNoise {
  constructor(seed) {
    this.seed = seed | 0;
  }

  hash(ix, iy) {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(this.seed, 2246822519);
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 1274126177) >>> 0;
    return h / 4294967295;
  }

  noise2D(x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const sx = smoothstep(x - x0);
    const sy = smoothstep(y - y0);

    const n00 = this.hash(x0, y0);
    const n10 = this.hash(x1, y0);
    const n01 = this.hash(x0, y1);
    const n11 = this.hash(x1, y1);

    const nx0 = lerp(n00, n10, sx);
    const nx1 = lerp(n01, n11, sx);
    return lerp(nx0, nx1, sy);
  }
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function constrain(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function dist(x0, y0, x1, y1) {
  return Math.hypot(x1 - x0, y1 - y0);
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + d * t;
}

function randomBetween(rand, a = 0, b = 1) {
  return a + (b - a) * rand();
}

function randomGaussian(rand) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

function posterDistance(x0, y0, x1, y1) {
  return dist(x0 * POSTER_W, y0 * POSTER_H, x1 * POSTER_W, y1 * POSTER_H);
}

function getBrushBaseWidth() {
  return Math.max(0.001, POSTER_W * BRUSH.strokeWeightFrac);
}

function syntheticAudio(frame, totalFrames, seed, noise) {
  const t = frame / totalFrames;
  const swell = constrain(0.1 + 0.55 * (0.5 + 0.5 * Math.sin(TAU * (t * 0.95 + seed * 0.0031))) + 0.25 * noise.noise2D(t * 2.2 + 11.4, seed * 0.07), 0, 1);
  const phrase = constrain(0.15 + 0.55 * (0.5 + 0.5 * Math.sin(TAU * (t * 3.1 + seed * 0.0047))) + 0.2 * noise.noise2D(t * 5.6 + 37.2, seed * 0.11), 0, 1);
  const shimmer = constrain(0.1 + 0.5 * (0.5 + 0.5 * Math.sin(TAU * (t * 9.3 + seed * 0.0091))) + 0.22 * noise.noise2D(t * 12.8 + 53.1, seed * 0.17), 0, 1);

  return {
    ampLevel: 0.0075 + (0.0015 + 0.014 * swell) * (0.3 + 0.7 * phrase),
    centroid: constrain((0.06 + 0.34 * phrase + 0.18 * shimmer) * 4600, 0, 4600),
    trebleEnergy: constrain(0.04 + 0.28 * shimmer + 0.14 * noise.noise2D(t * 18.4 + 71.9, seed * 0.23), 0, 1)
  };
}

function pickSweepTargetAwayFrom(state, rand) {
  const minSpan = Math.min(POSTER_W, POSTER_H);
  const minDist = minSpan * BRUSH.sweepMinDistFrac;
  const m = BRUSH.sweepMargin;
  const mHi = 1 - m;
  let bestTx = 0.5;
  let bestTy = 0.5;
  let bestD = -1;
  const sampleCount = BRUSH.sweepRandomAttempts * 4;

  for (let i = 0; i < sampleCount; i++) {
    const tx = randomBetween(rand, m, mHi);
    const ty = randomBetween(rand, m, mHi);
    const d = posterDistance(state.x, state.y, tx, ty);
    if (d > bestD) {
      bestD = d;
      bestTx = tx;
      bestTy = ty;
    }
    if (d >= minDist && i > BRUSH.sweepRandomAttempts) return { x: tx, y: ty };
  }

  if (bestD > 0) return { x: bestTx, y: bestTy };

  const corner = Math.floor(randomBetween(rand, 0, 4));
  return {
    x: corner % 2 === 0 ? BRUSH.sweepCornerLo : BRUSH.sweepCornerHi,
    y: corner < 2 ? BRUSH.sweepCornerLo : BRUSH.sweepCornerHi
  };
}

function simulatePoster(seed) {
  const rand = mulberry32(seed);
  const noise = new SmoothNoise(seed);
  const points = [];
  let x = rand();
  let y = rand();
  let heading = randomBetween(rand, 0, TAU);
  let turnVelocity = 0;
  let turnNoiseTarget = 0;
  let turnNoiseFrame = BRUSH.turnNoiseInit;
  let arcBias = 0;
  let arcBiasUntil = 0;
  let lineEnergySmooth = 0;
  let opacity = 0;
  let sweepTarget = pickSweepTargetAwayFrom({ x, y }, rand);
  let sweepRetargetFrame = Math.floor(randomBetween(rand, BRUSH.retargetFirstMin, BRUSH.retargetFirstMax));

  points.push({ x, y });

  for (let frame = 1; frame <= TOTAL_FRAMES; frame++) {
    if (frame < BRUSH.lineDelayFrames) continue;

    opacity = lerp(opacity, 255, BRUSH.fadeInLerp);
    const audio = syntheticAudio(frame, TOTAL_FRAMES, seed, noise);
    const centroidNorm = constrain(audio.centroid / 4600, 0, 1);
    const trebleEnergy = audio.trebleEnergy;

    const ampOver = Math.max(0, audio.ampLevel - 0.0075);
    const instant = constrain(ampOver * 34 + centroidNorm * 1.35 + trebleEnergy * 1.35, 0, 1);
    lineEnergySmooth = lerp(lineEnergySmooth, instant, 0.07 + instant * 0.35);

    const drive = 0.09 + Math.pow(lineEnergySmooth, 0.72) * 0.91;
    const peakTail = drive > 0.08 ? Math.pow(Math.max(centroidNorm, trebleEnergy), 1.45) * drive : 0;
    const step =
      (lerp(BRUSH.stepMin, BRUSH.stepMax, drive) + peakTail * BRUSH.stepPeakMult) *
      (POSTER_W / BRUSH.stepPosterDiv) *
      lerp(BRUSH.stepLerpLow, BRUSH.stepLerpHigh, drive + BRUSH.stepBias);

    const minSpan = Math.min(POSTER_W, POSTER_H);
    const distToTarget = posterDistance(x, y, sweepTarget.x, sweepTarget.y);
    const sweepFar = constrain(distToTarget / (minSpan * BRUSH.sweepFarDiv), 0, 1);

    const handDrift = noise.noise2D(frame * 0.0027 + 31.7, seed * 0.13) * 2 - 1;
    const handTempo = noise.noise2D(frame * 0.0061 + 73.2, seed * 0.19);
    const handJitter = (noise.noise2D(frame * (0.032 + handTempo * 0.02) + 9.4, seed * 0.29) - 0.5) * 2;
    const curvyFactor = constrain(0.78 + handDrift * 0.38 + handJitter * 0.24, 0.45, 1.42);

    const turnJitter =
      (lerp(BRUSH.turnJitterMin, BRUSH.turnJitterMax, drive) + peakTail * BRUSH.turnPeakMult) *
      lerp(BRUSH.turnFarDampMin, BRUSH.turnFarDampMax, 1 - sweepFar) * curvyFactor;

    if (frame >= arcBiasUntil) {
      arcBias = randomGaussian(rand) * turnJitter * randomBetween(rand, 0.7, 2.1);
      arcBiasUntil = frame + Math.floor(randomBetween(rand, 24, 105));
    }

    if (frame - turnNoiseFrame >= BRUSH.turnNoiseEvery) {
      turnNoiseTarget = randomBetween(rand, -turnJitter, turnJitter);
      if (rand() < 0.12 * curvyFactor) {
        turnNoiseTarget += randomGaussian(rand) * turnJitter * randomBetween(rand, 0.8, 2.2);
      }
      if (rand() < 0.2) {
        turnNoiseTarget += randomBetween(rand, -1, 1) * turnJitter * randomBetween(rand, 1.5, 3.6);
      }
      turnNoiseFrame = frame;
    }

    turnNoiseTarget += handJitter * turnJitter * 0.12 + arcBias;
    turnVelocity = lerp(turnVelocity, turnNoiseTarget, BRUSH.turnVelLerp);
    turnVelocity *= BRUSH.turnVelDecay;
    const maxSpin = lerp(BRUSH.maxSpinLow, BRUSH.maxSpinHigh, drive) * lerp(0.8, 1.45, curvyFactor - 0.35);
    turnVelocity = constrain(turnVelocity, -maxSpin, maxSpin);
    heading += turnVelocity;

    if (frame >= sweepRetargetFrame || distToTarget < minSpan * BRUSH.arrivedFrac) {
      sweepTarget = pickSweepTargetAwayFrom({ x, y }, rand);
      sweepRetargetFrame = frame + Math.floor(randomBetween(rand, BRUSH.retargetMin, BRUSH.retargetMax));
    }

    const targetHeading = Math.atan2((sweepTarget.y - y) * POSTER_H, (sweepTarget.x - x) * POSTER_W);
    const sweepPull =
      (BRUSH.sweepPullBase + BRUSH.sweepPullFar * sweepFar + drive * BRUSH.sweepPullDrive) *
      lerp(1.08, 0.72, curvyFactor - 0.35);
    heading = lerpAngle(heading, targetHeading, sweepPull);

    const edgePadX = POSTER_W * BRUSH.edgePadFrac;
    const edgePadY = POSTER_H * BRUSH.edgePadFrac;
    const distLeft = x * POSTER_W;
    const distRight = (1 - x) * POSTER_W;
    const distTop = y * POSTER_H;
    const distBottom = (1 - y) * POSTER_H;

    if (distLeft < edgePadX) heading = lerpAngle(heading, 0, BRUSH.edgeSteer * (1 - distLeft / edgePadX));
    if (distRight < edgePadX) heading = lerpAngle(heading, Math.PI, BRUSH.edgeSteer * (1 - distRight / edgePadX));
    if (distTop < edgePadY) heading = lerpAngle(heading, Math.PI / 2, BRUSH.edgeSteer * (1 - distTop / edgePadY));
    if (distBottom < edgePadY) heading = lerpAngle(heading, -Math.PI / 2, BRUSH.edgeSteer * (1 - distBottom / edgePadY));

    x += Math.cos(heading) * step / POSTER_W;
    y += Math.sin(heading) * step / POSTER_H;

    if (x <= 0 || x >= 1) {
      x = constrain(x, 0, 1);
      heading = lerpAngle(heading, Math.PI - heading, BRUSH.wallBounceLerp) + randomBetween(rand, -BRUSH.wallJitter, BRUSH.wallJitter);
      turnVelocity *= BRUSH.wallSpinDamp;
    }
    if (y <= 0 || y >= 1) {
      y = constrain(y, 0, 1);
      heading = lerpAngle(heading, -heading, BRUSH.wallBounceLerp) + randomBetween(rand, -BRUSH.wallJitter, BRUSH.wallJitter);
      turnVelocity *= BRUSH.wallSpinDamp;
    }

    if (drive > BRUSH.trailDrive || frame % BRUSH.trailMod === 0) {
      points.push({ x, y });
    }
  }

  return points;
}

function buildPosterSvg(points) {
  if (!points || points.length < 2) return "";

  const baseW = getBrushBaseWidth();
  const slowW = baseW * 2.15;
  const fastW = baseW * 0.14;
  const alphaBody = BRUSH.strokeAlpha;
  let strokeW = 0;
  const segs = [];

  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const x0 = p0.x * POSTER_W;
    const y0 = p0.y * POSTER_H;
    const x1 = p1.x * POSTER_W;
    const y1 = p1.y * POSTER_H;
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    const speedNorm = Math.min(1, Math.max(0, segLen / Math.max(0.001, POSTER_W * 0.003)));
    const targetW = slowW + (fastW - slowW) * Math.pow(speedNorm, 0.9);
    if (i === 1 || strokeW <= 0) strokeW = targetW;
    const maxStep = Math.max(0.001, baseW * 0.065);
    const deltaW = Math.min(maxStep, Math.max(-maxStep, targetW - strokeW));
    strokeW = strokeW + (strokeW + deltaW - strokeW) * 0.24;
    segs.push({ x0, y0, x1, y1, w: strokeW, segLen });
  }

  const clipId = "posterClip";
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${POSTER_W.toFixed(2)} ${POSTER_H.toFixed(2)}" width="${Math.round(POSTER_W)}" height="${Math.round(POSTER_H)}">`,
    `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${POSTER_W.toFixed(2)}" height="${POSTER_H.toFixed(2)}"/></clipPath></defs>`,
    `<g clip-path="url(#${clipId})" fill="none" stroke-linecap="round" stroke-linejoin="round">`
  ];

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const segNorm = Math.max(0.001, s.segLen);
    const nx = -(s.y1 - s.y0) / segNorm;
    const ny = (s.x1 - s.x0) / segNorm;
    const bodyShadowOffset = s.w * 0.12;
    const highlightOffset = -s.w * 0.1;

    lines.push(
      `<line x1="${(s.x0 + nx * bodyShadowOffset).toFixed(2)}" y1="${(s.y0 + ny * bodyShadowOffset).toFixed(2)}" x2="${(s.x1 + nx * bodyShadowOffset).toFixed(2)}" y2="${(s.y1 + ny * bodyShadowOffset).toFixed(2)}" stroke="rgb(158,0,76)" stroke-opacity="${(alphaBody * 0.5).toFixed(3)}" stroke-width="${(s.w * 1.02).toFixed(2)}"/>`
    );
    lines.push(
      `<line x1="${s.x0.toFixed(2)}" y1="${s.y0.toFixed(2)}" x2="${s.x1.toFixed(2)}" y2="${s.y1.toFixed(2)}" stroke="#F21288" stroke-opacity="${alphaBody.toFixed(3)}" stroke-width="${s.w.toFixed(2)}"/>`
    );

    const isNearBrushHead = i > segs.length - 5;
    const isTinySegment = segNorm < s.w * 0.24;
    if (!isNearBrushHead && !isTinySegment) {
      const hw = s.w * 0.28;
      lines.push(
        `<line x1="${(s.x0 + nx * highlightOffset).toFixed(2)}" y1="${(s.y0 + ny * highlightOffset).toFixed(2)}" x2="${(s.x1 + nx * highlightOffset).toFixed(2)}" y2="${(s.y1 + ny * highlightOffset).toFixed(2)}" stroke="rgb(255,228,244)" stroke-opacity="${(alphaBody * 0.68).toFixed(3)}" stroke-width="${hw.toFixed(2)}"/>`
      );
    }
  }

  lines.push("</g></svg>");
  return lines.join("");
}

function main() {
  fs.mkdirSync(EXPORT_DIR, { recursive: true });

  for (let i = 1; i <= EXPORT_COUNT; i++) {
    const seed = 1000 + i;
    const points = simulatePoster(seed);
    const svg = buildPosterSvg(points);
    const filename = `painted_${String(i).padStart(2, "0")}.svg`;
    fs.writeFileSync(path.join(EXPORT_DIR, filename), svg, "utf8");
    console.log(`Wrote ${filename}`);
  }
}

main();
