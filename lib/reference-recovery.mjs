// 不把正文挂到异常上。只允许同一进程内的调用方按异常对象取回一次。
const recovered=new WeakMap();
export const recoveredCount=error=>recovered.get(error)?.length;
export function takeRecovered(error){
 const rows=recovered.get(error);
 recovered.delete(error);
 return rows;
}

// 限定顶层 translations 数组，从开头连续读取扁平的 id/chinese 对。
// 遇到残缺对象停止，不能跳过任意坏数据去寻找后面的“合法”子串。
export function recoverReferenceRows(text,ids){
 const head=/^\s*\{\s*"translations"\s*:\s*\[\s*/.exec(text);
 if(!head||new Set(ids).size!==ids.length)return [];
 const expected=new Set(ids),rows=new Map();
 let pos=head[0].length;
 function space(){while(pos<text.length&&/\s/.test(text[pos]))pos++;}
 // 只允许在文末提前结束。其他语法错误可能掩盖后面的冲突 ID，整份放弃。
 const eof=Symbol(),invalid=Symbol();
 function requireChar(c){
  space();
  if(pos===text.length)throw eof;
  if(text[pos++]!==c)throw invalid;
 }
 function read(){
  space();
  const start=pos;
  requireChar('"');
  while(pos<text.length){
   const c=text[pos++];
   if(c==='"')return JSON.parse(text.slice(start,pos));
   if(c==='\\'){
    if(pos===text.length)throw eof;
    const escaped=text[pos++];
    if(escaped==='u'){
     for(let i=0;i<4;i++){
      if(pos===text.length)throw eof;
      if(!/[0-9a-f]/i.test(text[pos++]))throw invalid;
     }
    }else if(!'"\\/bfnrt'.includes(escaped))throw invalid;
   }else if(c<' ')throw invalid;
  }
  throw eof;
 }
 try{
  while(pos<text.length){
   requireChar('{');
   const row={};
   for(let field=0;field<2;field++){
    if(field)requireChar(',');
    const key=read();
    if((key!=='id'&&key!=='chinese')||Object.hasOwn(row,key))return [];
    requireChar(':');
    const value=read();
    row[key]=value;
    // 即使重复项的译文没有闭合，先前同一 ID 的结果也不再可信。
    if(key==='id'&&!expected.delete(value)){rows.delete(value);row.invalid=true;}
   }
   requireChar('}');
   if(!row.invalid&&row.chinese.trim())rows.set(row.id,row);
   space();
   if(text[pos]===']'){
    if(!/^\]\s*\}?\s*$/.test(text.slice(pos)))return [];
    break;
   }
   requireChar(',');
  }
 }catch(error){if(error!==eof)return [];}
 return [...rows.values()];
}

export function rememberReferenceCut(error,ids,streamed,output){
 if(!Array.isArray(ids)||ids.length<2)return;
 const parts=(Array.isArray(output)?output:[]).flatMap(item=>item?.type==='message'&&Array.isArray(item.content)?item.content:[]);
 if(parts.some(p=>p?.type==='refusal'))return;
 const texts=parts.filter(p=>p?.type==='output_text');
 if(texts.length>1)return;
 const final=texts[0]?.text;
 if(streamed&&final&&streamed!==final)return;
 const text=streamed||final;
 if(typeof text==='string'&&text.length<=2_000_000)recovered.set(error,recoverReferenceRows(text,ids));
}
