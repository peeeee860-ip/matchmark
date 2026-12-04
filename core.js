export const TAGS = [
  {id: 'goal', name: 'Goal', label: 'ゴール', color: '#ff782d', rgb: [65535, 30840, 11565], note: false},
  {id: 'conceded', name: 'Conceded', label: '失点', color: '#4d9dff', rgb: [19789, 40349, 65535], note: false},
  {id: 'good', name: '良い', label: '良い', color: '#8bd8cc', rgb: [35723, 55512, 52428], note: true},
  {id: 'bad', name: '悪い', label: '悪い', color: '#bdc0f4', rgb: [48573, 49344, 62708], note: true},
  {id: 'other', name: 'その他', label: 'その他', color: '#dce2e6', rgb: [56540, 58082, 59110], note: true}
];
export const WINDOWS = [
  {id: 'point', name: 'ポイント（タップ位置から1秒）', before: 0, after: 0},
  {id: '5-5', name: '5秒前 〜 5秒後', before: 5, after: 5},
  {id: '10-5', name: '10秒前 〜 5秒後', before: 10, after: 5},
  {id: '10-10', name: '10秒前 〜 10秒後', before: 10, after: 10},
  {id: '20-10', name: '20秒前 〜 10秒後', before: 20, after: 10},
  {id: '30-10', name: '30秒前 〜 10秒後', before: 30, after: 10},
  {id: '30-30', name: '30秒前 〜 30秒後', before: 30, after: 30}
];
export function makeSession(name = '', now = Date.now()) {
  return {id: crypto.randomUUID(), name, createdAt: now, elapsed: 0, startedAt: null, window: 'point', events: [], recordingMode: 'continuous', phase: 'ready', matchElapsed: 0, matchAnchor: null};
}
export function migrateSession(session) {
  session.recordingMode ??= 'continuous';
  session.phase ??= 'ready';
  session.matchElapsed ??= 0;
  session.matchAnchor ??= null;
  return session;
}
export function matchSeconds(session, now = Date.now()) {
  return (session.matchElapsed ?? 0) + (session.matchAnchor == null ? 0 : Math.max(0, elapsedSeconds(session, now) - session.matchAnchor));
}
export function advancePhase(session, now = Date.now()) {
  migrateSession(session);
  if (session.phase === 'halftime' && session.recordingMode === 'split') {
    startTimer(session, now);
    session.phase = 'secondReady';
    session.matchElapsed = 0;
    return true;
  }
  if (session.startedAt === null) return false;
  if (['ready', 'halftime', 'secondReady'].includes(session.phase)) {
    session.phase = session.phase === 'ready' ? 'first' : 'second';
    session.matchElapsed = 0;
    session.matchAnchor = elapsedSeconds(session, now);
  } else if (['first', 'second'].includes(session.phase)) {
    session.matchElapsed = matchSeconds(session, now);
    session.matchAnchor = null;
    session.phase = session.phase === 'first' ? 'halftime' : 'finished';
    if (session.recordingMode === 'split' && session.phase === 'halftime') pauseTimer(session, now);
  } else return false;
  return true;
}
export function elapsedSeconds(session, now = Date.now()) {
  return Math.max(0, session.elapsed + (session.startedAt === null ? 0 : Math.max(0, now - session.startedAt) / 1000));
}
export function startTimer(session, now = Date.now()) {
  if (session.startedAt === null) session.startedAt = now;
}
export function pauseTimer(session, now = Date.now()) {
  session.elapsed = elapsedSeconds(session, now);
  session.startedAt = null;
}
export function addEvent(session, tagId, now = Date.now()) {
  if (session.startedAt === null || !TAGS.some(tag => tag.id === tagId)) return null;
  const win = WINDOWS.find(w => w.id === session.window) ?? WINDOWS[0];
  const event = {id: crypto.randomUUID(), tag: tagId, time: elapsedSeconds(session, now), before: win.before, after: win.after, note: ''};
  if (['first', 'second'].includes(session.phase)) {
    event.period = session.phase;
    event.matchTime = matchSeconds(session, now);
  }
  session.events.push(event);
  return event;
}
export function formatTime(seconds) {
  const value = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}
