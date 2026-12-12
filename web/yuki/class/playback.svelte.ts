import {courseHref, router} from '../../src/lib/router.svelte';

export type Track = {
 projectId:string; sessionId:string; fileId:string; title:string; url:string;
 offsetMs:number; matched:boolean;
};

type Saved = {fileId?:string; time:number; rate:number; follow:boolean};
const positionKey='classroom.next.playback';
const key=(t:Track)=>t.projectId+'/'+t.sessionId;
const rates=[0.75,1,1.25,1.5,2];
function saved():Record<string,Saved>{
 try{
  const value=JSON.parse(localStorage.getItem(positionKey)||'{}');
  return value&&typeof value==='object'&&!Array.isArray(value)?value:{};
 }
 catch{return {};}
}

// The shell owns one audio element. Only a deliberate playback action can replace its source.
class Playback {
 element!:HTMLAudioElement;
 track=$state.raw<Track|null>(null);
 playing=$state(false);
 time=$state(0);
 duration=$state(0);
 follow=$state(true);
 rate=$state(1);
 volume=$state(1);
 error=$state('');
 rates=rates;
 private stopAt:number|null=null;
 private target:number|null=null;
 private attempts=0;
 private lastSave=0;

 owns(t:Track|null){
  return !!(t&&this.track&&key(this.track)===key(t)&&this.track.fileId===t.fileId);
 }
 save(){
  if(!this.track||this.target!==null||!this.element?.readyState)return;
  const all=saved();
  all[key(this.track)]={fileId:this.track.fileId,time:this.element.currentTime,rate:this.rate,follow:this.follow};
  try{localStorage.setItem(positionKey,JSON.stringify(all));}catch{/* private mode */}
 }
 close(){
  this.save();
  this.track=null;
  this.element?.pause();
  this.element?.removeAttribute('src');
  this.element?.load();
  this.playing=false;
  this.time=this.duration=0;
  this.target=this.stopAt=null;
  this.error='';
 }
 async play(t:Track,from?:number,until?:number){
  if(!this.owns(t)){
   if(this.track)this.close();
   const previous=saved()[key(t)];
   this.track=t;
   this.rate=previous&&rates.includes(previous.rate)?previous.rate:1;
   this.follow=previous?.follow??true;
   const resume=previous&&(!previous.fileId||previous.fileId===t.fileId)?previous.time:0;
   this.element.src=t.url;
   this.element.playbackRate=this.rate;
   this.seek(from??(Number.isFinite(resume)?resume:0));
  }else if(from!==undefined)this.seek(from);
  if(from!==undefined){
   this.follow=true;
   this.stopAt=until??null;
  }
  this.error='';
  try{await this.element.play();}
  catch(e){
   if(this.owns(t)&&!(e instanceof DOMException&&e.name==='AbortError')){
    this.error=this.element.error?'无法解码这份录音，请换用 MP3 或 WAV。':'无法开始播放，请再点一次播放。';
   }
  }
 }
 toggle(){
  if(!this.track)return;
  if(this.element.paused)this.play(this.track);
  else this.element.pause();
 }
 seek(seconds:number){
  this.stopAt=null;
  this.attempts=0;
  this.time=this.target=Math.max(0,Math.min(seconds,this.duration||Infinity));
  this.sync();
 }
 // Never write an initial zero over the remembered position while metadata or a seek is pending.
 sync(){
  const el=this.element;
  if(!this.track||!el.readyState)return;
  this.duration=Number.isFinite(el.duration)?el.duration:0;
  if(this.target!==null){
   const target=Math.min(this.target,this.duration||Infinity);
   if(Math.abs(el.currentTime-target)>.1&&this.attempts++<5){
    el.currentTime=target;
    return;
   }
   this.target=null;
  }
  this.time=el.currentTime;
  if(this.stopAt!==null&&this.time>=this.stopAt){
   this.stopAt=null;
   el.pause();
  }
  if(Date.now()-this.lastSave>5000){this.lastSave=Date.now();this.save();}
 }
 returnToClass(){
  if(!this.track)return;
  const t=this.track;
  const ms=Math.max(0,Math.round(this.time*1000)-t.offsetMs);
  router.go(courseHref(t.projectId,'class',encodeURIComponent(t.sessionId)+(t.matched?'/t/'+ms:'')));
 }
}

export const playback=new Playback();
