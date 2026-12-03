import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSession, elapsedSeconds, startTimer, pauseTimer, addEvent, toSportscodeXML, formatTime, exportFilename, validSession} from '../core.js';

test('24分のGoalはタップ時点を記録し、後のメモ操作に影響されない', () => {
 const s=makeSession('試合',1000); startTimer(s,1000);
 const e=addEvent(s,'goal',1441000); assert.equal(e.time,1440);
 assert.match(toSportscodeXML(s),/<start>1440.000<\/start>\n<end>1441.000<\/end>/);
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
 const s=makeSession('',0);startTimer(s,0);const event=addEvent(s,'other',64561);event.note='切り替え';
 const before=JSON.stringify(s);const xml=toSportscodeXML(s);
 assert.match(xml,/<start>64.561<\/start>\n<end>65.561<\/end>/);
 assert.equal(JSON.stringify(s),before);
});