export function escapeXML(text) {
  return String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[c]));
}
export function chronologicalEvents(events) {
  return [...events].sort((a, b) => a.time - b.time);
}
export function toSportscodeXML(session) {
  const events = chronologicalEvents(session.events).filter(e => TAGS.some(t => t.id === e.tag));
  const instances = events.map((event, i) => {
    const tag = TAGS.find(t => t.id === event.tag);
    const startSeconds = Math.max(0, event.time - event.before);
    const start = startSeconds.toFixed(3);
    // Hudl needs a visible interval even when the operator selects a point.
    const end = Math.max(startSeconds + 1, event.time + event.after).toFixed(3);
    const note = tag.note && event.note.trim() ? `\n<label><text>${escapeXML(event.note.trim())}</text></label>` : '';
    return `<instance>\n<ID>${i + 1}</ID>\n<start>${start}</start>\n<end>${end}</end>\n<code>${escapeXML(tag.name)}</code>${note}\n</instance>`;
  }).join('\n');
  const rows = TAGS.filter(t => events.some(e => e.tag === t.id)).map(t => `<row>\n<code>${escapeXML(t.name)}</code>\n<R>${t.rgb[0]}</R>\n<G>${t.rgb[1]}</G>\n<B>${t.rgb[2]}</B>\n</row>`).join('\n');
  return `<file>\n<ALL_INSTANCES>\n${instances}\n</ALL_INSTANCES>\n<ROWS>\n${rows}\n</ROWS>\n</file>\n`;
}
export function recordRows(session) {
  return chronologicalEvents(session.events).map(event => {
    const tag = TAGS.find(t => t.id === event.tag);
    const hasMatchTime = ['first', 'second'].includes(event.period) && Number.isFinite(event.matchTime);
    return {
      cameraSeconds: event.time.toFixed(3), cameraTime: formatTime(event.time),
      period: hasMatchTime ? (event.period === 'first' ? '前半' : '後半') : '未記録',
      matchSeconds: hasMatchTime ? event.matchTime.toFixed(3) : '—',
      matchTime: hasMatchTime ? formatTime(event.matchTime) : '—',
      tag: tag ? tag.name : event.tag, label: tag ? tag.label : '',
      note: tag?.note ? event.note : '',
      window: event.before === 0 && event.after === 0 ? 'ポイント' : `前${event.before}秒 / 後${event.after}秒`
    };
  });
}
export function exportFilename(session) {
  const date = new Date(session.createdAt);
  const day = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const name = (session.name.trim() || 'MatchMark').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80);
  return `${name}_${day}.xml`;
}
export function validSession(s) {
  if (s && ((s.recordingMode !== undefined && !['continuous', 'split'].includes(s.recordingMode)) || (s.phase !== undefined && !['ready', 'first', 'halftime', 'secondReady', 'second', 'finished'].includes(s.phase)) || (s.matchElapsed !== undefined && (!Number.isFinite(s.matchElapsed) || s.matchElapsed < 0)) || (s.matchAnchor != null && (!Number.isFinite(s.matchAnchor) || s.matchAnchor < 0)))) return false;
  return s && typeof s.id === 'string' && typeof s.name === 'string' && Number.isFinite(s.createdAt) && Number.isFinite(s.elapsed) && s.elapsed >= 0 && (s.startedAt === null || Number.isFinite(s.startedAt)) && WINDOWS.some(w => w.id === s.window) && Array.isArray(s.events) && s.events.every(e => typeof e.id === 'string' && TAGS.some(t => t.id === e.tag) && Number.isFinite(e.time) && e.time >= 0 && Number.isFinite(e.before) && e.before >= 0 && Number.isFinite(e.after) && e.after >= 0 && typeof e.note === 'string');
}
