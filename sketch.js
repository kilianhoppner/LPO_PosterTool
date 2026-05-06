/*
  A3 vertical poster
  ------------------
  - Poster artboard + type + optional emotive line overlay

  Keys:
  - Space: play/pause soundtrack (same as (on)/(off) toggle)
  - S: save poster PNG (cropped)
*/

const POSTER_RATIO = 297 / 420; // A3 portrait: width / height
const SVG_POSTER_W = 297;
const SVG_POSTER_H = 420;
const SOUNDTRACK_PATH = "soundtrack/Puccini_ Gianni Schicchi_ O mio babbino caro.mp3";
/** Skip this many seconds from the start of the MP3 when playback begins from the top. */
const SOUNDTRACK_SKIP_INTRO_SEC = 5;
const SOUNDTRACK_TITLE = "Puccini - Gianni Schicchi - O mio babbino caro";
const PAINT_STEP_MS = 1000 / 60;
const PAINT_CATCHUP_MAX_STEPS = 1800;

// ---------------------------------------------------------------------------
// Brush / emotive line — one config object (tune speed + curve smoothness here).
// Audio→drive internals use fixed values below in updateEmotiveLineState().
// ---------------------------------------------------------------------------
const BRUSH = {
  lineDelayFrames: 30,
  fadeInLerp: 0.08,
  strokeAlpha: 0.9,
  strokeWeightFrac: 0.04,
  opacityDraw: 1,
  trailDrive: 0.05,
  trailMod: 2,

  iconWFrac: 0.32,
  iconOffX: 0.4,
  iconOffY: -0.42,

  fftSmooth: 0.85,
  fftBins: 1024,

  // path speed (step); raise stepMax / stepMin for faster paint
  stepMin: 0.0095,
  stepMax: 2.85,
  stepPeakMult: 0.9,
  stepPosterDiv: 1000,
  stepLerpLow: 0.19,
  stepLerpHigh: 0.68,
  stepBias: 0.08,

  // curves: turnNoiseEvery MUST be >1 or the path jitters sharp corners every frame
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

let posterW = 0;
let posterH = 0;
let marginX = 0;
let marginY = 0;
let customFont = null;
let paintbrushIcon = null;
let mediaPlayerEl = null;
let saveButtonEl = null;
let toggleIsOn = false;
let soundtrack = null;
let soundtrackAmp = null;
let soundtrackFft = null;
const emotiveLinePoints = [];
// The painted path is stored in poster-normalized coordinates (0..1).
// Canvas pixels are derived at draw time so resizes cannot shift the artwork.
let emotiveLineX = 0;
let emotiveLineY = 0;
let emotiveLineInitialized = false;
let emotiveLineHeading = 0;
let emotiveLineTurnVelocity = 0;
let emotiveLineTurnNoiseTarget = 0;
let emotiveLineTurnNoiseFrame = 0;
let emotiveLineArcBias = 0;
let emotiveLineArcBiasUntil = 0;
let sweepTargetX = 0;
let sweepTargetY = 0;
let sweepRetargetFrame = 0;
let strokeWeightSmooth = 0;
let brushPressureScale = 1;
let brushTipOpacity = 0;
let paintClockFrame = 0;
let paintTimeRemainderMs = 0;
let lastPaintUpdateMs = -1;
/** Smoothed loudness / emotive drive for the line (0 = quiet). */
let lineEnergySmooth = 0;
/** Opacity of the emotive line, eases in from 0 after a short delay. */
let emotiveLineOpacity = 0;
/** Frame count at which the line was first enabled. */
let emotiveLineStartFrame = -1;

function preload() {
  customFont = loadFont("typeface/ABCGravityVariableEdu-Regular.woff");
  paintbrushIcon = loadImage("paintbrush/paintbrush.png");
  soundtrack = loadSound(SOUNDTRACK_PATH);
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  pixelDensity(2);
  textFont(customFont || "Helvetica");
  noStroke();

  setupMediaPlayer();
  registerPosterExportApi();
  soundtrackAmp = new p5.Amplitude();
  soundtrackAmp.setInput(soundtrack);
  soundtrackFft = new p5.FFT(BRUSH.fftSmooth, BRUSH.fftBins);
  soundtrackFft.setInput(soundtrack);
  if (soundtrack) soundtrack.onended(handleSoundtrackEnded);
}

function draw() {
  background(150);
  noStroke();
  computePosterFrame();
  drawPosterBackground();
  drawEmotiveLineOverlay();
  updateMediaPlayer();
}

function computePosterFrame() {
  const screenRatio = width / height;
  if (screenRatio > POSTER_RATIO) {
    posterH = height * 0.94;
    posterW = posterH * POSTER_RATIO;
  } else {
    posterW = width * 0.9;
    posterH = posterW / POSTER_RATIO;
  }
  marginX = (width - posterW) * 0.5;
  marginY = (height - posterH) * 0.5;
}

function posterToCanvasX(x) {
  return marginX + x * posterW;
}

function posterToCanvasY(y) {
  return marginY + y * posterH;
}

function posterDistance(x0, y0, x1, y1) {
  return dist(x0 * posterW, y0 * posterH, x1 * posterW, y1 * posterH);
}

function getBrushBaseWidth(posterWidth = posterW) {
  return max(0.001, posterWidth * BRUSH.strokeWeightFrac);
}

function getBrushIconWidth() {
  return max(0.001, posterW * BRUSH.iconWFrac) * brushPressureScale;
}

function drawPosterBackground() {
  noStroke();
  fill("#FFFFFF");
  rectMode(CORNER);
  rect(marginX, marginY, posterW, posterH);
}

function setupMediaPlayer() {
  mediaPlayerEl = document.createElement("div");
  mediaPlayerEl.className = "media-player";
  mediaPlayerEl.setAttribute("role", "button");
  mediaPlayerEl.setAttribute("tabindex", "0");
  mediaPlayerEl.setAttribute("aria-pressed", "false");
  mediaPlayerEl.setAttribute("aria-label", "Play soundtrack");
  mediaPlayerEl.innerHTML = `
    <span class="media-player__control" aria-hidden="true">
      <span class="media-player__icon"></span>
    </span>
    <span class="media-player__title-viewport">
      <span class="media-player__title-track">
        <span>${SOUNDTRACK_TITLE}</span>
        <span aria-hidden="true">${SOUNDTRACK_TITLE}</span>
      </span>
    </span>
  `;

  mediaPlayerEl.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    togglePlayback();
  });

  mediaPlayerEl.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    togglePlayback();
  });

  document.body.appendChild(mediaPlayerEl);

  saveButtonEl = document.createElement("button");
  saveButtonEl.className = "save-button";
  saveButtonEl.type = "button";
  saveButtonEl.textContent = "save";
  saveButtonEl.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    savePosterAsSVG();
  });
  saveButtonEl.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    savePosterAsSVG();
  });
  document.body.appendChild(saveButtonEl);

  updateMediaPlayer();
}

