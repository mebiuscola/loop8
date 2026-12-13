// 浏览器只保存排版选项，不保存搜索词或正文。沿用已有的字号键。
const prefix='loop8.yuki.reader.';
export const papers={白纸:'#ffffff',米纸:'#faf5e9',雾青:'#eff6f3'};
export const spacing={紧凑:1.62,标准:1.84,舒展:2.06};
export const faces={衬线:'var(--font-serif)',无衬线:'var(--font-ui)'};
export const layouts={上下:false,并排:true};
function get(key:string){
 try{return localStorage.getItem(prefix+key);}catch{return null;}
}
function option<T extends object>(key:string,values:T,fallback:keyof T):keyof T{
 const v=get(key);
 return v&&Object.hasOwn(values,v)?v as keyof T:fallback;
}
const defaults={size:18,paper:'白纸',leading:'标准',face:'衬线',layout:'上下'} as const;
export const reading=$state({
 size:Math.min(24,Math.max(15,Math.round(Number(get('size'))||18))),
 paper:option('paper',papers,defaults.paper),
 leading:option('leading',spacing,defaults.leading),
 face:option('face',faces,defaults.face),
 layout:option('layout',layouts,defaults.layout)
});
export function saveReading(){
 try{
  for(const [key,value] of Object.entries(reading))localStorage.setItem(prefix+key,String(value));
 }catch{/* 隐私模式下只在本次会话生效。 */}
}
export function resetReading(){Object.assign(reading,defaults);}
