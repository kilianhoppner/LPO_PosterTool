const EXPORT_COUNT = 12;
const EXPORT_PLAYBACK_RATE = 24;
const EXPORT_SEED_BASE = 1000;
const EXPORT_SAVE_DELAY_MS = 250;
const READY_POLL_MS = 250;
const RUN_POLL_MS = 500;

const statusEl = document.getElementById("status");

function setStatus(message) {
  if (statusEl) statusEl.textContent = message;
  console.log(message);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForReady() {
  while (!window.posterExportApi?.isReady()) {
    await wait(READY_POLL_MS);
  }
}

async function waitForRunComplete(timeoutMs) {
  const startedAt = performance.now();
  while (window.posterExportApi?.isRunning()) {
    if (performance.now() - startedAt > timeoutMs) {
      throw new Error("Timed out waiting for soundtrack run to finish.");
    }
    await wait(RUN_POLL_MS);
  }
}

async function saveSvg(filename) {
  const svg = window.posterExportApi?.buildSVG();
  if (!svg) throw new Error(`No SVG content generated for ${filename}.`);

  const response = await fetch("/save-svg", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename, svg })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to save ${filename}: ${text}`);
  }
}

async function runBatchExport() {
  await waitForReady();
  const durationSec = window.posterExportApi.getDurationSec();
  const timeoutMs = Math.ceil((durationSec / EXPORT_PLAYBACK_RATE) * 1000) + 15000;

  for (let i = 1; i <= EXPORT_COUNT; i++) {
    const filename = `painted_${String(i).padStart(2, "0")}.svg`;
    setStatus(`Exporting ${i}/${EXPORT_COUNT}: ${filename}`);
    window.posterExportApi.prepareRun(EXPORT_SEED_BASE + i);
    await wait(100);
    window.posterExportApi.startRun(EXPORT_PLAYBACK_RATE);
    await waitForRunComplete(timeoutMs);
    await wait(EXPORT_SAVE_DELAY_MS);
    await saveSvg(filename);
  }

  setStatus("Batch export complete.");
}

window.addEventListener("load", () => {
  runBatchExport().catch((error) => {
    console.error(error);
    setStatus(`Export failed: ${error.message}`);
  });
});
