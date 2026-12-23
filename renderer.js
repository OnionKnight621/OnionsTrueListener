// Onion's True Listener — renderer (pixel-art skin).
// Audio: microphone -> PCM 16-bit mono 16kHz -> IPC to main -> transcription.
// UI: TV screen with hints/text, segment meter, custom dropdowns.

const screenInner = document.getElementById('screen-inner');
const screenEl = document.getElementById('screen');
const meterEl = document.getElementById('meter');
const copyBtn = document.getElementById('copy-btn');
const clearBtn = document.getElementById('clear-btn');
const scrbtns = document.getElementById('scrbtns');
const toggleBtn = document.getElementById('toggle');
const hotkeyBtn = document.getElementById('hotkey-btn');
const hotkeyVal = document.getElementById('hotkey-val');
const langDrop = document.getElementById('lang-drop');
const langVal = document.getElementById('lang-val');
const langPopup = document.getElementById('lang-popup');
const micDrop = document.getElementById('mic-drop');
const micVal = document.getElementById('mic-val');
const micPopup = document.getElementById('mic-popup');
const overlay = document.getElementById('overlay');
const modelListEl = document.getElementById('model-list');
const gpuLabelEl = document.getElementById('gpu-label');
const modelLabelEl = document.getElementById('model-label');
const llmLabelEl = document.getElementById('llm-label');
const cleanDrop = document.getElementById('clean-drop');
const cleanVal = document.getElementById('clean-val');
const updateChip = document.getElementById('update-chip');
const dictInfoEl = document.getElementById('dict-info');
const dictOpenBtn = document.getElementById('dict-open');
const dictReloadBtn = document.getElementById('dict-reload');

// Window controls
document.getElementById('min-btn').addEventListener('click', () => window.win.minimize());
document.getElementById('close-btn').addEventListener('click', () => window.win.close());
document.getElementById('opts-btn').addEventListener('click', openOptions);
document.getElementById('opts-close').addEventListener('click', () => overlay.classList.remove('show'));

const TARGET_RATE = 16000;
// Audio reaches us one block late, so recording runs on briefly after release;
// otherwise the last syllable is lost.
const BLOCK_SIZE = 1024; // 64ms at 16kHz
const TAIL_MS = 150;
const SEGMENTS = 22;

const LANGS = [
  { id: 'uk', short: 'UKR', label: 'UKR' },
  { id: 'en', short: 'ENG', label: 'ENG' },
  { id: 'auto', short: 'AUTO', label: 'AUTO' },
];

let audioCtx = null, source = null, processor = null, analyser = null, stream = null;
let chunks = [];
let capturing = false;        // audio is being recorded
let wantRecording = false;    // hotkey/button intent; the mic may still be opening
let micOpening = null;        // in-flight openMic(), shared by concurrent starts
let inputRate = TARGET_RATE;
let rafId = null;
let triggeredByPtt = false;

let selectedDeviceId = localStorage.getItem('mic') || null;  // null = default device
let currentLang = localStorage.getItem('lang') || 'uk';
let hotkeyName = 'F9';
let lastText = '';           // final text (cleaned, if cleanup ran)
let lastRaw = '';            // pre-cleanup text; '' when cleanup didn't run / no change
let lastFixes = [];          // dictionary substitutions from the last utterance
let modelReady = false;
let activeModelId = null;
let modelItems = [];      // catalog with downloaded/active flags (from main)
let downloadingGb = null; // size of the model currently downloading
let cleanupOn = false;    // second-pass LLM cleanup toggle

// ---------- Screen ----------
function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
// Result body: a single boxed text, or RAW vs FINAL side-by-side whenever a
// post-pass ran — so its impact is always visible, even when it changed nothing.
// "FIXED: келем → килим · гадо → Godot". Repeats collapse into one pair, since
// the same rule firing five times is one thing the user needs to know about.
function fixesHtml() {
  if (!lastFixes.length) return '';
  const pairs = [...new Set(lastFixes.map((h) => `${h.from} → ${h.to}`))];
  return `<div class="scr-fixes"><b>FIXED</b> ${escapeHtml(pairs.join(' · '))}</div>`;
}

