import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WINDOWS,makeSession,startTimer,pauseTimer,elapsedSeconds,matchSeconds,advancePhase,addEvent,addPastEvent,correctCameraTime,correctMatchTiming,chronologicalEvents,toSportscodeXML,recordRows,validSession,migrateSession,parseTime,formatPreciseTime} from '../core.js';
const periods = (start,end=null,second=null,finish=null) => ({first:{start,end},second:{start:second,end:finish}});
test('新しい幅は前5/10/20/30/60秒、後5秒固定だけで全てのXML区間が正しい', () => {
 assert.deepEqual(WINDOWS.map(w=>[w.before,w.after]),[[5,5],[10,5],[20,5],[30,5],[60,5]]);
 for (const w of WINDOWS) {const s=makeSession('',0);s.window=w.id;startTimer(s,0);addEvent(s,'goal',60000);assert.match(toSportscodeXML(s),new RegExp(`<start>${(60-w.before).toFixed(3)}</start>\\n<end>${(60+w.after).toFixed(3)}</end>`));}
});
test('録画開始の誤差を直すと既存タグ・時計・前後半の開始が同時に移動し、試合時間は保つ', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);const e=addEvent(s,'goal',65000);
 const id=e.id;correctCameraTime(s,10,'all',100000);
 assert.equal(s.id.length>0,true);assert.equal(s.events[0].id,id);assert.equal(s.events[0].time,75);assert.equal(s.events[0].matchTime,60);
 assert.equal(s.periods.first.start,15);assert.equal(elapsedSeconds(s,105000),115);assert.equal(matchSeconds(s,105000),100);
 assert.match(toSportscodeXML(s),/<start>15.000<\/start>\n<end>80.000<\/end>/);assert.ok(validSession(s));
});
test('試合開始を修正しても映像時間とXMLは動かさず、試合時間だけ再計算する', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);addEvent(s,'good',65000);
 const xml=toSportscodeXML(s);correctMatchTiming(s,periods(10),'first',100000);
 assert.equal(s.events[0].matchTime,55);assert.equal(s.events[0].time,65);assert.equal(matchSeconds(s,110000),100);assert.equal(toSportscodeXML(s),xml);
});
test('過去の試合時間から追加したタグはカメラ開始差を加えてXML・記録用紙へ出し、間に並ぶ', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,15000);addEvent(s,'goal',75000);addEvent(s,'goal',135000);
 const e=addPastEvent(s,{tag:'other',period:'first',matchTime:90,before:5,after:60,note:'追加 <背後> & 右'},180000);
 assert.equal(e.time,105);assert.equal(e.matchTime,90);assert.deepEqual(chronologicalEvents(s.events).map(e=>e.time),[75,105,135]);
 assert.match(toSportscodeXML(s),/<start>100.000<\/start>\n<end>165.000<\/end>\n<code>その他<\/code>/);
 assert.match(toSportscodeXML(s),/追加 &lt;背後&gt; &amp; 右/);assert.equal(recordRows(s)[1].matchSeconds,'90.000');
});
test('タイプ2の後半だけ録画開始を補正しても前半のタグと結合位置は変わらない', () => {
 const s=makeSession('',0);s.recordingMode='split';startTimer(s,0);advancePhase(s,5000);addEvent(s,'goal',65000);advancePhase(s,2705000);advancePhase(s,3600000);advancePhase(s,3610000);addEvent(s,'conceded',3670000);
 correctCameraTime(s,-3,'second',3700000);
 assert.equal(s.events[0].time,65);assert.equal(s.events[0].matchTime,60);assert.equal(s.secondRecording,2705);
 assert.equal(s.periods.second.start,2712);assert.equal(s.events[1].time,2772);assert.equal(s.events[1].matchTime,60);
 const e=addPastEvent(s,{tag:'other',period:'second',matchTime:30,before:5,after:20},3700000);assert.equal(e.time,2742);
 assert.ok(validSession(JSON.parse(JSON.stringify(s))));
});
test('前半終了を誤って押しても前半中へ戻して同じ試合で続けられる', () => {
 const s=makeSession('',0);s.recordingMode='split';startTimer(s,0);advancePhase(s,5000);addEvent(s,'goal',10000);advancePhase(s,15000);
 correctMatchTiming(s,periods(5,15),'first',20000);assert.equal(s.phase,'first');assert.equal(s.periods.first.end,null);assert.equal(s.events.length,1);
 startTimer(s,20000);assert.equal(matchSeconds(s,25000),15);assert.ok(addEvent(s,'good',25000));
});
test('修正後の開始より前にあるタグは残し、試合時間を負数にしない', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);addEvent(s,'goal',10000);
 correctMatchTiming(s,periods(15),'first',30000);assert.equal(s.events.length,1);assert.equal(s.events[0].time,10);assert.equal(s.events[0].period,undefined);assert.equal(recordRows(s)[0].period,'未記録');
});
test('不正な順序・負の映像時間・未来や範囲外への追加は元データを一切変更せず拒否する', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);addEvent(s,'goal',65000);pauseTimer(s,100000);const before=JSON.stringify(s);
 assert.throws(()=>correctCameraTime(s,-110,'all',100000));assert.equal(JSON.stringify(s),before);
 assert.throws(()=>correctMatchTiming(s,periods(50,10),'halftime',100000));assert.equal(JSON.stringify(s),before);
 assert.throws(()=>addPastEvent(s,{tag:'goal',period:'first',matchTime:200,before:5,after:10},100000));assert.equal(JSON.stringify(s),before);
 assert.throws(()=>addPastEvent(s,{tag:'goal',period:'second',matchTime:1,before:5,after:10},100000));assert.equal(JSON.stringify(s),before);
});
test('旧記録の幅・映像時間を保存し、既知の試合時間から開始位置を復元する', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);addEvent(s,'other',65000);pauseTimer(s,100000);s.events[0].before=30;s.events[0].after=30;s.window='30-30';delete s.periods;delete s.secondRecording;
 const xml=toSportscodeXML(s);assert.ok(validSession(s));migrateSession(s);assert.equal(s.periods.first.start,5);assert.equal(s.window,'60-5');assert.equal(toSportscodeXML(s),xml);
});
test('ミリ秒を丸めた分秒の入力を正確に戻し、不正な秒数を受け付けない', () => {
 assert.equal(formatPreciseTime(59.9996),'01:00.000');assert.equal(parseTime('01:04.561'),64.561);assert.equal(parseTime('10:60'),null);assert.equal(parseTime('-1:00'),null);assert.equal(parseTime('abc'),null);
});

