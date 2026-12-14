// Card 037: sentence pairs between a reference paragraph and its translation, worked out locally.
import test from 'node:test';
import assert from 'node:assert/strict';
import {englishSentences,chineseSentences,alignSentences,counterpart} from '../web/src/lib/sentence-align.ts';
const words=(text,spans)=>spans.map(s=>text.slice(s.start,s.end));

test('English sentences split at end marks but not after initials, titles or common abbreviations',()=>{
 const text='As Dr. Adorno wrote to W. Benjamin, the aura withers (cf. p. 12). Does it? "Yes," he said! The end… Next one.';
 assert.deepEqual(words(text,englishSentences(text)),['As Dr. Adorno wrote to W. Benjamin, the aura withers (cf. p. 12).','Does it?','"Yes," he said!','The end…','Next one.']);
 assert.deepEqual(words('e.g. Kant and i.e. Hegel. Then more.',englishSentences('e.g. Kant and i.e. Hegel. Then more.')),['e.g. Kant and i.e. Hegel.','Then more.']);
 assert.deepEqual(englishSentences('   '),[]);
});

test('Chinese sentences split at 。！？ and ellipses, keeping closing quotes with the sentence',()=>{
 const text='他说：“灵晕消逝了。”真的吗？是的！还有……最后一句';
 assert.deepEqual(words(text,chineseSentences(text)),['他说：“灵晕消逝了。”','真的吗？','是的！','还有……','最后一句']);
});

test('sentences pair one to one, and a sentence translated as two is paired with both',()=>{
 const en='Benjamin wrote the essay in 1936. He argued that mechanical reproduction changes the aura of the work of art, for example a painting. The aura withers. As Adorno replied, this view was too optimistic; it ignored the culture industry and its power over the masses, which he described at length in a famous letter.';
 const zh='本雅明于1936年写下这篇文章。他认为机械复制改变了艺术作品的“灵晕”，例如一幅画。灵晕会消逝。正如阿多诺所回应的，这种观点过于乐观。它忽视了文化工业及其对大众的力量，他在一封著名的信中对此作了详细描述。';
 const pairs=alignSentences(en,zh);
 assert.deepEqual(pairs.groups,[{en:[0],zh:[0]},{en:[1],zh:[1]},{en:[2],zh:[2]},{en:[3],zh:[3,4]}]);
 // A click in the last Chinese sentence marks both Chinese halves and the one English sentence.
 const at=zh.indexOf('它忽视');
 assert.deepEqual(counterpart(pairs,'zh',at,at),{own:[3,4],other:[3]});
 // A selection over two English sentences marks both of their translations.
 assert.deepEqual(counterpart(pairs,'en',en.indexOf('essay'),en.indexOf('argued')),{own:[0,1],other:[0,1]});
 // A click on the space between sentences belongs to the one before.
 const gap=en.indexOf(' He argued');assert.deepEqual(counterpart(pairs,'en',gap+1,gap+1).other,[1]);
});

test('two sentences merged into one translation, and numbers and names steer the pairing',()=>{
 const en='Moretti proposed distant reading in 2000. It was controversial. Critics such as Trumpener objected that it ignored the texture of individual novels, and the debate continued for years.';
 const zh='莫雷蒂在2000年提出了远读，这一提法颇具争议。特朗佩纳（Trumpener）等批评者反对说，它忽视了单部小说的肌理，争论持续多年。';
 assert.deepEqual(alignSentences(en,zh).groups,[{en:[0,1],zh:[0]},{en:[2],zh:[1]}]);
});

test('a paragraph with one sentence on either side, or no translation, pairs everything or nothing',()=>{
 assert.deepEqual(alignSentences('One. Two. Three.','一二三。').groups,[{en:[0,1,2],zh:[0]}]);
 assert.deepEqual(alignSentences('One.','').groups,[]);
 assert.deepEqual(counterpart(alignSentences('One.',''),'en',0,1),{own:[0],other:[]});
});