function resultHtml(cleaned) {
  if (lastRaw) {
    const same = lastRaw === cleaned;
    return `<div class="scr-compare">
        <div class="scr-block">
          <div class="scr-blabel">RAW</div>
          <div class="scr-text scr-box">${escapeHtml(lastRaw)}</div>
        </div>
        <div class="scr-block">
          <div class="scr-blabel">FINAL${same ? ' · no change' : ''}</div>
          <div class="scr-text scr-box">${escapeHtml(cleaned)}</div>
        </div>
      </div>${fixesHtml()}`;
  }
  return `<div class="scr-text scr-box">${escapeHtml(cleaned)}</div>${fixesHtml()}`;
}

function renderScreen(state, payload = '') {
  let html = '';
  if (state === 'idle') {
    html = `<div class="scr-big">STANDBY</div>
      <div class="scr-hint">hold <b>${escapeHtml(hotkeyName)}</b> → speak → release</div>
      <div class="scr-hint">text is inserted at the cursor</div>`;
  } else if (state === 'listening') {
    html = `<div class="scr-big live">● REC</div>
      <div class="scr-hint">speak… release <b>${escapeHtml(hotkeyName)}</b></div>`;
  } else if (state === 'processing') {
    html = `<div class="scr-big">PROCESSING…</div>
      <div class="scr-hint">transcribing on GPU</div>`;
  } else if (state === 'cleaning') {
    html = `<div class="scr-big">CLEANING…</div>
      <div class="scr-hint">second-pass LLM tidy-up</div>`;
  } else if (state === 'capture') {
    html = `<div class="scr-big">PRESS…</div>
      <div class="scr-hint">a key or combo · <b>Esc</b> to cancel</div>`;
  } else if (state === 'choose') {
    const choices = modelItems.map((m) =>
      `<button class="scr-choice" data-model="${m.id}"><b>${escapeHtml(m.label)}</b> · ${m.gb} GB` +
      `<br><span>${escapeHtml(m.note)}</span></button>`).join('');
    html = `<div class="scr-choosehead">CHOOSE A MODEL</div>
      <div class="scr-choices">${choices}</div>`;
  } else if (state === 'downloading') {
    const pct = Math.round((payload || 0) * 100);
    const gb = downloadingGb != null ? downloadingGb : '?';
    html = `<div class="scr-big">DOWNLOADING…</div>
      <div class="scr-hint">${pct}% · one-time (~${gb} GB)</div>`;
  } else if (state === 'result') {
    html = resultHtml(payload);
  } else if (state === 'error') {
    html = `<div class="scr-big err">ERROR</div><div class="scr-hint">${escapeHtml(payload)}</div>`;
  }
  screenInner.innerHTML = html;
  screenEl.classList.toggle('live', state === 'listening');
  scrbtns.classList.toggle('show', state === 'result' && !!payload);
}

// ---------- Meter ----------
const segs = [];
for (let i = 0; i < SEGMENTS; i++) {
  const s = document.createElement('span');
  s.className = 'px-seg' + (i >= SEGMENTS - 4 ? ' hot' : '');
  meterEl.appendChild(s);
  segs.push(s);
}
function setMeter(level) {
  const lit = Math.round(level * SEGMENTS);
  for (let i = 0; i < SEGMENTS; i++) segs[i].classList.toggle('on', i < lit);
}

function beep(freq, ms = 120) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.07;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, ms);
  } catch {}
}

