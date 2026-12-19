// How the interface names a class and a speaker (no imports, so the node tests can load it too).
export const sessionTypeLabel:Record<string,string>={Lecture:'讲座',Seminar:'研讨',Other:'其他'};
const typeByWord:Record<string,string>={lecture:'讲座',seminar:'研讨',other:'其他','讲座':'讲座','研讨':'研讨','其他':'其他'};
/** A class as the interface names it: “讲座 · 标题”. A title that already starts with a type
 * (“Lecture · Topic”, as older data stored it) has that type said once, in Chinese; a title that only
 * begins with the type word (“Lecture One”) is shown as typed. */
export function sessionTitle(s:{type:string;title:string}){
 const type=sessionTypeLabel[s.type]||s.type||'',title=(s.title||'').trim();
 if(!title)return type||'课堂';
 if(!type)return title;
 const m=title.match(/^(\S+)\s*·\s*(.+)$/);
 if(m&&typeByWord[m[1].toLowerCase()])return typeByWord[m[1].toLowerCase()]+' · '+m[2];
 return title.toLowerCase().startsWith(String(s.type).toLowerCase())?title:type+' · '+title;
}
export const speakerName:Record<string,string>={Lecturer:'讲师',Student:'学生','Unclear speaker':'不确定',Unclear:'不确定'};
