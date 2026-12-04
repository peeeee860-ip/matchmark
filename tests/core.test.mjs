import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSession, migrateSession, matchSeconds, advancePhase, elapsedSeconds, startTimer, pauseTimer, addEvent, toSportscodeXML, formatTime, chronologicalEvents, recordRows, exportFilename, validSession} from '../core.js';

test('24分のGoalはタップ時点を記録し、後のメモ操作に影響されない', () => {
 const s=makeSession('試合',1000); startTimer(s,1000);
 const e=addEvent(s,'goal',1441000); assert.equal(e.time,1440);
 assert.match(toSportscodeXML(s),/<start>1435.000<\/start>\n<end>1450.000<\/end>/);
 assert.equal(formatTime(e.time),'24:00');
});
test('バックグラウンドと再読み込みを挟んでも実時間で進み、一時停止中は止まる', () => {
 let s=makeSession('',0); startTimer(s,1000);
 s=JSON.parse(JSON.stringify(s)); assert.equal(elapsedSeconds(s,61000),60);
 pauseTimer(s,61000); assert.equal(elapsedSeconds(s,300000),60);
 assert.equal(addEvent(s,'good',300000),null);
 startTimer(s,400000); startTimer(s,405000); assert.equal(elapsedSeconds(s,410000),70);
});
test('シーケンスを選択しても元のタップ時刻を保持し、負の開始時刻を出さない', () => {
 const s=makeSession('',0);s.window='10-5';startTimer(s,1000);
 const e=addEvent(s,'good',4000); assert.equal(e.time,3);assert.equal(e.before,10);assert.equal(e.after,5);
 s.window='point';assert.equal(e.before,10);
 assert.match(toSportscodeXML(s),/<start>0.000<\/start>\n<end>8.000<\/end>/);
});
test('日本語とXML予約文字を保持し、GoalとConcededにはメモを出さない', () => {
 const s=makeSession('',0);startTimer(s,0);
 addEvent(s,'good',1000).note='背後 & <突破> "右" 🟠';
 addEvent(s,'goal',2000).note='出さない';addEvent(s,'conceded',3000).note='出さない';
 const xml=toSportscodeXML(s);
 assert.match(xml,/背後 &amp; &lt;突破&gt; &quot;右&quot; 🟠/);assert.ok(!xml.includes('出さない'));
 const bytes=new TextEncoder().encode(xml);
 assert.equal(new TextDecoder('utf-8').decode(bytes),xml);
 assert.ok(xml.startsWith('<file>'));assert.ok(!xml.includes('UTF-16'));
 assert.equal(bytes[0],60);
});
test('取り消した場面は出力せず、IDは連番で行と色を出力する', () => {
 const s=makeSession('',0);startTimer(s,0);
 addEvent(s,'good',1000);addEvent(s,'bad',2000);s.events.pop();addEvent(s,'other',3000);
 const xml=toSportscodeXML(s);assert.equal((xml.match(/<instance>/g)||[]).length,2);
 assert.match(xml,/<ID>2<\/ID>/);assert.ok(!xml.includes('<code>悪い</code>'));
 assert.equal((xml.match(/<row>/g)||[]).length,2);
});
test('保存データの検証と書き出しファイル名', () => {
 const s=makeSession('vs / A',new Date(2026,11,3).getTime());assert.ok(validSession(s));
 assert.equal(exportFilename(s),'vs _ A_2026-12-03.xml');
 assert.ok(!validSession({...s,elapsed:NaN}));assert.ok(!validSession({...s,events:[{}]}));
});

test('既存のゼロ秒ポイントも書き出し時だけ1秒にし、タップ時刻と記録内容は変更しない', () => {
 const s=makeSession('',0);s.window='point';startTimer(s,0);const event=addEvent(s,'other',64561);event.note='切り替え';
 const before=JSON.stringify(s);const xml=toSportscodeXML(s);
 assert.match(xml,/<start>64.561<\/start>\n<end>65.561<\/end>/);
 assert.equal(JSON.stringify(s),before);
});

test('Goalも前後30秒を選べて、タップ時刻を中心に正しく書き出す', () => {
 const s=makeSession('',0);s.window='30-30';startTimer(s,0);
 const e=addEvent(s,'goal',47125);assert.equal(e.time,47.125);assert.equal(e.before,30);assert.equal(e.after,30);
 assert.match(toSportscodeXML(s),/<start>17.125<\/start>\n<end>77.125<\/end>/);
 assert.ok(validSession(s));
});
test('前後30秒の開始が映像の先頭より前なら0秒に切り詰める', () => {
 const s=makeSession('',0);s.window='30-30';startTimer(s,0);addEvent(s,'conceded',6000);
 assert.match(toSportscodeXML(s),/<start>0.000<\/start>\n<end>36.000<\/end>/);
});
test('記録は4、6、9、18秒の順に表示・出力し、元の配列は変更しない', () => {
 const s=makeSession('',0);s.window='point';startTimer(s,0);
 for(const t of [18,4,9,6])addEvent(s,'other',t*1000);
 assert.deepEqual(chronologicalEvents(s.events).map(e=>e.time),[4,6,9,18]);
 assert.deepEqual(s.events.map(e=>e.time),[18,4,9,6]);
 assert.deepEqual([...toSportscodeXML(s).matchAll(/<start>([^<]+)<\/start>/g)].map(m=>Number(m[1])),[4,6,9,18]);
});