function updateMediaPlayer() {
  if (!mediaPlayerEl) return;
  const isPlaying = toggleIsOn && soundtrack?.isPlaying();
  mediaPlayerEl.classList.toggle("is-playing", isPlaying);
  mediaPlayerEl.setAttribute("aria-pressed", String(isPlaying));
  mediaPlayerEl.setAttribute("aria-label", isPlaying ? "Pause soundtrack" : "Play soundtrack");
}

function registerPosterExportApi() {
  window.posterExportApi = {
    isReady: () => Boolean(soundtrack && customFont),
    isRunning: () => Boolean(soundtrack?.isPlaying()),
    getDurationSec: () => {
      if (!soundtrack || typeof soundtrack.duration !== "function") return 0;
      return max(0, soundtrack.duration() - SOUNDTRACK_SKIP_INTRO_SEC);
    },
    prepareRun: (seed) => {
      if (typeof soundtrack?.stop === "function") soundtrack.stop();
      computePosterFrame();
      randomSeed(seed);
      noiseSeed(seed);
      resetEmotiveLine();
      paintClockFrame = 0;
      paintTimeRemainderMs = 0;
      lastPaintUpdateMs = -1;
      lineEnergySmooth = 0;
      toggleIsOn = false;
      updateMediaPlayer();
    },
    startRun: (rate = 1) => {
      if (!soundtrack) return false;
      userStartAudio();
      if (typeof soundtrack.stop === "function") soundtrack.stop();
      lineEnergySmooth = 0;
      paintTimeRemainderMs = 0;
      lastPaintUpdateMs = -1;
      toggleIsOn = true;
      soundtrack.play(0, rate, 1, SOUNDTRACK_SKIP_INTRO_SEC);
      updateMediaPlayer();
      return true;
    },
    saveSVG: (filename) => savePosterAsSVG(filename),
    buildSVG: () => buildPosterSVGText()
  };
}

