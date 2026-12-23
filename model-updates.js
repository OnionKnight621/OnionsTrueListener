// Decides what to offer the user, given what Hugging Face lists and what we have.
// Pure module: main.js does the fetching, downloading and config writes.

const WHISPER_REPO = 'ggerganov/whisper.cpp';

// Where a new model generation would show up in a format our engines can load.
// A new family elsewhere can't be found this way; it needs a catalog entry.
const WATCHED = [
  { repo: WHISPER_REPO, engine: 'whisper', newerThan: 3, pattern: /^ggml-large-v(\d+)(?:-turbo)?\.bin$/ },
  { repo: 'ggml-org/parakeet-GGUF', engine: 'parakeet', newerThan: 3, pattern: /^ggml-parakeet-.*-v(\d+)-q8_0\.bin$/ },
];

// Publishers whose next Parakeet we want to hear about. They don't ship files our
// engine reads, so this is only news with a link, never a download.
const NEWS_AUTHORS = ['moondream', 'nvidia'];
// Everything published before this was considered for the catalog. Bump on review.
const CATALOG_REVIEWED = '2026-12-23';

const reposToCheck = (models) => [...new Set([...models, ...WATCHED].map((x) => x.repo))];

// A downloaded file is outdated when the repo now holds a different one.
// `shas[id]` is what we installed; files that predate this check have none, so an
// equal size counts as the same file.
function updateOffers(models, shas, listings) {
  const offers = [];
  for (const m of models) {
    const remote = (listings[m.repo] || []).find((f) => f.path === m.file);
    if (m.localSize == null || !remote?.lfs) continue;
    const same = shas[m.id] ? shas[m.id] === remote.lfs.oid : m.localSize === remote.size;
    if (!same) offers.push({ kind: 'update', id: m.id, label: m.label, gb: toGb(remote.size), sha: remote.lfs.oid });
  }
  return offers;
}

function newModelOffers(models, listings) {
  const known = new Set(models.map((m) => m.file));
  const offers = [];
  for (const { repo, engine, newerThan, pattern } of WATCHED) {
    for (const { path: file, size, lfs } of listings[repo] || []) {
      const version = Number(pattern.exec(file)?.[1]);
      if (!(version > newerThan) || known.has(file) || !lfs) continue;
      const id = file.replace(/^ggml-|\.bin$/g, '');
      const model = { id, file, repo, engine, gb: toGb(size), label: id, note: 'New · not tested with this app' };
      offers.push({ kind: 'new', id, label: id, gb: model.gb, sha: lfs.oid, model });
    }
  }
  return offers;
}

function newsOffers(published, seen) {
  return published
    .filter((m) => m.createdAt >= CATALOG_REVIEWED && m.tags?.includes('uk') && !seen.includes(m.id))
    .map((m) => ({ kind: 'news', id: m.id, label: m.id }));
}

const toGb = (bytes) => Math.round(bytes / 1e8) / 10;

const findOffers = (models, shas, listings) => [
  ...updateOffers(models, shas, listings),
  ...newModelOffers(models, listings),
];

module.exports = { WHISPER_REPO, NEWS_AUTHORS, reposToCheck, findOffers, newsOffers };
