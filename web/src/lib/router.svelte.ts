// Hash routes: #/ (home), #/c/<courseId> (a course page; card 029), #/w/<weekId>/<workspace>[/<rest>]
// (a week: historically named `courseId` in the code), #/settings and #/concepts[/<entryId>] (概念索引).
// Each course remembers the last place it was viewed (IA decision Q3).

export type Workspace='overview'|'prep'|'read'|'class'|'deepdive';
export const workspaces:{id:Workspace;label:string}[]=[
 {id:'overview',label:'本周'},{id:'prep',label:'课前问题'},{id:'read',label:'阅读'},{id:'class',label:'课堂'},{id:'deepdive',label:'Deep Dive'},
];

export type Route={page:'home'}|{page:'courseIndex';courseId:string}|{page:'settings'}|{page:'concepts';entryId:string|null}|{page:'course';courseId:string;workspace:Workspace;rest:string};

const LAST_KEY='classroom.next.lastPlace';
const COURSE_KEY='classroom.next.lastCourse';
const PLACE_KEY='classroom.next.lastWorkspacePlace';   // per course, the last place in each workspace
const RECENT_KEY='classroom.next.recentReading';        // newest first: where reading and class review left off

/** A place in a week's reading or class workspace, for "接着上次读的地方" on the home page. */
export interface RecentPlace{weekId:string;workspace:'read'|'class';hash:string;at:number;}
function rememberRecent(route:Route,hash:string){
 if(route.page!=='course'||(route.workspace!=='read'&&route.workspace!=='class'))return;
 const list=storage<RecentPlace[]>(RECENT_KEY,[]).filter(r=>!(r.weekId===route.courseId&&r.workspace===route.workspace));
 list.unshift({weekId:route.courseId,workspace:route.workspace,hash,at:Date.now()});
 store(RECENT_KEY,list.slice(0,12));
}

function storage<T>(key:string,fallback:T):T{try{const v=localStorage.getItem(key);return v?JSON.parse(v):fallback;}catch{return fallback;}}
function store(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));}catch{/* private mode */}}
function rememberPlace(route:Route,hash:string){
 if(route.page!=='course')return;
 const home=courseHref(route.courseId,route.workspace);
 if(hash!==home&&!hash.startsWith(home+'/'))return;   // e.g. an unknown workspace name shown as the overview
 const all=storage<Record<string,Record<string,string>>>(PLACE_KEY,{});
 (all[route.courseId]??={})[route.workspace]=hash;store(PLACE_KEY,all);
}

function parse(hash:string):Route{
 const parts=hash.replace(/^#\/?/,'').split('/').map(decodeURIComponent);
 if(parts[0]==='settings')return {page:'settings'};
 if(parts[0]==='concepts')return {page:'concepts',entryId:parts[1]||null};
 if(parts[0]==='c'&&parts[1])return {page:'courseIndex',courseId:parts[1]};
 if(parts[0]==='w'&&parts[1]){
  const workspace=(workspaces.some(w=>w.id===parts[2])?parts[2]:'overview') as Workspace;
  return {page:'course',courseId:parts[1],workspace,rest:parts.slice(3).join('/')};
 }
 return {page:'home'};
}

export function coursePageHref(courseId:string){return '#/c/'+encodeURIComponent(courseId);}

export function courseHref(courseId:string,workspace?:Workspace,rest=''){
 return '#/w/'+encodeURIComponent(courseId)+(workspace?'/'+workspace+(rest?'/'+rest:''):'');
}

class Router{
 route=$state<Route>(parse(location.hash));
 constructor(){
  addEventListener('hashchange',()=>this.sync());
  this.sync();
 }
 private sync(){
  let route=parse(location.hash);
  // A bare course link reopens the last place in that course; first visit goes to the overview.
  if(route.page==='course'&&!/^#\/w\/[^/]+\/[a-z]+/.test(location.hash)){
   const last=storage<Record<string,string>>(LAST_KEY,{})[route.courseId];
   const target=last||courseHref(route.courseId,'overview');
   history.replaceState(null,'',target);route=parse(target);
  }
  // A citation address (read/cite/<ref>) is replaced by the page it names at once; it is never a place to return to.
  if(route.page==='course'&&!(route.workspace==='read'&&route.rest.startsWith('cite/'))){
   const all=storage<Record<string,string>>(LAST_KEY,{});all[route.courseId]=location.hash;store(LAST_KEY,all);store(COURSE_KEY,route.courseId);
   rememberPlace(route,location.hash);rememberRecent(route,location.hash);
  }
  this.route=route;
 }
 /** A workspace tab returns to the last place viewed in that workspace of the course. */
 placeHref(courseId:string,workspace:Workspace){
  const home=courseHref(courseId,workspace);
  // The overview has no inner places. A remembered place is used only if it really is in that
  // workspace of that course: a stray value once sent the 概览 tab to 课前问题.
  if(workspace==='overview')return home;
  const saved=storage<Record<string,Record<string,string>>>(PLACE_KEY,{})[courseId]?.[workspace];
  return saved&&(saved===home||saved.startsWith(home+'/'))?saved:home;
 }
 /** The week viewed last (the app itself opens on the home page; user decision 2026-12-06). */
 lastCourse():string|null{return storage<string|null>(COURSE_KEY,null);}
 recentPlaces():RecentPlace[]{return storage<RecentPlace[]>(RECENT_KEY,[]);}
 go(hash:string){if(location.hash!==hash)location.hash=hash;else this.sync();}
 /** Go to another place in place of the current history entry (e.g. a citation address resolved to its page). */
 replace(hash:string){history.replaceState(null,'',hash);this.sync();}
 /** Record a new position (e.g. the page scrolled to) without a history entry or a re-render. */
 remember(hash:string){
  if(location.hash===hash)return;
  history.replaceState(null,'',hash);
  const route=parse(hash);
  if(route.page==='course'){const all=storage<Record<string,string>>(LAST_KEY,{});all[route.courseId]=hash;store(LAST_KEY,all);rememberPlace(route,hash);rememberRecent(route,hash);}
 }
}

export const router=new Router();