function togglePlayback() {
  toggleIsOn = !toggleIsOn;
  syncSoundtrackWithToggle();
  updateMediaPlayer();
}

function keyPressed() {
  if (
    (document.activeElement === mediaPlayerEl || document.activeElement === saveButtonEl) &&
    (key === " " || key === "Enter" || keyCode === 32)
  ) return false;

  if (key === " " || keyCode === 32) {
    togglePlayback();
    return;
  }
  if (key === "s" || key === "S") savePosterAsSVG();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  computePosterFrame();
}

function syncSoundtrackWithToggle() {
  if (!soundtrack) return;
  if (toggleIsOn) {
    userStartAudio();
    if (!soundtrack.isPlaying()) {
      const t = typeof soundtrack.currentTime === "function" ? soundtrack.currentTime() : 0;
      const pos = Number.isFinite(t) ? t : 0;
      if (pos < 0.05) {
        soundtrack.play(0, 1, 1, SOUNDTRACK_SKIP_INTRO_SEC);
      } else {
        soundtrack.play();
      }
    }
  } else if (soundtrack.isPlaying()) {
    soundtrack.pause();
    lineEnergySmooth = 0;
  }
}

function handleSoundtrackEnded() {
  toggleIsOn = false;
  lineEnergySmooth = 0;
  updateMediaPlayer();
}

/**
 * Saves the poster exactly as it appears on screen — crops the main canvas,
 * no resize step, so quality matches what you see (including canvas pixelDensity).
 */
function savePosterOnlyHighRes() {
  computePosterFrame();
  redraw();
  get(Math.floor(marginX), Math.floor(marginY), Math.ceil(posterW), Math.ceil(posterH)).save("poster.png");
}

