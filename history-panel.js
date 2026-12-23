// History panel: browse recent dictations and mark the badly recognized ones.
// Shares the page (and escapeHtml) with renderer.js, which feeds the history.
const histOverlay = document.getElementById('hist-overlay');
const histList = document.getElementById('hist-list');

const timeLabel = (iso) => new Date(iso).toLocaleString('uk-UA', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});

function historyRow(entry) {
  const row = document.createElement('details');
  row.className = 'px-hrow' + (entry.bad ? ' bad' : '');
  row.innerHTML = `
    <summary>
      <span class="px-hmeta">${escapeHtml(timeLabel(entry.at))} · ${escapeHtml(entry.model)}${entry.bad ? ' · BAD' : ''}</span>
      <span class="px-htext">${escapeHtml(entry.text || '(empty)')}</span>
    </summary>
    <textarea class="px-hnote" rows="3" aria-label="What was wrong"
      placeholder="What did you actually say, or what went wrong? (optional)">${escapeHtml(entry.note)}</textarea>
    <div class="px-dictrow">
      <button class="px-dictbtn save">${entry.bad ? 'SAVE NOTE' : 'MARK AS BAD'}</button>
      ${entry.bad ? '<button class="px-dictbtn unmark">UNMARK</button>' : ''}
      <span class="px-dictinfo"></span>
      <button class="px-mtrash del">DEL</button>
    </div>`;

  const note = row.querySelector('.px-hnote');
  const onClick = (selector, action) => row.querySelector(selector)?.addEventListener('click', async () => {
    try {
      await action();
      await renderHistory();
    } catch (e) {
      row.querySelector('.px-dictinfo').textContent = e.message; // keep the row, and the typed note
    }
  });
  onClick('.save', () => window.dictations.mark(entry.id, true, note.value));
  onClick('.unmark', () => window.dictations.mark(entry.id, false, note.value));

  // The first click arms the button, the second one deletes.
  const del = row.querySelector('.del');
  del.addEventListener('click', () => {
    del.textContent = 'SURE?';
    onClick('.del', () => window.dictations.remove(entry.id));
  }, { once: true });
  return row;
}

async function renderHistory() {
  try {
    const entries = await window.dictations.list();
    histList.replaceChildren(...entries.map(historyRow));
    if (!entries.length) histList.textContent = 'Nothing here yet.';
  } catch (e) {
    histList.textContent = `Can't read the history: ${e.message}`;
  }
}

document.getElementById('hist-btn').addEventListener('click', async () => {
  await renderHistory();
  histOverlay.classList.add('show');
});
document.getElementById('hist-close').addEventListener('click', () => histOverlay.classList.remove('show'));
document.getElementById('hist-folder').addEventListener('click', () => window.dictations.openFolder());
