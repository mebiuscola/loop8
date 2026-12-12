// Card 026 review fixes: an author's name in the file name is not a title; boilerplate read aloud is not linked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readingProfile,findMentions} from '../lib/reading-mentions.mjs';

test('a file name that starts with the author\'s full name gives the author, not a title',()=>{
 const p=readingProfile({name:'Franco Moretti - Conjectures on World Literature.pdf',headings:[{text:'Conjectures on World Literature',pageIndex:0}],firstPages:['Conjectures on World Literature','Franco Moretti']});
 assert.deepEqual(p.titles,['Conjectures on World Literature']);
 assert.deepEqual(p.authors,[{first:'Franco',surname:'Moretti'}]);
 const found=findMentions([{id:'p',english:'Franco Moretti argues, and later Moretti returns.'}],[{projectId:'w',sourceId:'a',source:'a.pdf',here:true,profile:p,paragraphs:[]}]);
 assert.deepEqual(found.map(m=>m.kind),['author'],'the full name is one author link, once per paragraph');
});

test('a passage repeated many times in the readings (boilerplate) is not linked when read aloud',()=>{
 const line='Your use of the archive indicates your acceptance of the terms and conditions of use available online.';
 const paragraphs=Array.from({length:45},(_,i)=>({key:'k'+i,english:line,pageIndex:i}));
 const found=findMentions([{id:'p',english:'As it says: your use of the archive indicates your acceptance of the terms and conditions of use available online.'}],[{projectId:'w',sourceId:'a',source:'a.pdf',here:true,profile:{titles:[],authors:[]},paragraphs}]);
 assert.equal(found.length,0);
 const once=findMentions([{id:'p',english:'As it says: your use of the archive indicates your acceptance of the terms and conditions of use available online.'}],[{projectId:'w',sourceId:'a',source:'a.pdf',here:true,profile:{titles:[],authors:[]},paragraphs:paragraphs.slice(0,1)}]);
 assert.equal(once.length,1,'the same words in one place are linked');
});
