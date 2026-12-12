// Global search matching rules (card 026): folding keeps every character's place, so marks found
// in folded text highlight the right words in the original.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fold,queryTerms} from '../lib/search.mjs';

test('folding ignores case, accents and full-width forms without changing the length',()=>{
 for(const text of ['Écriture À LA Ｆａｃｅ','ﬁn de siècle İstanbul','中文\t和\n英文','emoji 📚 stays']){
  assert.equal(fold(text).length,text.length,text);
 }
 assert.equal(fold('Écriture'),'ecriture');
 assert.equal(fold('Ｆａｃｅ'),'face');
 assert.equal(fold('a\tb\nc'),'a b c');
 assert.equal(fold('ﬁn'),'ﬁn','a ligature that would become two letters is kept');
});

test('query terms: words split at spaces, quoted phrases kept, empty or long queries refused',()=>{
 assert.deepEqual(queryTerms('  Distant  READING '),['distant','reading']);
 assert.deepEqual(queryTerms('"is a  choice" scale scale'),['is a choice','scale']);
 assert.deepEqual(queryTerms('尺度 Écriture'),['尺度','ecriture']);
 assert.throws(()=>queryTerms('   '),/搜索/);
 assert.throws(()=>queryTerms('x'.repeat(201)),/200/);
});
