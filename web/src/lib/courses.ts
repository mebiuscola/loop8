// Course groups in the course list: which weeks belong to which course, in what order,
// and a guess of course and week number from an old week's name (for "按名称自动归类").
export interface Course{id:string;name:string;created?:string}
export interface Placed{id:string;name:string;courseId?:string;week?:number;created?:string}

export const MAX_WEEK=30;
export const UNGROUPED='';

/**
 * Guesses course and week number from a week name such as "DebateW4", "EncW7",
 * "Debate Week 05 · Topic", "Week 05 · Topic" or "比较文学 第3周". Returns null when the name
 * has no week number. `course` is '' when the name has a number but no course part.
 */
export function guessPlacement(name:string):{course:string;week:number}|null{
 const text=name.normalize('NFKC').trim();
 const patterns=[
  /^(.*?)[\s_\-·.:]*(?:week|wk)[\s_\-.]*0*(\d{1,2})(?!\d)/i,
  /^(.*?)[\s_\-·.:]*第\s*0*(\d{1,2})\s*周/,
  /^(.*?[A-Za-z\u0080-￿])[\s_\-·.]*W[\s_\-.]*0*(\d{1,2})(?![\dA-Za-z])/,
  /^()W[\s_\-.]*0*(\d{1,2})(?![\dA-Za-z])/,
 ];
 for(const pattern of patterns){
  const m=text.match(pattern);if(!m)continue;
  const week=Number(m[2]);if(week<1||week>MAX_WEEK)continue;
  return {course:m[1].replace(/[\s_\-·.:|,，、]+$/,'').trim(),week};
 }
 return null;
}

/** Text for a week in the course list: "W4 · Topic", or just "W4" when the name only repeats the week
 *  (and, given the course name, the course: "DebateW4" in course Debate is just "W4"). */
export function weekLabel(p:Placed,courseName?:string){
 if(!p.week)return p.name;
 const topic=weekTopic(p,courseName);
 return topic?'W'+p.week+' · '+topic:'第 '+p.week+' 周';
}

/** The week's own topic, without the course name or the week number it may repeat; '' when nothing is left. */
export function weekTopic(p:Placed,courseName?:string){
 let t=p.name.trim();
 if(!p.week)return t;
 const esc=(x:string)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const plain=new RegExp('^(week|wk|w|第)\\s*0*'+p.week+'\\s*周?$','i');
 if(plain.test(t))return '';
 if(courseName?.trim()){
  const rest=t.replace(new RegExp(esc(courseName.trim()),'ig'),'').replace(/^[\s_\-·.:|,，、]+|[\s_\-·.:|,，、]+$/g,'');
  if(!rest||plain.test(rest))return '';
 }
 return t;
}

const byWeek=(a:Placed,b:Placed)=>(a.week??999)-(b.week??999)||String(a.created||'').localeCompare(String(b.created||''))||a.name.localeCompare(b.name);

/** Courses in name order, each with its weeks in week order; weeks without a known course last. */
export function groupWeeks<T extends Placed>(courses:Course[],weeks:T[]){
 const known=new Set(courses.map(c=>c.id));
 const groups=[...courses].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')).map(course=>({id:course.id,name:course.name,course,weeks:weeks.filter(w=>w.courseId===course.id).sort(byWeek)}));
 const loose=weeks.filter(w=>!w.courseId||!known.has(w.courseId)).sort((a,b)=>String(b.created||'').localeCompare(String(a.created||'')));
 return {groups,loose};
}

/**
 * The plan for "按名称自动归类": each ungrouped week whose name gives a course and week number,
 * matched to an existing course by name (case-insensitive) or to a new course of that name.
 * A week whose number is already taken in that course (or claimed earlier in the plan) is skipped.
 */
export function autoGroupPlan(courses:Course[],weeks:Placed[]){
 const {loose}=groupWeeks(courses,weeks);
 const taken=new Set(weeks.filter(w=>w.courseId&&w.week).map(w=>w.courseId+'#'+w.week));
 const items:{weekId:string;weekName:string;course:string;courseId:string|null;week:number}[]=[];
 const skipped:{weekId:string;weekName:string;reason:string}[]=[];
 for(const w of [...loose].sort(byWeek)){
  const guess=guessPlacement(w.name);
  if(!guess||!guess.course){skipped.push({weekId:w.id,weekName:w.name,reason:'名称里看不出课程和周次'});continue;}
  const existing=courses.find(c=>c.name.toLowerCase()===guess.course.toLowerCase());
  const key=(existing?.id||'new:'+guess.course.toLowerCase())+'#'+guess.week;
  if(taken.has(key)){skipped.push({weekId:w.id,weekName:w.name,reason:`「${existing?.name||guess.course}」已有第 ${guess.week} 周`});continue;}
  taken.add(key);
  items.push({weekId:w.id,weekName:w.name,course:existing?.name||guess.course,courseId:existing?.id||null,week:guess.week});
 }
 return {items,skipped};
}
