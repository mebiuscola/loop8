// Requests from pages to the course list, which owns the course dialogs (card 029): the course page's
// "添加一周" opens the same dialog as the course list's.
class CourseActions{
 addWeekFor=$state<string|null>(null);
 addWeek(courseId:string){this.addWeekFor=courseId;}
}
export const courseActions=new CourseActions();
