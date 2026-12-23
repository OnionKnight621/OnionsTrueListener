// Unit tests for the dictation history. Run: node test-history.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openHistory, toWav, KEEP_UNMARKED } = require('./history');

const PCM = new Int16Array([1, -1, 300]).buffer;

function tempHistory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'otl-history-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return { dir, history: openHistory(dir) };
}

test('unmarked entries rotate with their audio, marked ones stay', (t) => {
  const { dir, history } = tempHistory(t);
  history.add(PCM, { text: 'first' });
  const { id } = history.list()[0];
  history.mark(id, true, ' what I said ');
  for (let i = 0; i < KEEP_UNMARKED + 5; i++) history.add(PCM, { text: `t${i}` });

  const entries = history.list();
  assert.equal(entries.length, KEEP_UNMARKED + 1);
  assert.equal(entries[0].text, `t${KEEP_UNMARKED + 4}`); // newest first
  assert.deepEqual([entries.at(-1).id, entries.at(-1).note], [id, 'what I said']);
  const wavs = fs.readdirSync(dir).filter((f) => f.endsWith('.wav'));
  assert.deepEqual(wavs.sort(), entries.map((e) => `${e.id}.wav`).sort());
});

test('remove deletes the entry and its audio, and ignores unknown ids', (t) => {
  const { dir, history } = tempHistory(t);
  history.add(PCM, { text: 'x' });
  history.remove('../index');
  assert.equal(history.list().length, 1);
  history.remove(history.list()[0].id);
  assert.deepEqual(fs.readdirSync(dir), ['index.json']);
});

test('a broken index is never overwritten', (t) => {
  const { dir, history } = tempHistory(t);
  const index = path.join(dir, 'index.json');
  fs.writeFileSync(index, '[{"note": "precious"');
  assert.throws(() => history.add(PCM, { text: 'x' }));
  assert.equal(fs.readFileSync(index, 'utf8'), '[{"note": "precious"');
  assert.deepEqual(fs.readdirSync(dir), ['index.json']);
});

test('toWav writes a valid 16kHz mono header', () => {
  const wav = toWav(PCM);
  assert.equal(wav.length, 44 + 6);
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt32LE(40), 6);
  assert.equal(wav.readInt16LE(48), 300);
});
