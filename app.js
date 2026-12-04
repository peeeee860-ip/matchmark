import {TAGS, WINDOWS, makeSession, migrateSession, matchSeconds, advancePhase, elapsedSeconds, startTimer, pauseTimer, addEvent, formatTime, chronologicalEvents, recordRows, toSportscodeXML, exportFilename, validSession} from './core.js?v=1.3.0';

const $ = id => document.getElementById(id);
const STORAGE_KEY = 'matchmark.v1';
let store;
let storageAvailable = true;
try {
  const raw = localStorage.getItem(STORAGE_KEY);
  const parsed = raw ? JSON.parse(raw) : null;
  if (parsed && Array.isArray(parsed.sessions) && parsed.sessions.length > 0 && parsed.sessions.every(validSession) && parsed.sessions.some(s => s.id === parsed.active)) store = parsed;
  else if (raw) throw new Error('Invalid saved data');
} catch {
  storageAvailable = false;
}
if (!store) {const initial = makeSession(); store = {active: initial.id, sessions: [initial]};}
store.sessions.forEach(migrateSession);
let session = store.sessions.find(s => s.id === store.active);
let noteTarget = null;
let editTarget = null;
let toastTimer;
let wakeLock;
let undoOperation = null;

function save() {
  try {
    if (!storageAvailable) throw new Error('Storage unavailable');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    $('storage-warning').hidden = true;
    $('save-status').textContent = '端末に自動保存';
  } catch {
    $('storage-warning').hidden = false;
    $('save-status').textContent = '保存できません';
  }
}
function toast(message, action) {
  clearTimeout(toastTimer);
  const el = $('toast');
  el.replaceChildren(document.createTextNode(message));
  if (action) {
    const button = document.createElement('button');
    button.textContent = '元に戻す';
    button.addEventListener('click', () => {action(); el.hidden = true;}, {once: true});
    el.append(button);
  }
  el.hidden = false;
  toastTimer = setTimeout(() => {el.hidden = true;}, action ? 7000 : 2400);
}
function setOptions(select) {
  select.replaceChildren(...WINDOWS.map(w => {
    const option = document.createElement('option'); option.value = w.id; option.textContent = w.name; return option;
  }));
}
setOptions($('window-select')); setOptions($('edit-window'));
function windowSummary(before, after) {return before === 0 && after === 0 ? 'ポイント' : `前${before}秒 / 後${after}秒`;}
function renderClock() {
  const running = session.startedAt !== null;
  $('clock').textContent = formatTime(matchSeconds(session));
  $('video-clock').textContent = formatTime(elapsedSeconds(session));
  const phases = {ready: 'キックオフ前', first: '前半', halftime: 'ハーフタイム', secondReady: '後半キックオフ前', second: '後半', finished: '試合終了'};
  $('phase-label').textContent = phases[session.phase];
  $('mode-select').value = session.recordingMode;
  $('mode-select').disabled = running || session.elapsed > 0 || session.events.length > 0;
  $('first-half-button').disabled = !running || session.phase !== 'ready';
  $('second-half-button').disabled = !running || !['halftime', 'secondReady'].includes(session.phase) || (session.recordingMode === 'split' && session.phase === 'halftime');
  $('first-half-button').classList.toggle('current-half', session.phase === 'first');
  $('second-half-button').classList.toggle('current-half', session.phase === 'second');
  const recordingSecond = session.phase === 'halftime' && session.recordingMode === 'split';
  $('phase-button').hidden = !['first', 'second'].includes(session.phase) && !recordingSecond;
  $('phase-button').textContent = recordingSecond ? '後半録画開始' : (session.phase === 'first' ? '前半終了' : '試合終了');
  $('phase-button').disabled = !running && !recordingSecond;
  $('timer-button').disabled = session.phase === 'halftime' && session.recordingMode === 'split';
  $('record-status').classList.toggle('running', running);
  $('record-status').lastChild.textContent = running ? '記録中' : (session.elapsed > 0 ? '一時停止中' : '開始前');
  $('timer-button').classList.toggle('is-running', running);
  $('timer-icon').textContent = running ? 'Ⅱ' : '▶';
  $('timer-label').textContent = running ? '映像時計を停止' : (session.elapsed > 0 ? '映像時計を再開' : '録画開始');
  $('clock-hint').textContent = session.phase === 'halftime' && session.recordingMode === 'split' ? '後半の撮影再開に合わせて「後半録画開始」' : (running ? 'カメラの録画中は映像時計も進めます' : 'カメラの録画開始・停止に合わせて操作');
  $('tag-hint').textContent = running ? 'タップした瞬間を記録' : '開始してタグを選択';
  document.querySelectorAll('[data-tag]').forEach(button => {button.disabled = !running;});
}
function renderHistory() {
  $('total-count').textContent = session.events.length;
  $('history-empty').hidden = session.events.length > 0;
  $('event-list').hidden = session.events.length === 0;
  $('export-button').disabled = session.events.length === 0;
  $('record-sheet-button').disabled = session.events.length === 0;
  $('undo-button').disabled = session.events.length === 0;
  for (const tag of TAGS) $('count-' + tag.id).textContent = session.events.filter(e => e.tag === tag.id).length;
  const fragment = document.createDocumentFragment();
  for (const event of chronologicalEvents(session.events)) {
    const tag = TAGS.find(t => t.id === event.tag);
    const li = document.createElement('li'); li.className = 'event-row';
    const button = document.createElement('button'); button.className = 'event-button';
    button.dataset.event = event.id;
    button.setAttribute('aria-label', `${formatTime(event.time)} ${tag.name}を編集${event.note ? '、' + event.note : ''}`);
    const time = document.createElement('span'); time.className = 'event-time'; time.textContent = event.period ? `${event.period === 'first' ? '前半' : '後半'} ${formatTime(event.matchTime)}` : formatTime(event.time);
    const details = document.createElement('span'); details.className = 'event-details'; details.dataset.tag = tag.id;
    const name = document.createElement('span'); name.className = 'event-name'; name.textContent = tag.name;
    const note = document.createElement('span'); note.className = 'event-note'; note.textContent = `${event.period ? '映像 ' + formatTime(event.time) + ' · ' : ''}${event.note || windowSummary(event.before, event.after)}`;
    const chevron = document.createElement('span'); chevron.className = 'event-chevron'; chevron.textContent = '›'; chevron.setAttribute('aria-hidden', 'true');
    details.append(name, note); button.append(time, details, chevron); li.append(button); fragment.append(li);
  }
  $('event-list').replaceChildren(fragment);
}
function render() {
  $('match-title').textContent = session.name.trim() || '新しい試合';
  const win = WINDOWS.find(w => w.id === session.window);
  $('window-summary').textContent = windowSummary(win.before, win.after);
  renderClock(); renderHistory();
}
async function syncWakeLock() {
  if (session.startedAt !== null && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
    if (!wakeLock || wakeLock.released) {
      try {wakeLock = await navigator.wakeLock.request('screen');} catch { /* Timer continues without a screen lock. */ }
    }
  } else if (wakeLock) {try {await wakeLock.release();} catch {} wakeLock = null;}
}
$('timer-button').addEventListener('click', () => {
  if (session.startedAt === null) startTimer(session);
  else pauseTimer(session);
  save(); renderClock(); syncWakeLock();
});
$('mode-select').addEventListener('change', () => {
  if (session.startedAt !== null || session.elapsed > 0 || session.events.length) return;
  session.recordingMode = $('mode-select').value; save(); renderClock();
});
$('first-half-button').addEventListener('click', changePhase);
$('second-half-button').addEventListener('click', changePhase);
$('phase-button').addEventListener('click', () => {
  const ending = ['first', 'second'].includes(session.phase);
  if (ending) {
    $('phase-confirm-title').textContent = session.phase === 'first' ? '前半を終了しますか？' : '試合を終了しますか？';
    $('phase-confirm-hint').textContent = session.phase === 'first' && session.recordingMode === 'split' ? 'カメラの録画停止に合わせて終了してください。映像時計も止まります。' : '試合時計を止めます。映像時計は録画が続く間、進みます。';
    $('phase-dialog').showModal();
  } else changePhase();
});
function changePhase() {
  if (advancePhase(session)) {save(); renderClock(); syncWakeLock();}
}
$('phase-confirm').addEventListener('click', () => {changePhase(); $('phase-dialog').close();});
$('tag-grid').addEventListener('click', e => {
  const button = e.target.closest('[data-tag]');
  if (!button || button.disabled) return;
  const event = addEvent(session, button.dataset.tag);
  if (!event) return;
  undoOperation = null;
  save(); renderHistory();
  const tag = TAGS.find(t => t.id === event.tag);
  button.classList.add('flash'); setTimeout(() => button.classList.remove('flash'), 140);
  if ('vibrate' in navigator) navigator.vibrate(15);
  if (tag.note) {
    noteTarget = event.id;
    $('quick-note-title').textContent = `${formatTime(event.time)} ${tag.name} · メモ（任意）`;
    $('quick-note-input').value = '';
    $('quick-note').hidden = false;
  } else closeNote();
  toast(`${formatTime(event.time)} ${tag.name} を記録`);
});
function closeNote() {noteTarget = null; $('quick-note').hidden = true;}
$('close-note').addEventListener('click', closeNote);
$('quick-note-input').addEventListener('input', () => {
  const event = session.events.find(e => e.id === noteTarget);
  if (event) {event.note = $('quick-note-input').value; save(); renderHistory();}
});
$('quick-note-input').addEventListener('keydown', e => {if (e.key === 'Enter' && !e.isComposing) {e.preventDefault(); e.target.blur(); closeNote();}});
function removeEvent(id) {
  const index = session.events.findIndex(e => e.id === id);
  if (index < 0) return;
  const event = session.events.splice(index, 1)[0];
  const sessionId = session.id;
  const restore = () => {
    if (!undoOperation || session.id !== sessionId) return;
    session.events.splice(Math.min(index, session.events.length), 0, event);
    undoOperation = null; save(); renderHistory();
  };
  undoOperation = restore;
  if (noteTarget === id) closeNote();
  save(); renderHistory(); toast('記録を取り消しました', restore);
}
$('undo-button').addEventListener('click', () => {
  const last = session.events.at(-1); if (last) removeEvent(last.id);
});
function openSettings() {
  $('name-input').value = session.name;
  $('window-select').value = session.window;
  $('settings-dialog').showModal();
}
$('settings-button').addEventListener('click', openSettings);
$('window-button').addEventListener('click', () => {openSettings(); $('window-select').focus();});
$('settings-form').addEventListener('submit', e => {
  e.preventDefault(); session.name = $('name-input').value.trim(); session.window = $('window-select').value;
  save(); render(); $('settings-dialog').close();
});
$('event-list').addEventListener('click', e => {
  const button = e.target.closest('[data-event]');
  if (!button) return;
  const event = session.events.find(e => e.id === button.dataset.event);
  if (!event) return;
  editTarget = event.id;
  const tag = TAGS.find(t => t.id === event.tag);
  $('edit-title').textContent = tag.name;
  $('edit-time').textContent = formatTime(event.time);
  $('edit-note-field').hidden = !tag.note;
  $('edit-note').value = event.note;
  $('edit-window').value = WINDOWS.find(w => w.before === event.before && w.after === event.after)?.id || 'point';
  $('edit-dialog').showModal();
});
$('edit-form').addEventListener('submit', e => {
  e.preventDefault(); const event = session.events.find(e => e.id === editTarget); if (!event) return;
  const tag = TAGS.find(t => t.id === event.tag);
  event.note = tag.note ? $('edit-note').value : '';
  const win = WINDOWS.find(w => w.id === $('edit-window').value);
  event.before = win.before; event.after = win.after;
  if (noteTarget === event.id) $('quick-note-input').value = event.note;
  save(); renderHistory(); $('edit-dialog').close(); toast('保存しました');
});
$('delete-event').addEventListener('click', () => {removeEvent(editTarget); $('edit-dialog').close();});
$('export-button').addEventListener('click', () => {
  if (!session.events.length) return;
  const blob = new Blob([toSportscodeXML(session)], {type: 'application/xml;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = exportFilename(session); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(`${session.events.length}件のXMLを書き出しました`);
});
$('record-sheet-button').addEventListener('click', () => {
  $('sheet-match-name').textContent = session.name.trim() || '無題の試合';
  $('sheet-meta').textContent = `${new Intl.DateTimeFormat('ja-JP', {year:'numeric',month:'long',day:'numeric'}).format(session.createdAt)} · ${session.events.length}件 · ${session.recordingMode === 'split' ? 'タイプ2（前後半を結合）' : 'タイプ1（連続録画）'}`;
  const rows = recordRows(session);
  $('sheet-body').replaceChildren(...rows.map((row, index) => {
    const tr = document.createElement('tr');
    for (const value of [index + 1, `${row.cameraTime}\n${row.cameraSeconds}秒`, row.period, `${row.matchTime}\n${row.matchSeconds === '—' ? '—' : row.matchSeconds + '秒'}`, row.tag === row.label ? row.tag : `${row.tag}（${row.label}）`, row.note || '—', row.window]) {
      const td = document.createElement('td'); td.dataset.label = ['No.', 'カメラ時間', '前後半', '試合時間', 'タグ', 'メモ', 'シーケンス幅'][tr.children.length]; td.textContent = value; tr.append(td);
    }
    return tr;
  }));
  $('sheet-warning').hidden = !rows.some(r => r.period === '未記録');
  $('sheet-dialog').showModal();
});
$('sheet-print-button').addEventListener('click', () => window.print());
$('help-button').addEventListener('click', () => $('help-dialog').showModal());
$('new-match-button').addEventListener('click', () => {$('new-name').value = ''; $('new-dialog').showModal();});
$('new-form').addEventListener('submit', e => {
  e.preventDefault(); pauseTimer(session); const next = makeSession($('new-name').value.trim()); next.window = session.window;
  store.sessions.push(next); store.active = next.id; session = next; undoOperation = null; closeNote(); save(); render(); syncWakeLock(); $('new-dialog').close();
});
$('sessions-button').addEventListener('click', () => {
  const fragment = document.createDocumentFragment();
  for (const s of [...store.sessions].reverse()) {
    const button = document.createElement('button'); button.className = 'session-item'; button.dataset.session = s.id; button.setAttribute('aria-current', String(s.id === session.id));
    const name = document.createElement('strong'); name.textContent = s.name.trim() || '無題の試合';
    const info = document.createElement('span'); info.textContent = `${new Intl.DateTimeFormat('ja-JP', {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(s.createdAt)} · ${s.events.length}件`;
    button.append(name, info); fragment.append(button);
  }
  $('session-list').replaceChildren(fragment); $('sessions-dialog').showModal();
});
$('session-list').addEventListener('click', e => {
  const button = e.target.closest('[data-session]'); if (!button) return;
  const next = store.sessions.find(s => s.id === button.dataset.session); if (!next) return;
  if (session !== next) {pauseTimer(session); session = next; store.active = next.id; undoOperation = null; closeNote(); save(); render(); syncWakeLock();}
  $('sessions-dialog').close();
});
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', e => {
  if (e.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dialog.close();
}));
// Reloading or backgrounding does not pause the match clock.
document.addEventListener('visibilitychange', () => {if (!document.hidden) renderClock(); syncWakeLock();});
window.addEventListener('pageshow', () => {render(); syncWakeLock();});
// Avoid silently overwriting a match if the app is open in two tabs.
window.addEventListener('storage', e => {
  if (e.key !== STORAGE_KEY) return;
  try {
    const updated = JSON.parse(e.newValue);
    if (!updated || !Array.isArray(updated.sessions) || !updated.sessions.length || !updated.sessions.every(validSession) || !updated.sessions.some(s => s.id === updated.active)) return;
    updated.sessions.forEach(migrateSession);
    store = updated; session = store.sessions.find(s => s.id === store.active); undoOperation = null; closeNote();
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    render(); syncWakeLock(); toast('別のタブの記録を反映しました');
  } catch {}
});
setInterval(renderClock, 250);
save(); render(); syncWakeLock();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
