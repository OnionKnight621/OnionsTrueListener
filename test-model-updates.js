// Unit tests for the model update check. Run: node test-model-updates.js
const test = require('node:test');
const assert = require('node:assert');
const { WHISPER_REPO, reposToCheck, findOffers, newsOffers } = require('./model-updates');

const LARGE = { id: 'large-v3', file: 'ggml-large-v3.bin', repo: WHISPER_REPO, label: 'Large-v3', localSize: 100 };
const remote = (path, size, oid) => ({ path, size, lfs: { oid } });
const offers = (models, shas, files, repo = WHISPER_REPO) =>
  findOffers(models, shas, { [repo]: files }).map((o) => `${o.kind}:${o.id}`);

test('nothing to offer when the file is unchanged', () => {
  assert.deepEqual(offers([LARGE], { 'large-v3': 'a' }, [remote(LARGE.file, 100, 'a')]), []);
  assert.deepEqual(offers([LARGE], {}, [remote(LARGE.file, 100, 'a')]), []); // no sha recorded: size decides
});

test('offers an update when the remote file differs', () => {
  assert.deepEqual(offers([LARGE], { 'large-v3': 'a' }, [remote(LARGE.file, 100, 'b')]), ['update:large-v3']);
  assert.deepEqual(offers([LARGE], {}, [remote(LARGE.file, 101, 'b')]), ['update:large-v3']);
});

test('models that are not downloaded are not updated', () => {
  assert.deepEqual(offers([{ ...LARGE, localSize: null }], {}, [remote(LARGE.file, 101, 'b')]), []);
});

test('offers only newer generations, in the variants we can use', () => {
  const files = ['ggml-large-v2.bin', 'ggml-large-v3-turbo.bin', 'ggml-large-v4.bin', 'ggml-large-v4-turbo.bin',
    'ggml-large-v4-q5_0.bin', 'ggml-large-v4-encoder.mlmodelc.zip'].map((f) => remote(f, 1, 'x'));
  assert.deepEqual(offers([LARGE], {}, files), ['new:large-v4', 'new:large-v4-turbo']);
  assert.deepEqual(offers([{ ...LARGE, file: 'ggml-large-v4.bin', localSize: null }], {}, files), ['new:large-v4-turbo']);
});

test('new parakeet generations carry their engine', () => {
  const repo = 'ggml-org/parakeet-GGUF';
  const files = ['v3-q8_0', 'v4-q8_0', 'v4-f16'].map((v) => remote(`ggml-parakeet-tdt-0.6b-${v}.bin`, 1, 'x'));
  const [offer, ...rest] = findOffers([], {}, { [repo]: files });
  assert.equal(offer.model.engine, 'parakeet');
  assert.equal(offer.id, 'parakeet-tdt-0.6b-v4-q8_0');
  assert.equal(rest.length, 0);
  assert.ok(reposToCheck([LARGE]).includes(repo));
});

test('announces only new, unseen models that support Ukrainian', () => {
  const model = (id, createdAt, ...tags) => ({ id, createdAt, tags });
  const published = [
    model('moondream/parakeet-ultra-2', '2027-02-01T00:00:00.000Z', 'uk', 'en'),
    model('nvidia/parakeet-ja', '2027-02-01T00:00:00.000Z', 'ja'),
    model('nvidia/parakeet-v4', '2027-02-01T00:00:00.000Z', 'uk'),
    model('moondream/parakeet-ultra', '2026-09-22T00:00:00.000Z', 'uk'),
  ];
  assert.deepEqual(newsOffers(published, ['nvidia/parakeet-v4']).map((o) => o.id), ['moondream/parakeet-ultra-2']);
});