function buildPosterSVGText() {
  const points = emotiveLinePoints;
  if (!points || points.length < 2) return "";

  const wPoster = SVG_POSTER_W;
  const hPoster = SVG_POSTER_H;
  const baseW = getBrushBaseWidth(wPoster);
  const slowW = baseW * 2.15;
  const fastW = baseW * 0.14;
  const alphaBody = BRUSH.strokeAlpha; // 0..1

  // Recompute per-segment width with the same smoothing logic used for drawing.
  let strokeW = 0;
  const segs = [];
  for (let i = 1; i < points.length; i++) {
    const p0c = points[i - 1];
    const p1c = points[i];
    const p0x = p0c.x * wPoster;
    const p0y = p0c.y * hPoster;
    const p1x = p1c.x * wPoster;
    const p1y = p1c.y * hPoster;

    const dx = p1x - p0x;
    const dy = p1y - p0y;
    const segLen = Math.hypot(dx, dy);
    const speedNorm = Math.min(1, Math.max(0, segLen / Math.max(0.001, wPoster * 0.003)));
    const targetW = slowW + (fastW - slowW) * Math.pow(speedNorm, 0.9);
    if (i === 1 || strokeW <= 0) strokeW = targetW;
    const maxStep = Math.max(0.001, baseW * 0.065);
    const deltaW = Math.min(maxStep, Math.max(-maxStep, targetW - strokeW));
    strokeW = strokeW + (strokeW + deltaW - strokeW) * 0.24;

    segs.push({
      x0: p0x, y0: p0y, x1: p1x, y1: p1y,
      w: strokeW,
      segLen
    });
  }

  const clipId = "posterClip";
  const lines = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wPoster.toFixed(2)} ${hPoster.toFixed(2)}" width="${wPoster.toFixed(2)}" height="${hPoster.toFixed(2)}">`,
    `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${wPoster.toFixed(2)}" height="${hPoster.toFixed(2)}"/></clipPath></defs>`,
    `<g clip-path="url(#${clipId})" fill="none" stroke-linecap="round" stroke-linejoin="round">`
  );

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const segNorm = Math.max(0.001, s.segLen);
    const nx = -(s.y1 - s.y0) / segNorm;
    const ny = (s.x1 - s.x0) / segNorm;
    const bodyShadowOffset = s.w * 0.12;
    const highlightOffset = -s.w * 0.1;

    // Shadow
    lines.push(
      `<line x1="${(s.x0 + nx * bodyShadowOffset).toFixed(2)}" y1="${(s.y0 + ny * bodyShadowOffset).toFixed(2)}" x2="${(s.x1 + nx * bodyShadowOffset).toFixed(2)}" y2="${(s.y1 + ny * bodyShadowOffset).toFixed(2)}" stroke="rgb(158,0,76)" stroke-opacity="${(alphaBody * 0.5).toFixed(3)}" stroke-width="${(s.w * 1.02).toFixed(2)}"/>`
    );

    // Body (#F21288)
    lines.push(
      `<line x1="${s.x0.toFixed(2)}" y1="${s.y0.toFixed(2)}" x2="${s.x1.toFixed(2)}" y2="${s.y1.toFixed(2)}" stroke="#F21288" stroke-opacity="${alphaBody.toFixed(3)}" stroke-width="${s.w.toFixed(2)}"/>`
    );

    // Highlight (skip newest few + tiny segments, same as canvas)
    const isNearBrushHead = i > segs.length - 5;
    const isTinySegment = segNorm < s.w * 0.24;
    if (!isNearBrushHead && !isTinySegment) {
      const hw = s.w * 0.28;
      lines.push(
        `<line x1="${(s.x0 + nx * highlightOffset).toFixed(2)}" y1="${(s.y0 + ny * highlightOffset).toFixed(2)}" x2="${(s.x1 + nx * highlightOffset).toFixed(2)}" y2="${(s.y1 + ny * highlightOffset).toFixed(2)}" stroke="rgb(255,228,244)" stroke-opacity="${(alphaBody * 0.68).toFixed(3)}" stroke-width="${hw.toFixed(2)}"/>`
      );
    }
  }

  lines.push(`</g></svg>`);
  return lines.join("");
}

