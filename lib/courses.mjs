// Courses group the weeks of one subject (e.g. "Debate" weeks 4 and 8).
// The list lives in data/courses.json: {schema:1, courses:[{id, name, created}]}.
// A week records its course in project.json as `courseId` and its number as `week`;
// both are optional, so weeks saved before courses existed read as "未归类" (not grouped).
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {json,save} from './core.mjs';

export const MAX_WEEK=30;
const file=data=>path.join(data,'courses.json');
let queue=Promise.resolve();
/** Runs course-list writes one at a time. */
function serial(task){const run=queue.then(task,task);queue=run.catch(()=>{});return run;}

export async function listCourses(data){
 const value=await json(file(data),null);
 const list=Array.isArray(value?.courses)?value.courses:[];
 return list.filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string');
}
const write=(data,courses)=>save(file(data),{schema:1,courses});

export function checkCourseName(name,courses,exceptId){
 if(typeof name!=='string'||!name.trim()||name.trim().length>60||/[\r\n\x00-\x1f]/.test(name))throw Error('课程名称应为 1–60 个字符，不能换行。');
 const clean=name.trim().normalize('NFKC'),lower=clean.toLowerCase();
 if(courses.some(c=>c.id!==exceptId&&c.name.toLowerCase()===lower))throw Error(`已经有名为「${clean}」的课程。`);
 return clean;
}
export function checkWeek(week){
 if(week===null||week===undefined||week==='')return null;
 const n=typeof week==='string'&&/^\d+$/.test(week.trim())?Number(week):week;
 if(!Number.isInteger(n)||n<1||n>MAX_WEEK)throw Error(`第几周应为 1–${MAX_WEEK} 的整数。`);
 return n;
}

export function createCourse(data,name){
 return serial(async()=>{
  const courses=await listCourses(data),course={id:'c_'+randomUUID().replace(/-/g,'').slice(0,8),name:checkCourseName(name,courses),created:new Date().toISOString()};
  await write(data,[...courses,course]);return course;
 });
}
export function renameCourse(data,id,name){
 return serial(async()=>{
  const courses=await listCourses(data),course=courses.find(c=>c.id===id);if(!course)throw Error('课程不存在。');
  course.name=checkCourseName(name,courses,id);await write(data,courses);return course;
 });
}
/** What deleting a course would affect. Only an empty course can be deleted. */
export async function courseDeletePlan(data,id,projects){
 const course=(await listCourses(data)).find(c=>c.id===id);if(!course)throw Error('课程不存在。');
 const weeks=projects.filter(p=>p.courseId===id).length;
 return {id,name:course.name,weeks,deletable:weeks===0};
}
export function deleteCourse(data,id,projects,{confirm}={}){
 return serial(async()=>{
  if(confirm!==true)throw Error('请确认删除课程。');
  const courses=await listCourses(data);if(!courses.some(c=>c.id===id))throw Error('课程不存在。');
  if(projects.some(p=>p.courseId===id))throw Error('这门课下面还有周。请先把这些周移到别的课程或删除，再删除课程。');
  await write(data,courses.filter(c=>c.id!==id));return {ok:true,id};
 });
}

/**
 * Checks a week's course and number against the course list and the other weeks.
 * Returns {courseId, week} with nulls for "not grouped" / "no number".
 */
export function checkPlacement({courseId,week},courses,projects,selfId){
 const course=courseId===null||courseId===undefined||courseId===''?null:courseId;
 if(course!==null&&!courses.some(c=>c.id===course))throw Error('所选课程不存在。');
 const n=checkWeek(week);
 if(course!==null&&n!==null){
  const taken=projects.find(p=>p.id!==selfId&&p.courseId===course&&p.week===n);
  if(taken)throw Error(`这门课已经有第 ${n} 周（${taken.name}）。`);
 }
 return {courseId:course,week:n};
}