// ---------- Dropdowns ----------
function closeDropdowns() {
  langDrop.classList.remove('open');
  micDrop.classList.remove('open');
}
function buildPopup(popup, options, currentId, onPick) {
  popup.innerHTML = '';
  options.forEach((o) => {
    const el = document.createElement('div');
    el.className = 'px-opt' + (o.id === currentId ? ' sel' : '');
    el.textContent = o.label;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onPick(o);
      closeDropdowns();
    });
    popup.appendChild(el);
  });
}
langDrop.addEventListener('click', () => {
  if (languageLocked()) return;
  const wasOpen = langDrop.classList.contains('open');
  closeDropdowns();
  if (!wasOpen) {
    buildPopup(langPopup, LANGS, currentLang, (o) => setLang(o.id));
    langDrop.classList.add('open');
  }
});
micDrop.addEventListener('click', async () => {
  const wasOpen = micDrop.classList.contains('open');
  closeDropdowns();
  if (!wasOpen) {
    const opts = await getMicOptions();
    buildPopup(micPopup, opts, selectedDeviceId || '', (o) => setMic(o.id));
    micDrop.classList.add('open');
  }
});
document.addEventListener('click', (e) => {
  if (!langDrop.contains(e.target) && !micDrop.contains(e.target)) closeDropdowns();
});

function setLang(id) {
  currentLang = id;
  localStorage.setItem('lang', id);
  renderLang();
}
function languageLocked() {
  return !!modelItems.find((m) => m.id === activeModelId)?.autoLanguage;
}
// A locked selector shows AUTO but keeps currentLang, so the user's choice
// comes back when they switch to a model that accepts a language.
function renderLang() {
  const locked = languageLocked();
  const o = LANGS.find((l) => l.id === currentLang) || LANGS[0];
  langVal.textContent = locked ? 'AUTO' : o.short + ' ▾';
  langDrop.classList.toggle('locked', locked);
  langDrop.setAttribute('aria-disabled', String(locked));
  langDrop.title = locked ? 'This model detects the language itself' : '';
}
function micShort(label) {
  if (!label) return 'DEFAULT';
  return label.replace(/\s*\(.*\)$/, '').slice(0, 10).toUpperCase();
}
async function getMicOptions() {
  const opts = [{ id: '', short: 'DEFAULT', label: 'Default device' }];
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    all.filter((d) => d.kind === 'audioinput').forEach((d, i) => {
      opts.push({ id: d.deviceId, short: micShort(d.label), label: d.label || `Microphone ${i + 1}` });
    });
  } catch {}
  return opts;
}
async function setMic(id) {
  selectedDeviceId = id || null;
  localStorage.setItem('mic', id || '');
  const opts = await getMicOptions();
  const o = opts.find((m) => m.id === (id || '')) || opts[0];
  micVal.textContent = o.short + ' ▾';
  await resetMic();
}

// ---------- Audio ----------
function floatToInt16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
function downsample(buffer, inRate, outRate) {
  if (inRate === outRate) return buffer;
  const ratio = inRate / outRate;
  const newLen = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const idx = i * ratio;
    const i0 = Math.floor(idx);
    const i1 = Math.min(i0 + 1, buffer.length - 1);
    const frac = idx - i0;
    result[i] = buffer[i0] * (1 - frac) + buffer[i1] * frac;
  }
  return result;
}
async function resetMic() {
  if (capturing) return;
  try {
    if (processor) processor.disconnect();
    if (source) source.disconnect();
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (audioCtx) await audioCtx.close();
  } catch {}
  audioCtx = source = processor = analyser = stream = null;
}
async function ensureMic() {
  if (audioCtx && !micOpening) {
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    return;
  }
  micOpening ||= openMic().finally(() => { micOpening = null; });
  await micOpening;
}
async function openMic() {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
  });
  audioCtx = new AudioContext({ sampleRate: TARGET_RATE });
  inputRate = audioCtx.sampleRate;
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  source = audioCtx.createMediaStreamSource(stream);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  processor = audioCtx.createScriptProcessor(BLOCK_SIZE, 1, 1);
  processor.onaudioprocess = (e) => {
    if (!capturing) return;
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  };
  source.connect(processor);
  processor.connect(audioCtx.destination);
}
function meterLoop() {
  if (!capturing) return;
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const rms = Math.sqrt(sum / data.length);
  setMeter(Math.min(1, rms * 4));
  rafId = requestAnimationFrame(meterLoop);
}

