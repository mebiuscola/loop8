import path from 'node:path';

const processing=new Map();
const key=(dir,id)=>JSON.stringify([path.resolve(dir),id]);

export function assertMaterialAvailable(dir,id){
 const owner=processing.get(key(dir,id));
 if(owner)throw Object.assign(Error('这份材料正在由「'+owner+'」处理，请稍后重试。'),{code:'material_busy'});
}

export function claimMaterial(dir,id,label){
 assertMaterialAvailable(dir,id);
 const entry=key(dir,id);
 processing.set(entry,label);
 return ()=>processing.delete(entry);
}

export async function processMaterial(dir,id,label,work){
 const release=claimMaterial(dir,id,label);
 try{return await work();}finally{release();}
}
