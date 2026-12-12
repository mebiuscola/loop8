import test from 'node:test';
import assert from 'node:assert/strict';
import {citedParagraph} from '../lib/reading-locate.mjs';

test('a citation finds the reading-page paragraph made from its unit, also when units were joined or a paragraph was divided',()=>{
 const units=[{unitKey:'s:0:0'},{unitKey:'s:1:0+s:2:0',parts:['s:1:0','s:2:0']},{unitKey:'s:3:0#1',parts:['s:3:0']},{unitKey:'s:3:0#2',parts:['s:3:0']}];
 const paragraphs=[{english:'Opening.'},{english:'Joined across the page.'},{english:'First half of a long   paragraph.'},{english:'Second half where the quoted words are.'}];
 assert.equal(citedParagraph(units,paragraphs,'s:0:0','Opening.'),0);
 assert.equal(citedParagraph(units,paragraphs,'s:2:0','across the page'),1,'a part of a joined paragraph');
 assert.equal(citedParagraph(units,paragraphs,'s:3:0','where the quoted\nwords are'),3,'the divided piece holding the words');
 assert.equal(citedParagraph(units,paragraphs,'s:3:0','First half of a long paragraph.'),2,'spaces are folded');
 assert.equal(citedParagraph(units,paragraphs,'s:3:0','words the parse lost'),2,'falls back to the first piece');
 assert.equal(citedParagraph(units,paragraphs,'s:9:0','x'),-1,'not in the reading page');
 assert.equal(citedParagraph(units,paragraphs,'s:3:40','x'),-1,'another span of the block is another unit');
});
