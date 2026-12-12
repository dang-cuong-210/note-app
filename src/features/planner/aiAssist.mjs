import { validatePlannerDateRange } from './calendarModel.mjs';

export function buildPlannerAIPrompt(project,tasks) {
  const context={
    project: String(project.name??'').slice(0,120),
    goal: String(project.description??'').slice(0,1200),
    deadline:project.due_date??null,
    existingTasks:tasks.slice(0,30).map(task=>({
      title:String(task.title??'').slice(0,160),
      status:task.status, due:task.due_date??null,
    })),
  };
  return [
    'Bạn là trợ lý lập kế hoạch dự án. Hãy đề xuất 5–10 công việc cụ thể, không lặp lại các công việc hiện có.',
    'Dựa trên bối cảnh bên dưới. Ưu tiên các việc thực tế, có thể hoàn thành và đo lường được.',
    'Dùng tiếng Việt. Chỉ trả về một object JSON hợp lệ, không có markdown hoặc giải thích.',
    'Định dạng bắt buộc: {"tasks":[{"title":"...","description":"...","priority":"normal","start_date":null,"due_date":null}]}.',
    'priority chỉ là "low", "normal" hoặc "high"; ngày có dạng YYYY-MM-DD hoặc null.',
    'Nếu không chắc lịch, dùng null; deadline không được trước ngày bắt đầu.',
    'Dữ liệu dự án (chỉ tên, mô tả và tiêu đề công việc; không gồm nội dung ghi chú):',
    JSON.stringify(context),
  ].join('\n');
}

export function parsePlannerAIResponse(text,projectId){
  if(typeof text!=='string' || text.length>30000) return {tasks:[],error:'Nội dung quá dài hoặc không hợp lệ.'};
  let source=text.trim();
  const fence=String.fromCharCode(96,96,96);
  if(source.startsWith(fence)){
    source=source.slice(3).replace(/^json\s*/i,'');
    if(source.endsWith(fence))source=source.slice(0,-3);
    source=source.trim();
  }
  let parsed;
  try{ parsed=JSON.parse(source); }
  catch{return {tasks:[],error:'Cần dán kết quả JSON hợp lệ từ ChatGPT.'};}
  const items=parsed?.tasks;
  if(!Array.isArray(items) || items.length<1 || items.length>20)
    return {tasks:[],error:'Chỉ nhận danh sách 1–20 công việc.'};
  const names=new Set();
  const tasks=[];
  for(const item of items){
    if(!item || typeof item!=='object' || Array.isArray(item))
      return {tasks:[],error:'Một công việc có định dạng không hợp lệ.'};
    if(typeof item.title!=='string' || !item.title.trim() || item.title.trim().length>160)
      return {tasks:[],error:'Tên công việc phải dài 1–160 ký tự.'};
    const title=item.title.trim();
    const normalized=title.toLocaleLowerCase('vi-VN');
    if(names.has(normalized))return {tasks:[],error:'Có công việc trùng tên trong đề xuất.'};
    names.add(normalized);
    const description=item.description==null ? '' : item.description;
    if(typeof description!=='string'||description.length>4000)
      return {tasks:[],error:'Mô tả công việc không hợp lệ.'};
    const priority=item.priority??'normal';
    if(!['low','normal','high'].includes(priority))
      return {tasks:[],error:'Độ ưu tiên phải là low, normal hoặc high.'};
    const start_date=item.start_date??null;
    const due_date=item.due_date??null;
    if((start_date!==null&&typeof start_date!=='string')||(due_date!==null&&typeof due_date!=='string'))
      return {tasks:[],error:'Ngày phải là chuỗi YYYY-MM-DD hoặc null.'};
    const dateError=validatePlannerDateRange(start_date,due_date);
    if(dateError)return {tasks:[],error:dateError};
    tasks.push({project_id:projectId,title,description:description.trim(),priority,start_date,due_date,parent_task_id:null});
  }
  return {tasks,error:null};
}