function savePosterAsSVG(filename = "poster.svg") {
  const svgText = buildPosterSVGText();
  if (!svgText) return false;
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

function drawEmotiveLineOverlay() {
  noStroke();
  const isPaintingNow = toggleIsOn && soundtrack?.isPlaying();
  if (isPaintingNow) {
    advanceEmotiveLineClock();
  } else {
    lastPaintUpdateMs = -1;
    paintTimeRemainderMs = 0;
    // When playback stops, keep painted stroke as artifact but fade brush icon out.
    brushTipOpacity = lerp(brushTipOpacity, 0, 0.12);
  }
  if (emotiveLinePoints.length < 2 || emotiveLineOpacity < BRUSH.opacityDraw) return;

  drawingContext.save();
  drawingContext.beginPath();
  drawingContext.rect(marginX, marginY, posterW, posterH);
  drawingContext.clip();

  // Use normal compositing so white paint sits on top and covers text beneath it.
  blendMode(BLEND);
  noFill();
  strokeJoin(ROUND);
  strokeCap(ROUND);

  // Fixed paint color stroke.
  push();
  colorMode(RGB, 255, 255, 255, 255);
  // Brush icon scales with "pressure": thicker paint => smaller brush (pressed), thinner => bigger (lifted).
  const baseWForPressure = getBrushBaseWidth();
  strokeWeightSmooth = 0;
  for (let i = 1; i < emotiveLinePoints.length; i++) {
    const p0 = emotiveLinePoints[i - 1];
    const p1 = emotiveLinePoints[i];
    const p0x = posterToCanvasX(p0.x);
    const p0y = posterToCanvasY(p0.y);
    const p1x = posterToCanvasX(p1.x);
    const p1y = posterToCanvasY(p1.y);
    const segLen = dist(p0x, p0y, p1x, p1y);
    // Calibrated for this sketch's small segment lengths so thickness variation is visible.
    const speedNorm = constrain(segLen / max(0.001, posterW * 0.003), 0, 1);
    const baseW = getBrushBaseWidth();
    const slowW = baseW * 2.15;
    const fastW = baseW * 0.14;
    const targetW = lerp(slowW, fastW, pow(speedNorm, 0.9));
    if (i === 1 || strokeWeightSmooth <= 0) strokeWeightSmooth = targetW;
    const maxStep = max(0.001, baseW * 0.065);
    const deltaW = constrain(targetW - strokeWeightSmooth, -maxStep, maxStep);
    strokeWeightSmooth = lerp(strokeWeightSmooth, strokeWeightSmooth + deltaW, 0.24);
    const w = strokeWeightSmooth;
    // Map thickness ratio to a very subtle inverse scale (pressed smaller, lifted larger).
    const thickRatio = constrain(w / baseWForPressure, 0.5, 2.6);
    brushPressureScale = lerp(brushPressureScale, constrain(1.04 - (thickRatio - 1) * 0.09, 0.92, 1.1), 0.08);
    const alpha = emotiveLineOpacity * BRUSH.strokeAlpha;
    const dx = p1x - p0x;
    const dy = p1y - p0y;
    const segNorm = max(0.001, sqrt(dx * dx + dy * dy));
    // Perpendicular normal gives a stable pseudo-light direction per segment.
    const nx = -dy / segNorm;
    const ny = dx / segNorm;
    const bodyShadowOffset = w * 0.12;
    const highlightOffset = -w * 0.1;

    // Body shadow (subtle depth on one edge).
    strokeWeight(w * 1.02);
    stroke(158, 0, 76, alpha * 0.5);
    line(
      p0x + nx * bodyShadowOffset,
      p0y + ny * bodyShadowOffset,
      p1x + nx * bodyShadowOffset,
      p1y + ny * bodyShadowOffset
    );

    // Main paint body.
    strokeWeight(w);
    stroke(242, 18, 136, alpha);
    line(p0x, p0y, p1x, p1y);

    // Specular highlight (thin, bright streak).
    const isNearBrushHead = i > emotiveLinePoints.length - 5;
    const isTinySegment = segNorm < w * 0.24;
    if (!isNearBrushHead && !isTinySegment) {
      strokeWeight(w * 0.28);
      stroke(255, 228, 244, alpha * 0.68);
      line(
        p0x + nx * highlightOffset,
        p0y + ny * highlightOffset,
        p1x + nx * highlightOffset,
        p1y + ny * highlightOffset
      );
    }
  }
  pop();

  blendMode(BLEND);
  drawPaintbrushTip();
  noStroke();
  drawingContext.restore();
}

function advanceEmotiveLineClock() {
  const now = millis();
  if (lastPaintUpdateMs < 0) lastPaintUpdateMs = now;

  const elapsedMs = constrain(now - lastPaintUpdateMs, 0, PAINT_STEP_MS * PAINT_CATCHUP_MAX_STEPS);
  lastPaintUpdateMs = now;
  paintTimeRemainderMs += elapsedMs;

  let steps = floor(paintTimeRemainderMs / PAINT_STEP_MS);
  steps = constrain(steps, 1, PAINT_CATCHUP_MAX_STEPS);
  paintTimeRemainderMs = max(0, paintTimeRemainderMs - steps * PAINT_STEP_MS);

  for (let i = 0; i < steps; i++) {
    paintClockFrame++;
    if (emotiveLineStartFrame < 0) emotiveLineStartFrame = paintClockFrame;
    if (paintClockFrame - emotiveLineStartFrame < BRUSH.lineDelayFrames) continue;

    emotiveLineOpacity = lerp(emotiveLineOpacity, 255, BRUSH.fadeInLerp);
    brushTipOpacity = lerp(brushTipOpacity, emotiveLineOpacity, 0.28);
    updateEmotiveLineState();
  }
}

function drawPaintbrushTip() {
  if (!emotiveLineInitialized || !paintbrushIcon || brushTipOpacity < 0.5) return;
  const brushW = getBrushIconWidth();
  const brushH = (paintbrushIcon.height / max(1, paintbrushIcon.width)) * brushW;
  const offsetX = brushW * BRUSH.iconOffX;
  const offsetY = brushH * BRUSH.iconOffY;
  imageMode(CENTER);
  tint(255, brushTipOpacity);
  image(
    paintbrushIcon,
    posterToCanvasX(emotiveLineX) + offsetX,
    posterToCanvasY(emotiveLineY) + offsetY,
    brushW,
    brushH
  );
  noTint();
  imageMode(CORNER);
}

/** Shortest-path angle blend for smoother, rounder turns than linear lerp on radians. */
function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > PI) d -= TWO_PI;
  while (d < -PI) d += TWO_PI;
  return a + d * t;
}

