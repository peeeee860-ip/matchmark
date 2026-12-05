export const TAGS = [
  {id: 'goal', name: 'Goal', label: 'ゴール', color: '#ff782d', rgb: [65535, 30840, 11565], note: false},
  {id: 'conceded', name: 'Conceded', label: '失点', color: '#4d9dff', rgb: [19789, 40349, 65535], note: false},
  {id: 'good', name: '良い', label: '良い', color: '#8bd8cc', rgb: [35723, 55512, 52428], note: true},
  {id: 'bad', name: '悪い', label: '悪い', color: '#bdc0f4', rgb: [48573, 49344, 62708], note: true},
  {id: 'other', name: 'その他', label: 'その他', color: '#dce2e6', rgb: [56540, 58082, 59110], note: true}
];
export const WINDOWS = [5, 10, 20, 30, 60].map(before => ({id: `${before}-5`, name: `${before === 60 ? '1分' : before + '秒'}前 〜 5秒後`, before, after: 5}));
const LEGACY_WINDOWS = [
  ...[10,20,30,60].map(after => ({id:`5-${after}`,before:5,after})),
  {id:'point', before:0, after:0}, {id:'10-5',before:10,after:5}, {id:'10-10',before:10,after:10},
  {id:'20-10',before:20,after:10}, {id:'30-10',before:30,after:10}, {id:'30-30',before:30,after:30}
];
const ALL_WINDOWS = [...WINDOWS, ...LEGACY_WINDOWS];
export function makeSession(name = '', now = Date.now()) {
  return {id: crypto.randomUUID(), name, createdAt: now, elapsed: 0, startedAt: null, window: '60-5', events: [], recordingMode: 'continuous', phase: 'ready', matchElapsed: 0, matchAnchor: null, periods: {first: {start:null,end:null}, second: {start:null,end:null}}, secondRecording: null};
}
export function migrateSession(session) {
  session.recordingMode ??= 'continuous';
  session.phase ??= 'ready';
  session.matchElapsed ??= 0;
  session.matchAnchor ??= null;
  if (!session.periods) {
    session.periods = {first:{start:null,end:null}, second:{start:null,end:null}};
    for (const period of ['first','second']) {
      const e = session.events.find(e => e.period === period && Number.isFinite(e.matchTime));
      if (e) session.periods[period].start = e.time - e.matchTime;
    }
    if (['first','second'].includes(session.phase) && session.matchAnchor != null) session.periods[session.phase].start = session.matchAnchor - session.matchElapsed;
    const ended = session.phase === 'halftime' ? 'first' : session.phase === 'finished' ? 'second' : null;
    if (ended && session.periods[ended].start != null) session.periods[ended].end = session.periods[ended].start + session.matchElapsed;
  }
  session.secondRecording ??= null;
  if (/^5-(10|20|30|60)$/.test(session.window)) session.window = `${session.window.split('-')[1]}-5`;
  if (!WINDOWS.some(w => w.id === session.window)) session.window = '60-5';
  return session;
}
export function matchSeconds(session, now = Date.now()) {
  return (session.matchElapsed ?? 0) + (session.matchAnchor == null ? 0 : Math.max(0, elapsedSeconds(session, now) - session.matchAnchor));
}
export function advancePhase(session, now = Date.now()) {
  migrateSession(session);
  if (session.phase === 'halftime' && session.recordingMode === 'split') {
    session.secondRecording = elapsedSeconds(session, now);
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
    session.periods[session.phase] = {start:session.matchAnchor,end:null};
    if (session.phase === 'first') {session.periods.second = {start:null,end:null}; session.secondRecording = null;}
  } else if (['first', 'second'].includes(session.phase)) {
    session.periods[session.phase].end = elapsedSeconds(session, now);
    session.matchElapsed = matchSeconds(session, now);
    session.matchAnchor = null;
    session.phase = session.phase === 'first' ? 'halftime' : 'finished';
    if (session.recordingMode === 'split' && session.phase === 'halftime') pauseTimer(session, now);
  } else return false;
  refreshEventTimes(session);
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
  const win = ALL_WINDOWS.find(w => w.id === session.window) ?? WINDOWS[0];
  const event = {id: crypto.randomUUID(), tag: tagId, time: elapsedSeconds(session, now), before: win.before, after: win.after, note: ''};
  if (['first', 'second'].includes(session.phase)) {
    event.period = session.phase;
    event.matchTime = matchSeconds(session, now);
  }
  session.events.push(event);
  return event;
}
export function formatPreciseTime(seconds) {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  return `${String(Math.floor(ms / 60000)).padStart(2,'0')}:${String(Math.floor(ms / 1000) % 60).padStart(2,'0')}.${String(ms % 1000).padStart(3,'0')}`;
}
export function parseTime(value) {
  const match = String(value).trim().match(/^(\d{1,5}):([0-5]\d)(?:\.(\d{1,3}))?$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) + Number('0.' + (match[3] || '0')) : null;
}
export function refreshEventTimes(session) {
  for (const event of session.events) {
    let period = null;
    const preferred = session.periods?.[event.period];
    if (preferred?.start != null && event.time >= preferred.start && (preferred.end == null || event.time <= preferred.end)) period = event.period;
    for (const p of ['first','second']) {
      const range = session.periods?.[p];
      if (!period && range?.start != null && event.time >= range.start && (range.end == null || event.time <= range.end)) period = p;
    }
    if (period) {event.period = period; event.matchTime = event.time - session.periods[period].start;}
    else {delete event.period; delete event.matchTime;}
  }
}
export function correctCameraTime(session, delta, scope = 'all', now = Date.now()) {
  if (!Number.isFinite(delta) || !['all','second'].includes(scope)) throw new Error('カメラ時間を確認してください');
  const next = structuredClone(session); migrateSession(next);
  const boundary = scope === 'second' ? (next.secondRecording ?? next.periods.second.start) : 0;
  if (boundary == null) throw new Error('後半の録画開始がまだ記録されていません');
  if (scope === 'second' && !['secondReady','second','finished'].includes(next.phase)) throw new Error('後半の録画開始後に修正してください');
  const current = elapsedSeconds(next,now) + delta;
  if (current < 0 || next.events.some(e => e.time >= boundary && e.time + delta < 0)) throw new Error('カメラ時間が0秒より前になります');
  for (const event of next.events) if (scope === 'all' || (event.time >= boundary && event.period !== 'first')) event.time += delta;
  for (const period of ['first','second']) if (scope === 'all' || period === 'second') {
    for (const key of ['start','end']) if (next.periods[period][key] != null) next.periods[period][key] += delta;
  }
  if (scope === 'all' && next.secondRecording != null) next.secondRecording += delta;
  for (const range of Object.values(next.periods)) if (Object.values(range).some(v => v != null && v < 0)) throw new Error('開始位置が0秒より前になります');
  if (scope === 'second' && ((next.periods.second.start != null && next.periods.second.start < boundary) || next.events.some(e => e.period === 'second' && e.time < boundary))) throw new Error('後半の録画開始が前半終了より前になります');
  if (next.matchAnchor != null) next.matchAnchor += delta;
  next.elapsed = current; next.startedAt = session.startedAt == null ? null : now;
  refreshEventTimes(next); Object.assign(session,next);
}
export function correctMatchTiming(session, periods, phase, now = Date.now()) {
  const next = structuredClone(session); migrateSession(next);
  const phases = ['ready','first','halftime','secondReady','second','finished'];
  if (!phases.includes(phase)) throw new Error('試合の状態を選んでください');
  next.periods = structuredClone(periods);
  for (const period of ['first','second']) {
    const range = next.periods[period];
    if (!range || ['start','end'].some(k => range[k] !== null && (!Number.isFinite(range[k]) || range[k] < 0))) throw new Error('開始・終了位置を 分:秒 で入力してください');
  }
  if (phase === 'ready') {next.periods = {first:{start:null,end:null},second:{start:null,end:null}};next.secondRecording=null;}
  if (phase === 'first') {next.periods.first.end=null;next.periods.second={start:null,end:null};next.secondRecording=null;}
  if (['halftime','secondReady'].includes(phase)) next.periods.second = {start:null,end:null};
  if (phase === 'second') next.periods.second.end = null;
  if (phase !== 'ready' && next.periods.first.start == null) throw new Error('前半の開始位置を入力してください');
  if (['halftime','secondReady','second','finished'].includes(phase) && next.periods.first.end == null) throw new Error('前半の終了位置を入力してください');
  if (['second','finished'].includes(phase) && next.periods.second.start == null) throw new Error('後半の開始位置を入力してください');
  if (phase === 'finished' && next.periods.second.end == null) throw new Error('後半の終了位置を入力してください');
  const first = next.periods.first, second = next.periods.second;
  if ((first.end != null && first.end < first.start) || (second.end != null && second.end < second.start) || (first.end != null && second.start != null && second.start < first.end)) throw new Error('前後半の開始・終了の順序を確認してください');
  const current = elapsedSeconds(next,now);
  if ([first.start,first.end,second.start,second.end].some(t => t != null && t > current + 0.001)) throw new Error('現在のカメラ時間より後の位置は指定できません');
  next.phase = phase;
  if (phase === 'halftime' && next.recordingMode === 'split') pauseTimer(next,now);
  const active = phase === 'first' ? first : phase === 'second' ? second : null;
  next.matchAnchor = active ? active.start : null;
  next.matchElapsed = active || phase === 'ready' || phase === 'secondReady' ? 0 : phase === 'halftime' ? first.end-first.start : second.end-second.start;
  if (phase === 'secondReady' && next.secondRecording == null) next.secondRecording = current;
  refreshEventTimes(next); Object.assign(session,next);
}
export function cancelPeriodStart(session, period) {
  const next = structuredClone(session); migrateSession(next);
  if (!['first','second'].includes(period) || next.periods[period].start == null) throw new Error('取り消せる開始がありません');
  if (period === 'first' && next.periods.second.start != null) throw new Error('後半開始後は前半開始を取り消せません');
  next.periods[period] = {start:null,end:null};
  if (period === 'first') {next.periods.second={start:null,end:null}; next.secondRecording=null;}
  next.phase = period === 'first' ? 'ready' : 'secondReady';
  next.matchAnchor=null; next.matchElapsed=0;
  refreshEventTimes(next); Object.assign(session,next);
}
export function nudgeMatchTime(session, delta, now = Date.now()) {
  if (!Number.isFinite(delta)) throw new Error('調整する秒数を確認してください');
  const next=structuredClone(session);migrateSession(next);
  const period = ['first','halftime'].includes(next.phase) ? 'first' : ['second','finished'].includes(next.phase) ? 'second' : null;
  if (!period || next.periods[period].start == null) throw new Error('先に前半開始・後半開始を押してください');
  const range=next.periods[period];const start=range.start-delta;
  if (start<0) throw new Error('試合時計を映像時計より先には進められません');
  if (start > (range.end ?? elapsedSeconds(next,now))) throw new Error('試合時計を0秒より前には戻せません');
  if (period==='second' && next.periods.first.end != null && start<next.periods.first.end) throw new Error('後半開始を前半終了より前には動かせません');
  range.start=start;
  if (['first','second'].includes(next.phase)) {next.matchAnchor=start;next.matchElapsed=0;}
  else {next.matchAnchor=null;next.matchElapsed=range.end-start;}
  refreshEventTimes(next);Object.assign(session,next);
}
export function restartRecording(session, now = Date.now()) {
  const backup=structuredClone(session);delete backup.restartBackup;
  const fresh=makeSession(session.name,session.createdAt);
  fresh.id=session.id;fresh.window=session.window;fresh.recordingMode=session.recordingMode;
  fresh.restartBackup=backup;startTimer(fresh,now);
  for (const key of Object.keys(session)) delete session[key];
  Object.assign(session,fresh);
}
export function restoreRecording(session) {
  if (!validSession(session.restartBackup)) throw new Error('戻せる記録がありません');
  const restored=structuredClone(session.restartBackup);migrateSession(restored);
  for (const key of Object.keys(session)) delete session[key];
  Object.assign(session,restored);
}
export function addPastEvent(session, {tag, period, matchTime, before, after, note = ''}, now = Date.now()) {
  migrateSession(session);
  const range = session.periods[period];
  if (!TAGS.some(t => t.id === tag) || !range || range.start == null) throw new Error('先に「前半開始」「後半開始」を押してください');
  if (!Number.isFinite(matchTime) || matchTime < 0 || !Number.isFinite(before) || before < 0 || !Number.isFinite(after) || after < 0) throw new Error('試合時間とシーケンス幅を確認してください');
  const time = range.start + matchTime;
  if (time > elapsedSeconds(session,now) + 0.001 || (range.end != null && time > range.end) || (period === 'first' && session.periods.second.start != null && time >= session.periods.second.start)) throw new Error('その時間はまだ記録されていないか、そのハーフの終了後です');
  const event = {id:crypto.randomUUID(),tag,time,period,matchTime,before,after,note:TAGS.find(t=>t.id===tag).note ? String(note) : ''};
  session.events.push(event); return event;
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
  if (s?.periods && ['first','second'].some(p => !s.periods[p] || ['start','end'].some(k => s.periods[p][k] !== null && (!Number.isFinite(s.periods[p][k]) || s.periods[p][k] < 0)))) return false;
  if (s?.secondRecording != null && (!Number.isFinite(s.secondRecording) || s.secondRecording < 0)) return false;
  if (s && ((s.recordingMode !== undefined && !['continuous', 'split'].includes(s.recordingMode)) || (s.phase !== undefined && !['ready', 'first', 'halftime', 'secondReady', 'second', 'finished'].includes(s.phase)) || (s.matchElapsed !== undefined && (!Number.isFinite(s.matchElapsed) || s.matchElapsed < 0)) || (s.matchAnchor != null && (!Number.isFinite(s.matchAnchor) || s.matchAnchor < 0)))) return false;
  return s && typeof s.id === 'string' && typeof s.name === 'string' && Number.isFinite(s.createdAt) && Number.isFinite(s.elapsed) && s.elapsed >= 0 && (s.startedAt === null || Number.isFinite(s.startedAt)) && ALL_WINDOWS.some(w => w.id === s.window) && Array.isArray(s.events) && s.events.every(e => typeof e.id === 'string' && TAGS.some(t => t.id === e.tag) && Number.isFinite(e.time) && e.time >= 0 && Number.isFinite(e.before) && e.before >= 0 && Number.isFinite(e.after) && e.after >= 0 && typeof e.note === 'string');
}
