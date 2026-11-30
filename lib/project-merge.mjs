import {isDeepStrictEqual} from 'node:util';

const bases=new WeakMap();
export const projectBase=project=>bases.get(project);
export function rememberProject(project,snapshot=project){
 bases.set(project,structuredClone(snapshot));
 return project;
}

const plain=value=>value!=null&&Object.getPrototypeOf(value)===Object.prototype;
const idArray=value=>Array.isArray(value)&&value.every(item=>plain(item)&&typeof item.id==='string');
const counter=keys=>keys.length===1&&['revision','materialRevision'].includes(keys[0])||
 keys.length===3&&keys[0]==='sessions'&&keys[2]==='revision';

function mergeItems(base,mine,latest,keys){
 const previous=new Map(base.map(item=>[item.id,item]));
 const changed=new Map(mine.map(item=>[item.id,item]));
 const current=new Set(latest.map(item=>item.id));
 const result=[];
 for(const item of latest){
  if(changed.has(item.id))result.push(mergeValue(previous.get(item.id),changed.get(item.id),item,[...keys,item.id]));
  else if(!previous.has(item.id))result.push(structuredClone(item));
 }
 for(const item of mine)if(!previous.has(item.id)&&!current.has(item.id))result.push(structuredClone(item));
 return result;
}

function mergeObject(base,mine,latest,keys,replaceChat){
 const entries=[];
 for(const key of new Set([...Object.keys(latest),...Object.keys(mine)])){
  const source=keys.length===0&&key==='chat'?(replaceChat?mine:latest):null;
  if(source){
   if(Object.hasOwn(source,key))entries.push([key,structuredClone(source[key])]);
  }else if(Object.hasOwn(mine,key)){
   const had=Object.hasOwn(base,key),has=Object.hasOwn(latest,key);
   if(had&&!has&&isDeepStrictEqual(base[key],mine[key]))continue;
   entries.push([key,mergeValue(had?base[key]:undefined,mine[key],has?latest[key]:undefined,[...keys,key])]);
  }else if(!Object.hasOwn(base,key))entries.push([key,structuredClone(latest[key])]);
 }
 return Object.fromEntries(entries);
}

function mergeValue(base,mine,latest,keys){
 if(isDeepStrictEqual(base,mine))return structuredClone(latest);
 if(counter(keys)&&Number.isFinite(mine)&&Number.isFinite(latest)&&(base===undefined||Number.isFinite(base))){
  return latest+(mine-(base??0));
 }
 if(idArray(mine)&&(base===undefined||idArray(base))&&(latest===undefined||idArray(latest))){
  return mergeItems(base??[],mine,latest??[],keys);
 }
 if(plain(mine)&&(base===undefined||plain(base))&&plain(latest)){
  return mergeObject(base??{},mine,latest,keys);
 }
 return structuredClone(mine);
}

export function mergeProject(base,mine,latest,{replaceChat=false}={}){
 if(latest==null)return structuredClone(mine);
 return mergeObject(base??{},mine,latest,[],replaceChat);
}
