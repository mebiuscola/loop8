// The reader's underlines use the same matching rules as the server (docs/tasks/016-concept-index-ui.md). Fixed acceptance test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as server from '../lib/concepts.mjs';
import {termRanges} from '../web/src/lib/concepts.ts';

const cases=[
 ['The Uncanny, uncanny; uncannyness',{type:'concept',name:'the uncanny'}],
 ['uncanny and Uncanny',{type:'concept',name:'uncanny'}],
 ['Said said that Said’s book',{type:'person',name:'Said'}],
 ['said and SAID',{type:'person',name:'said'}],
 ['儒家讲仁，仁者爱人',{type:'concept',name:'仁'}],
 ['Jacques Lacan met Lacan',{type:'person',name:'Lacan',aliases:['Jacques Lacan']}],
 ['Haunted homes everywhere',{type:'theme',name:'Haunted homes'}],
 ['das Unheimliche, the uncanny',{type:'concept',name:'the uncanny',aliases:['das Unheimliche']}],
];

/** Server rule: every match of every needle, overlapping matches merged with the longest first. */
function serverRanges(text,entry){
 const lower=text.toLowerCase(),list=[];
 for(const n of server.entryNeedles(entry))for(const at of server.findAll(text,lower,n))list.push({start:at,end:at+n.key.length});
 list.sort((a,b)=>a.start-b.start||b.end-a.end);
 const kept=[];for(const r of list)if(!kept.length||r.start>=kept.at(-1).end)kept.push(r);
 return kept;
}

test('the reader finds entries where the server does',()=>{
 for(const [text,e] of cases){
  const entry={id:'k1',aliases:[],...e};
  assert.deepEqual(termRanges(text,[entry]).map(r=>({start:r.start,end:r.end})),serverRanges(text,entry),text);
 }
});

test('overlapping entries: the longer name wins, no range is split',()=>{
 const entries=[{id:'a',type:'concept',name:'reading',aliases:[]},{id:'b',type:'concept',name:'distant reading',aliases:[]}];
 const ranges=termRanges('Distant reading and close reading',entries);
 assert.deepEqual(ranges.map(r=>[r.start,r.end,r.entry.id]),[[0,15,'b'],[26,33,'a']]);
 assert.deepEqual(termRanges('nothing here',entries),[]);
});