async function start(byPtt = false) {
  if (capturing || !modelReady) return;
  wantRecording = true;
  try { await ensureMic(); } catch (e) { renderScreen('error', e.message); return; }
  if (!wantRecording || capturing) return; // released while the mic was opening
  triggeredByPtt = byPtt;
  chunks = [];
  capturing = true;
  beep(880, 120);
  renderScreen('listening');
  toggleBtn.textContent = '■ STOP';
  toggleBtn.classList.add('is-on');
  meterLoop();
}
async function stop() {
  if (!capturing || !wantRecording) { wantRecording = false; return; }
  wantRecording = false;
  await new Promise((resolve) => setTimeout(resolve, TAIL_MS));
  capturing = false;
  if (rafId) cancelAnimationFrame(rafId);
  setMeter(0);
  toggleBtn.textContent = '▶ START';
  toggleBtn.classList.remove('is-on');

  const length = chunks.reduce((a, c) => a + c.length, 0);
  let float = new Float32Array(length);
  let off = 0;
  for (const c of chunks) { float.set(c, off); off += c.length; }
  chunks = [];
  if (length === 0) { renderScreen('idle'); return; }

  if (inputRate !== TARGET_RATE) float = downsample(float, inputRate, TARGET_RATE);
  const pcm = floatToInt16(float);

  renderScreen('processing');
  toggleBtn.disabled = true;
  try {
    const res = await window.whisper.transcribe(pcm.buffer, currentLang);
    if (res.text) {
      let text = res.text;
      if (cleanupOn) {
        renderScreen('cleaning');
        text = await window.cleanup.run(text); // fails open to raw text in main
      }
      const fixed = await window.glossary.apply(text); // user dictionary, always last
      text = fixed.text;
      lastFixes = fixed.hits;
      lastRaw = (cleanupOn || text !== res.text) ? res.text : ''; // show the diff when anything ran
      lastText = text;
      beep(523, 150);
      await window.actions.copy(text); // auto-copy to clipboard
      if (triggeredByPtt) await window.actions.paste(text);
      renderScreen('result', text);
      remember(pcm, res, text);
    } else {
      renderScreen('idle');
      if (pcm.length >= TARGET_RATE) remember(pcm, res, ''); // over 1s: a miss, not a stray tap
    }
  } catch (e) {
    renderScreen('error', e.message);
  } finally {
    toggleBtn.disabled = false;
  }
}

// Fire and forget: a history failure must not affect dictation.
function remember(pcm, res, text) {
  const info = { model: res.model, language: res.language, ms: res.ms, raw: res.text, text };
  window.dictations.add(pcm.buffer, info).catch((e) => console.error('[history] not saved:', e));
}

// ---------- Models ----------
function setReady(ready) {
  modelReady = ready;
  toggleBtn.textContent = ready ? '▶ START' : '⚙ CHOOSE MODEL';
}

async function refreshModels() {
  const data = await window.model.list();
  modelItems = data.items;
  activeModelId = data.active;
  updateModelLabel();
  return data;
}
function updateModelLabel() {
  renderLang();
  const m = modelItems.find((x) => x.id === activeModelId);
  modelLabelEl.innerHTML = (m && m.downloaded) ? `Model: <b>${escapeHtml(m.label)}</b>` : '';
}