test('前半開始を取り消しても映像時計・タグ・XMLを変えず、開始を押し直せる', async () => {
 const {cancelPeriodStart}=await import('../core.js');
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,10000);addEvent(s,'goal',20000);
 const xml=toSportscodeXML(s);cancelPeriodStart(s,'first');
 assert.equal(s.phase,'ready');assert.equal(s.periods.first.start,null);assert.equal(elapsedSeconds(s,30000),30);assert.equal(s.events.length,1);assert.equal(toSportscodeXML(s),xml);
 advancePhase(s,30000);assert.equal(matchSeconds(s,35000),5);assert.equal(s.events[0].period,undefined);
});
test('後半開始だけを取り消すと前半の記録と結合後の映像位置を保持する', async () => {
 const {cancelPeriodStart}=await import('../core.js');
 const s=makeSession('',0);s.recordingMode='split';startTimer(s,0);advancePhase(s,5000);addEvent(s,'goal',65000);advancePhase(s,2705000);advancePhase(s,3600000);advancePhase(s,3610000);addEvent(s,'other',3670000);
 const first=structuredClone(s.periods.first);const xml=toSportscodeXML(s);cancelPeriodStart(s,'second');
 assert.equal(s.phase,'secondReady');assert.deepEqual(s.periods.first,first);assert.equal(s.secondRecording,2705);assert.equal(toSportscodeXML(s),xml);
 advancePhase(s,3700000);assert.equal(matchSeconds(s,3705000),5);
});
test('試合時計を5秒進める・戻す操作はタグの試合時間だけを変え、XMLを保持する', async () => {
 const {nudgeMatchTime}=await import('../core.js');
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,15000);addEvent(s,'good',75000);
 const xml=toSportscodeXML(s);nudgeMatchTime(s,5,100000);assert.equal(matchSeconds(s,100000),90);assert.equal(s.events[0].matchTime,65);assert.equal(toSportscodeXML(s),xml);
 nudgeMatchTime(s,-5,100000);assert.equal(matchSeconds(s,100000),85);assert.equal(s.events[0].matchTime,60);assert.equal(toSportscodeXML(s),xml);
});
test('録画からやり直しても試合名・撮影タイプ・IDを保持し、再読み込み後も直前の記録へ戻れる', async () => {
 const {restartRecording,restoreRecording}=await import('../core.js');
 let s=makeSession('vs筑波',0);s.recordingMode='split';s.window='60-5';startTimer(s,0);advancePhase(s,5000);addEvent(s,'other',65000).note='前の記録';pauseTimer(s,100000);
 const id=s.id;const xml=toSportscodeXML(s);restartRecording(s,200000);
 assert.equal(s.id,id);assert.equal(s.name,'vs筑波');assert.equal(s.recordingMode,'split');assert.equal(s.window,'60-5');assert.equal(s.phase,'ready');assert.equal(s.events.length,0);assert.equal(elapsedSeconds(s,205000),5);assert.equal(matchSeconds(s,205000),0);assert.ok(validSession(s));
 s=JSON.parse(JSON.stringify(s));restoreRecording(s);assert.equal(toSportscodeXML(s),xml);assert.equal(s.events[0].note,'前の記録');assert.equal(elapsedSeconds(s,300000),100);assert.equal(s.restartBackup,undefined);
});
test('やり直しの退避記録を何度も入れ子にせず、直前の1回分だけ保持する', async () => {
 const {restartRecording}=await import('../core.js');const s=makeSession('',0);startTimer(s,0);addEvent(s,'goal',10000);restartRecording(s,20000);addEvent(s,'other',30000);restartRecording(s,40000);
 assert.equal(s.restartBackup.events.length,1);assert.equal(s.restartBackup.events[0].tag,'other');assert.equal(s.restartBackup.restartBackup,undefined);
});
test('不正な5秒調整や存在しない開始の取り消しは記録を変更しない', async () => {
 const {nudgeMatchTime,cancelPeriodStart,restoreRecording}=await import('../core.js');
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,0);const original=JSON.stringify(s);
 assert.throws(()=>nudgeMatchTime(s,5,1000));assert.equal(JSON.stringify(s),original);assert.throws(()=>nudgeMatchTime(s,-5,1000));assert.equal(JSON.stringify(s),original);
 assert.throws(()=>cancelPeriodStart(s,'second'));assert.equal(JSON.stringify(s),original);assert.throws(()=>restoreRecording(s));assert.equal(JSON.stringify(s),original);
});

test('旧設定の前後を入れ替えても過去のタグとXMLを保持し、新規タグだけ新しい幅にする', () => {
 for (const after of [10,20,30,60]) {
  const s=makeSession('',0);s.window=`5-${after}`;startTimer(s,0);addEvent(s,'goal',120000);
  const xml=toSportscodeXML(s);assert.ok(validSession(s));migrateSession(s);
  assert.equal(s.window,`${after}-5`);assert.equal(toSportscodeXML(s),xml);
  const e=addEvent(s,'good',180000);assert.equal(e.before,after);assert.equal(e.after,5);
  migrateSession(s);assert.equal(s.window,`${after}-5`);assert.ok(validSession(s));
 }
});