test('タイプ1はハーフタイムを含む映像時間でXMLを出力し、後半時計だけ0に戻す', () => {
 const s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);
 assert.equal(matchSeconds(s,65000),60);
 advancePhase(s,2705000);assert.equal(s.phase,'halftime');
 assert.equal(matchSeconds(s,3005000),2700);
 advancePhase(s,3605000);assert.equal(s.phase,'second');
 const e=addEvent(s,'goal',3665000);
 assert.equal(e.matchTime,60);assert.equal(e.time,3665);assert.equal(e.period,'second');
 assert.match(toSportscodeXML(s),/<start>3660.000<\/start>/);
 assert.ok(validSession(s));
});
test('タイプ2は録画停止中の時間を除き、後半録画開始からキックオフまでを残す', () => {
 const s=makeSession('',0);s.recordingMode='split';startTimer(s,0);advancePhase(s,5000);
 advancePhase(s,2705000);assert.equal(s.startedAt,null);assert.equal(s.phase,'halftime');
 assert.equal(elapsedSeconds(s,3600000),2705);
 assert.equal(addEvent(s,'goal',3600000),null);
 advancePhase(s,3600000);assert.equal(s.phase,'secondReady');
 assert.equal(matchSeconds(s,3610000),0);
 advancePhase(s,3610000);
 const e=addEvent(s,'conceded',3670000);
 assert.equal(e.matchTime,60);assert.equal(e.time,2775);
 assert.match(toSportscodeXML(s),/<start>2770.000<\/start>/);
 advancePhase(s,6300000);assert.equal(s.phase,'finished');
 const stopped=matchSeconds(s,6300000);assert.equal(matchSeconds(s,6400000),stopped);
 assert.equal(advancePhase(s,6400000),false);
});
test('再読込と映像時計の停止・再開でも試合時計の差を保持する', () => {
 let s=makeSession('',0);startTimer(s,0);advancePhase(s,5000);
 pauseTimer(s,65000);assert.equal(matchSeconds(s,100000),60);
 s=JSON.parse(JSON.stringify(s));startTimer(s,200000);
 assert.equal(matchSeconds(s,210000),70);
});
test('旧データを移行してもタグ・映像時間を変更せず、不正な新しい時計は拒否する', () => {
 const s=makeSession('',0);delete s.recordingMode;delete s.phase;delete s.matchElapsed;delete s.matchAnchor;
 startTimer(s,0);addEvent(s,'goal',5000);pauseTimer(s,10000);
 const xml=toSportscodeXML(s);assert.ok(validSession(s));migrateSession(s);
 assert.equal(toSportscodeXML(s),xml);assert.equal(elapsedSeconds(s),10);assert.equal(s.phase,'ready');
 assert.ok(!validSession({...s,matchAnchor:-1}));assert.ok(!validSession({...s,phase:'unknown'}));
});

test('記録用紙は映像秒数と前後半ごとの試合秒数を分け、メモと幅を保持する', () => {
 const s=makeSession('確認',0);startTimer(s,0);advancePhase(s,5000);s.window='30-30';
 addEvent(s,'good',65000).note='背後 <突破> & 右';advancePhase(s,2705000);advancePhase(s,3605000);addEvent(s,'conceded',3665000);
 const original=JSON.stringify(s);const xml=toSportscodeXML(s);const rows=recordRows(s);
 assert.equal(rows[0].cameraSeconds,'65.000');assert.equal(rows[0].matchSeconds,'60.000');
 assert.equal(rows[0].period,'前半');assert.equal(rows[0].note,'背後 <突破> & 右');assert.equal(rows[0].window,'前30秒 / 後30秒');
 assert.equal(rows[1].period,'後半');assert.equal(rows[1].cameraSeconds,'3665.000');assert.equal(rows[1].matchSeconds,'60.000');
 assert.equal(rows[1].tag,'Conceded');assert.equal(rows[1].label,'失点');
 assert.equal(JSON.stringify(s),original);assert.equal(toSportscodeXML(s),xml);assert.ok(!xml.includes('<period>'));assert.ok(!xml.includes('<matchTime>'));
});
test('試合時間のない過去の記録を推測せず未記録とし、カメラ時間順に用紙へ並べる', () => {
 const s=makeSession('',0);startTimer(s,0);addEvent(s,'goal',9000);addEvent(s,'other',4000);
 const rows=recordRows(s);assert.deepEqual(rows.map(r=>r.cameraSeconds),['4.000','9.000']);
 assert.equal(rows[0].period,'未記録');assert.equal(rows[0].matchTime,'—');assert.equal(rows[0].matchSeconds,'—');
});