// Select a model as active; download it first if it isn't present yet.
async function selectModel(id, downloaded) {
  overlay.classList.remove('show');
  activeModelId = id;
  await window.model.setActive(id);
  updateModelLabel();
  if (downloaded) {
    setReady(true);
    renderScreen('idle');
    return;
  }
  const item = modelItems.find((m) => m.id === id);
  downloadingGb = item ? item.gb : null;
  toggleBtn.disabled = true;
  renderScreen('downloading', 0);
  const res = await window.model.download(id);
  toggleBtn.disabled = false;
  if (res.ok) { setReady(true); renderScreen('idle'); }
  else { setReady(false); renderScreen('error', res.error || 'download failed'); }
  refreshModels(); // refresh downloaded flags
}

window.model.onProgress((d) => {
  if (d.id === activeModelId) renderScreen('downloading', d.pct);
});

// Options panel (model list)
async function openOptions() {
  await renderModelList();
  updateDictUi(await window.glossary.info());
  overlay.classList.add('show');
}
async function renderModelList() {
  const data = await refreshModels();
  modelListEl.innerHTML = '';
  data.items.forEach((m) => {
    const row = document.createElement('div');
    row.className = 'px-mrow' + (m.id === data.active ? ' active' : '');

    const status = m.downloaded ? '<span class="px-mstatus ok">DOWNLOADED</span>'
                                : '<span class="px-mstatus">~' + m.gb + ' GB</span>';
    const trash = m.downloaded ? '<button class="px-mtrash">DEL</button>' : '';
    row.innerHTML =
      '<div class="px-mradio"></div>' +
      '<div class="px-minfo"><div class="px-mname">' + m.label +
      '<span class="px-mtag">' + m.gb + ' GB</span></div>' +
      '<div class="px-mnote">' + m.note + '</div></div>' +
      status + trash;

    // pick model (ignore clicks on the trash button / its confirm)
    row.addEventListener('click', (e) => {
      if (e.target.closest('.px-mtrash') || e.target.closest('.px-mconfirm')) return;
      selectModel(m.id, m.downloaded);
    });

    const trashBtn = row.querySelector('.px-mtrash');
    if (trashBtn) trashBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      askDelete(row, m);
    });

    modelListEl.appendChild(row);
  });
}
function askDelete(row, m) {
  const slot = row.querySelector('.px-mtrash');
  const confirm = document.createElement('div');
  confirm.className = 'px-mconfirm';
  confirm.innerHTML = 'delete? <button class="yes">yes</button><button class="no">no</button>';
  slot.replaceWith(confirm);
  confirm.querySelector('.no').addEventListener('click', (e) => { e.stopPropagation(); renderModelList(); });
  confirm.querySelector('.yes').addEventListener('click', async (e) => {
    e.stopPropagation();
    const wasActive = m.id === activeModelId;
    await window.model.remove(m.id);
    await renderModelList();
    if (wasActive) { setReady(false); renderScreen('choose'); } // active model gone
  });
}

toggleBtn.addEventListener('click', () => {
  if (!modelReady) { openOptions(); return; }
  if (capturing) stop(); else start(false);
});

// First-run quick picks rendered on the screen
screenInner.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-model]');
  if (!btn) return;
  const m = modelItems.find((x) => x.id === btn.dataset.model);
  selectModel(btn.dataset.model, m ? m.downloaded : false);
});

// ---------- GPU / backend label ----------
function updateGpu(d) {
  if (d) gpuLabelEl.innerHTML = `${escapeHtml(d.name)} · <b>${escapeHtml(d.backend)}</b>`;
}
window.gpu.onUpdate(updateGpu);
window.gpu.info().then(updateGpu);

// ---------- Cleanup (second-pass LLM) ----------
function updateCleanupUi(info) {
  cleanupOn = !!info.enabled;
  cleanVal.textContent = cleanupOn ? 'ON' : 'OFF';
  cleanDrop.classList.toggle('is-on', cleanupOn);
  const tail = info.downloaded ? (cleanupOn ? ' · on' : ' · off') : ' · not installed';
  llmLabelEl.innerHTML = `LLM: <b>${escapeHtml(info.label)}</b>${tail}`;
}
cleanDrop.addEventListener('click', async () => {
  await window.cleanup.setEnabled(!cleanupOn);
  updateCleanupUi(await window.cleanup.info());
});
window.cleanup.info().then(updateCleanupUi);

