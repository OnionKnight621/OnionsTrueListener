// Recent dictations with their audio, so recognition errors can be marked in the
// app and studied later. Unmarked entries rotate; marked ones stay until deleted.
//
// Owns one directory: index.json (newest first) plus <id>.wav per entry.
const fs = require('fs');
const path = require('path');

const KEEP_UNMARKED = 20;
const SAMPLE_RATE = 16000;

// Split into what stays and what rotates out. Pure.
function prune(entries, keep = KEEP_UNMARKED) {
  let unmarked = 0;
  const kept = [];
  const dropped = [];
  for (const e of entries) (e.bad || ++unmarked <= keep ? kept : dropped).push(e);
  return { kept, dropped };
}

// Wrap 16-bit mono PCM in a WAV header. Pure.
function toWav(pcm) {
  const data = Buffer.from(pcm);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); // fmt chunk size
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(SAMPLE_RATE, 24);
  head.writeUInt32LE(SAMPLE_RATE * 2, 28); // bytes per second
  head.writeUInt16LE(2, 32); // bytes per sample
  head.writeUInt16LE(16, 34); // bits per sample
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

function openHistory(dir) {
  const indexPath = path.join(dir, 'index.json');
  const wavPath = (id) => path.join(dir, `${id}.wav`);

  // A missing file is an empty history. A broken one throws: treating it as empty
  // would overwrite the user's notes on the next dictation.
  function list() {
    if (!fs.existsSync(indexPath)) return [];
    return JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  }

  // Rename is atomic, so a crash mid-write can't corrupt the index.
  function write(entries) {
    const tmp = indexPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(entries, null, 2));
    fs.renameSync(tmp, indexPath);
  }

  function add(pcm, info) {
    fs.mkdirSync(dir, { recursive: true });
    const entries = list();
    const id = Math.max(Date.now(), (entries[0]?.id || 0) + 1); // unique and ordered
    const entry = { id, at: new Date(id).toISOString(), ...info, bad: false, note: '' };
    fs.writeFileSync(wavPath(id), toWav(pcm));
    const { kept, dropped } = prune([entry, ...entries]);
    write(kept);
    for (const e of dropped) fs.rmSync(wavPath(e.id), { force: true });
  }

  function mark(id, bad, note) {
    write(list().map((e) => (e.id === id ? { ...e, bad: !!bad, note: String(note || '').trim() } : e)));
  }

  function remove(id) {
    const entries = list();
    if (!entries.some((e) => e.id === id)) return; // also keeps foreign ids out of the path
    write(entries.filter((e) => e.id !== id));
    fs.rmSync(wavPath(id), { force: true });
  }

  return { list, add, mark, remove };
}

module.exports = { openHistory, prune, toWav, KEEP_UNMARKED };
