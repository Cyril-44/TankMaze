import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {chatPreview} from '../../../apps/web/chat-preview.ts';

function setup(t:TestContext){
  let now=0,waiting=0;
  const shown:(number|null)[]=[];
  t.mock.timers.enable({apis:['setTimeout']});
  t.mock.method(performance,'now',()=>now);
  const queue=chatPreview<number>(line=>shown.push(line),value=>waiting=value);
  return {queue,shown,waiting:()=>waiting,tick(ms:number){now+=ms;t.mock.timers.tick(ms);}};
}
test('a quiet preview expires after five seconds and a new message starts immediately',t=>{
  const {queue,shown,waiting,tick}=setup(t);
  queue.push(1);tick(4999);assert.deepEqual(shown,[1]);assert.equal(waiting(),0);
  tick(1);assert.deepEqual(shown,[1,null]);
  queue.push(2);assert.equal(shown.at(-1),2);
});
test('bursts queue in arrival order for at least 500ms, count excludes the visible row',t=>{
  const {queue,shown,waiting,tick}=setup(t);
  for(let i=0;i<12;i++)queue.push(i);
  assert.equal(waiting(),11);
  tick(499);assert.deepEqual(shown,[0]);tick(1);assert.equal(shown.at(-1),1);
  for(let i=2;i<12;i++){
    tick(Math.ceil(Math.max(500,5000/(13-i))));
    assert.equal(shown.at(-1),i);assert.equal(waiting(),11-i);
  }
  assert.deepEqual(shown,Array.from({length:12},(_,i)=>i));
  tick(5000);assert.equal(shown.at(-1),null);
});
test('late arrivals shorten the current deadline, clearing cancels the old room timer',t=>{
  const {queue,shown,waiting,tick}=setup(t);
  queue.push(1);tick(2000);queue.push(2);tick(499);assert.equal(shown.at(-1),1);
  tick(1);assert.equal(shown.at(-1),2);
  tick(4000);queue.push(3);assert.equal(shown.at(-1),3);
  queue.push(4);queue.clear();assert.equal(waiting(),0);
  queue.push(5);tick(4000);assert.deepEqual(shown,[1,2,3,null,5]);
});