function pickSweepTargetAwayFrom(x, y) {
  const minSpan = min(posterW, posterH);
  const minDist = minSpan * BRUSH.sweepMinDistFrac;
  const m = BRUSH.sweepMargin;
  const mHi = 1 - m;
  let bestTx = 0.5;
  let bestTy = 0.5;
  let bestD = -1;
  const sampleCount = BRUSH.sweepRandomAttempts * 4;
  for (let i = 0; i < sampleCount; i++) {
    const tx = random(m, mHi);
    const ty = random(m, mHi);
    const d = posterDistance(x, y, tx, ty);
    if (d > bestD) {
      bestD = d;
      bestTx = tx;
      bestTy = ty;
    }
    if (d >= minDist && i > BRUSH.sweepRandomAttempts) return { x: tx, y: ty };
  }
  // If no early valid target is found, deliberately choose the farthest sampled point.
  if (bestD > 0) return { x: bestTx, y: bestTy };
  const corner = floor(random(4));
  const tx = corner % 2 === 0 ? BRUSH.sweepCornerLo : BRUSH.sweepCornerHi;
  const ty = corner < 2 ? BRUSH.sweepCornerLo : BRUSH.sweepCornerHi;
  return { x: tx, y: ty };
}

function updateEmotiveLineState() {
  const tFrame = paintClockFrame;
  if (!emotiveLineInitialized) {
    emotiveLineX = random();
    emotiveLineY = random();
    emotiveLineHeading = random(TWO_PI);
    const first = pickSweepTargetAwayFrom(emotiveLineX, emotiveLineY);
    sweepTargetX = first.x;
    sweepTargetY = first.y;
    sweepRetargetFrame = tFrame + floor(random(BRUSH.retargetFirstMin, BRUSH.retargetFirstMax));
    emotiveLinePoints.length = 0;
    emotiveLinePoints.push({ x: emotiveLineX, y: emotiveLineY });
    emotiveLineTurnNoiseFrame = BRUSH.turnNoiseInit;
    emotiveLineInitialized = true;
  }

  const ampLevel = soundtrackAmp ? soundtrackAmp.getLevel() : 0;
  const centroid = soundtrackFft ? soundtrackFft.getCentroid() : 0;
  const centroidNorm = constrain(centroid / 4600, 0, 1);
  const trebleEnergy = soundtrackFft ? soundtrackFft.getEnergy("treble") / 255 : 0;

  const ampOver = max(0, ampLevel - 0.0075);
  const instant = constrain(ampOver * 34 + centroidNorm * 1.35 + trebleEnergy * 1.35, 0, 1);
  lineEnergySmooth = lerp(lineEnergySmooth, instant, 0.07 + instant * 0.35);

  const drive = 0.09 + pow(lineEnergySmooth, 0.72) * 0.91;
  const peakTail = drive > 0.08 ? pow(max(centroidNorm, trebleEnergy), 1.45) * drive : 0;

  const step =
    (lerp(BRUSH.stepMin, BRUSH.stepMax, drive) + peakTail * BRUSH.stepPeakMult) *
    (posterW / BRUSH.stepPosterDiv) *
    lerp(BRUSH.stepLerpLow, BRUSH.stepLerpHigh, drive + BRUSH.stepBias);
  const minSpan = min(posterW, posterH);
  const distToTarget = posterDistance(emotiveLineX, emotiveLineY, sweepTargetX, sweepTargetY);
  const sweepFar = constrain(distToTarget / (minSpan * BRUSH.sweepFarDiv), 0, 1);

  // Organic "hand" behavior: slow drift + uneven micro-jitter (less robotic than periodic sway).
  const handDrift = noise(tFrame * 0.0027 + 31.7) * 2 - 1; // -1..1
  const handTempo = noise(tFrame * 0.0061 + 73.2); // 0..1
  const handJitter = (noise(tFrame * (0.032 + handTempo * 0.02) + 9.4) - 0.5) * 2; // -1..1
  const curvyFactor = constrain(0.78 + handDrift * 0.38 + handJitter * 0.24, 0.45, 1.42);

  const turnJitter =
    (lerp(BRUSH.turnJitterMin, BRUSH.turnJitterMax, drive) + peakTail * BRUSH.turnPeakMult) *
    lerp(BRUSH.turnFarDampMin, BRUSH.turnFarDampMax, 1 - sweepFar) * curvyFactor;
  if (tFrame >= emotiveLineArcBiasUntil) {
    // Random sustained turn bias (left/right) so arcs appear across many angles and directions.
    emotiveLineArcBias = randomGaussian() * turnJitter * random(0.7, 2.1);
    emotiveLineArcBiasUntil = tFrame + floor(random(24, 105));
  }
  if (tFrame - emotiveLineTurnNoiseFrame >= BRUSH.turnNoiseEvery) {
    emotiveLineTurnNoiseTarget = random(-turnJitter, turnJitter);
    if (random() < 0.12 * curvyFactor) {
      // Irregular hand corrections / curls
      emotiveLineTurnNoiseTarget += randomGaussian() * turnJitter * random(0.8, 2.2);
    }
    if (random() < 0.2) {
      // Sporadic angular kick to avoid repetitive turning patterns.
      emotiveLineTurnNoiseTarget += random(-1, 1) * turnJitter * random(1.5, 3.6);
    }
    emotiveLineTurnNoiseFrame = tFrame;
  }
  // Continuous subtle hand tremor (non-periodic) for more lifelike motion.
  emotiveLineTurnNoiseTarget += handJitter * turnJitter * 0.12 + emotiveLineArcBias;
  emotiveLineTurnVelocity = lerp(emotiveLineTurnVelocity, emotiveLineTurnNoiseTarget, BRUSH.turnVelLerp);
  emotiveLineTurnVelocity *= BRUSH.turnVelDecay;
  const maxSpin = lerp(BRUSH.maxSpinLow, BRUSH.maxSpinHigh, drive) * lerp(0.8, 1.45, curvyFactor - 0.35);
  emotiveLineTurnVelocity = constrain(emotiveLineTurnVelocity, -maxSpin, maxSpin);
  emotiveLineHeading += emotiveLineTurnVelocity;

  if (tFrame >= sweepRetargetFrame || distToTarget < minSpan * BRUSH.arrivedFrac) {
    const next = pickSweepTargetAwayFrom(emotiveLineX, emotiveLineY);
    sweepTargetX = next.x;
    sweepTargetY = next.y;
    sweepRetargetFrame = tFrame + floor(random(BRUSH.retargetMin, BRUSH.retargetMax));
  }
  const targetHeading = atan2(
    (sweepTargetY - emotiveLineY) * posterH,
    (sweepTargetX - emotiveLineX) * posterW
  );
  const sweepPull =
    (BRUSH.sweepPullBase + BRUSH.sweepPullFar * sweepFar + drive * BRUSH.sweepPullDrive) *
    lerp(1.08, 0.72, curvyFactor - 0.35);
  emotiveLineHeading = lerpAngle(emotiveLineHeading, targetHeading, sweepPull);

  const edgePadX = posterW * BRUSH.edgePadFrac;
  const edgePadY = posterH * BRUSH.edgePadFrac;
  const distLeft = emotiveLineX * posterW;
  const distRight = (1 - emotiveLineX) * posterW;
  const distTop = emotiveLineY * posterH;
  const distBottom = (1 - emotiveLineY) * posterH;
  if (distLeft < edgePadX) {
    emotiveLineHeading = lerpAngle(emotiveLineHeading, 0, BRUSH.edgeSteer * (1 - distLeft / edgePadX));
  }
  if (distRight < edgePadX) {
    emotiveLineHeading = lerpAngle(emotiveLineHeading, PI, BRUSH.edgeSteer * (1 - distRight / edgePadX));
  }
  if (distTop < edgePadY) {
    emotiveLineHeading = lerpAngle(emotiveLineHeading, HALF_PI, BRUSH.edgeSteer * (1 - distTop / edgePadY));
  }
  if (distBottom < edgePadY) {
    emotiveLineHeading = lerpAngle(emotiveLineHeading, -HALF_PI, BRUSH.edgeSteer * (1 - distBottom / edgePadY));
  }

  emotiveLineX += (cos(emotiveLineHeading) * step) / posterW;
  emotiveLineY += (sin(emotiveLineHeading) * step) / posterH;

  if (emotiveLineX <= 0 || emotiveLineX >= 1) {
    emotiveLineX = constrain(emotiveLineX, 0, 1);
    emotiveLineHeading =
      lerpAngle(emotiveLineHeading, PI - emotiveLineHeading, BRUSH.wallBounceLerp) +
      random(-BRUSH.wallJitter, BRUSH.wallJitter);
    emotiveLineTurnVelocity *= BRUSH.wallSpinDamp;
  }
  if (emotiveLineY <= 0 || emotiveLineY >= 1) {
    emotiveLineY = constrain(emotiveLineY, 0, 1);
    emotiveLineHeading =
      lerpAngle(emotiveLineHeading, -emotiveLineHeading, BRUSH.wallBounceLerp) +
      random(-BRUSH.wallJitter, BRUSH.wallJitter);
    emotiveLineTurnVelocity *= BRUSH.wallSpinDamp;
  }

  if (drive > BRUSH.trailDrive || tFrame % BRUSH.trailMod === 0) {
    emotiveLinePoints.push({ x: emotiveLineX, y: emotiveLineY });
  }
}

function resetEmotiveLine() {
  emotiveLineInitialized = false;
  emotiveLinePoints.length = 0;
  strokeWeightSmooth = 0;
  brushPressureScale = 1;
  brushTipOpacity = 0;
  lineEnergySmooth = 0;
  emotiveLineTurnVelocity = 0;
  emotiveLineTurnNoiseTarget = 0;
  emotiveLineTurnNoiseFrame = BRUSH.turnNoiseInit;
  emotiveLineArcBias = 0;
  emotiveLineArcBiasUntil = 0;
  sweepRetargetFrame = 0;
  emotiveLineOpacity = 0;
  emotiveLineStartFrame = -1;
}