// ---------- Dictionary (glossary.json) ----------
function updateDictUi(info) {
  dictInfoEl.classList.toggle('err', !!info.error);
  dictInfoEl.textContent = info.error
    ? `invalid JSON — ${info.error}`
    : `${info.count} ${info.count === 1 ? 'entry' : 'entries'} · glossary.json`;
  dictInfoEl.title = info.path || '';
}
dictOpenBtn.addEventListener('click', () => window.glossary.open());
dictReloadBtn.addEventListener('click', async () => {
  updateDictUi(await window.glossary.reload());
});

copyBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  if (!lastText) return;
  await window.actions.copy(lastText);
  copyBtn.textContent = 'OK';
  setTimeout(() => (copyBtn.textContent = 'COPY'), 1000);
});

clearBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  lastText = '';
  lastRaw = '';
  lastFixes = [];
  renderScreen('idle');
});

// ---------- Hotkey ----------
hotkeyBtn.addEventListener('click', async () => {
  hotkeyBtn.classList.add('is-capturing');
  renderScreen('capture');
  const r = await window.hotkey.capture();
  hotkeyName = r.name;
  hotkeyVal.textContent = r.name;
  hotkeyBtn.classList.remove('is-capturing');
  renderScreen(lastText ? 'result' : 'idle', lastText);
});

// ---------- PTT ----------
window.ptt.onStart(() => start(true));
window.ptt.onStop(() => stop());

// ---------- Model updates ----------
// The chip carries the whole flow (offer -> progress -> result), so dictation with
// the current model goes on undisturbed while a file downloads.
const CHIP_TEXT = { update: '↓ UPDATE MODEL', new: '↓ NEW MODEL', news: '★ MODEL NEWS' };
let offer = null;
let installing = false;

function showOffer(next) {
  offer = next;
  updateChip.classList.toggle('show', !!offer);
  if (!offer) return;
  updateChip.textContent = CHIP_TEXT[offer.kind];
  updateChip.title = offer.kind === 'news' ? `${offer.label} is out · open its page` : `${offer.label} · ${offer.gb} GB`;
}
updateChip.addEventListener('click', async () => {
  if (!offer || installing) return;
  if (offer.kind === 'news') { showOffer(await window.updates.openNews(offer.id)); return; }
  installing = true;
  updateChip.textContent = '0%';
  const { kind } = offer;
  const res = await window.updates.install(offer.id);
  if (res.ok) {
    await refreshModels();
    updateChip.textContent = kind === 'new' ? '✓ SEE ⚙' : '✓ UPDATED';
    setTimeout(() => { installing = false; showOffer(res.next); }, 4000);
  } else {
    updateChip.textContent = '✕ RETRY';
    updateChip.title = res.error;
    installing = false;
  }
});
window.updates.onProgress((pct) => { updateChip.textContent = `${Math.round(pct * 100)}%`; });

// ---------- Init ----------
(async () => {
  setLang(currentLang);
  const opts = await getMicOptions();
  const mic = opts.find((o) => o.id === (selectedDeviceId || ''));
  if (!mic) selectedDeviceId = null; // saved mic is unplugged: use the default this session
  micVal.textContent = (mic || opts[0]).short + ' ▾';
  try { const r = await window.hotkey.get(); hotkeyName = r.name; hotkeyVal.textContent = r.name; } catch {}

  const data = await refreshModels();
  const active = data.items.find((m) => m.id === data.active);
  if (active && active.downloaded) {
    setReady(true);
    renderScreen('idle');
  } else {
    setReady(false);
    renderScreen('choose'); // first run: pick any of the available models
  }
  showOffer(await window.updates.check()); // last: nothing waits for the network
})();
