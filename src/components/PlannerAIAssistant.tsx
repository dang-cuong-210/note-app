import { useMemo, useState } from 'react';
import { Bot, Check, ClipboardCopy, ExternalLink, FileJson, Plus, ShieldCheck, X } from 'lucide-react';
import { buildPlannerAIPrompt, parsePlannerAIResponse } from '@/features/planner/aiAssist.mjs';
import type { PlannerProject, PlannerTask, PlannerTaskInput } from '@/features/planner/types';

type Props = {
  project: PlannerProject;
  tasks: PlannerTask[];
  busy: boolean;
  readonly: boolean;
  onImport: (input: PlannerTaskInput[]) => Promise<boolean>;
};
export function PlannerAIAssistant({ project, tasks, busy, readonly, onImport }: Props) {
  const [open,setOpen] = useState(false);
  const [answer,setAnswer] = useState('');
  const [copyState,setCopyState] = useState<'idle'|'copied'|'failed'>('idle');
  const [saved,setSaved] = useState(false);
  const prompt=useMemo(()=>buildPlannerAIPrompt(project,tasks),[project,tasks]);
  const parsed=useMemo(()=>answer.trim()?parsePlannerAIResponse(answer,project.id):{tasks:[] as PlannerTaskInput[],error:null},[answer,project.id]);
  const existing=new Set(tasks.map(t=>t.title.toLocaleLowerCase('vi-VN').trim()));
  const unique=parsed.tasks.filter(task=>!existing.has(task.title.toLocaleLowerCase('vi-VN')));
  const duplicateCount=parsed.tasks.length-unique.length;

  const copyPrompt=async()=>{
    try{
      await navigator.clipboard.writeText(prompt);
      setCopyState('copied');
    }catch{setCopyState('failed');}
  };
  const importTasks=async()=>{
    if(!unique.length || busy || readonly || parsed.error)return;
    const approved=window.confirm('Thêm '+unique.length+' công việc mới vào dự án “'+project.name+'”? Chỉ thêm sau khi bạn xác nhận.');
    if(!approved)return;
    const ok=await onImport(unique);
    if(ok){setSaved(true);setAnswer('');}
  };
  return <section className="tanooki-planner-ai-assist">
    <button type="button" className="tanooki-planner-ai-toggle"
      aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      <Bot size={21} aria-hidden="true" />
      <span><strong>Trợ lý lên kế hoạch</strong><small>Dùng ChatGPT để đề xuất công việc · không cần API key</small></span>
      {open?<X size={19} aria-hidden="true"/>:<Plus size={19} aria-hidden="true"/>}
    </button>
    {open && <div className="tanooki-planner-ai-body">
      <p className="tanooki-planner-ai-privacy"><ShieldCheck size={17} aria-hidden="true" />
        Tanooki <strong>không tự gửi dữ liệu</strong> đến ChatGPT. Prompt chỉ chứa tên/mô tả dự án và tên, trạng thái, deadline của tối đa 30 công việc, không có nội dung ghi chú. Hãy kiểm tra trước khi sao chép.</p>
      <label>1. Prompt gửi ChatGPT
        <textarea readOnly value={prompt} rows={6} aria-label="Nội dung prompt gửi ChatGPT" />
      </label>
      <div className="tanooki-planner-ai-actions">
        <button type="button" onClick={()=>{void copyPrompt();}}><ClipboardCopy size={17} aria-hidden="true" /> {copyState==='copied'?'Đã sao chép':'Sao chép prompt'}</button>
        <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer"><ExternalLink size={17} aria-hidden="true" /> Mở ChatGPT</a>
      </div>
      {copyState==='failed' && <p role="alert">Không thể sao chép tự động. Hãy chọn nội dung trong ô prompt rồi sao chép thủ công.</p>}
      <label>2. Dán kết quả JSON từ ChatGPT
        <textarea value={answer} maxLength={30000} onChange={event=>{setAnswer(event.target.value);setSaved(false);}}
          placeholder='{"tasks":[{"title":"Phác thảo nhân vật","description":"...","priority":"normal","start_date":null,"due_date":null}]}'
          rows={5} aria-label="Dán đề xuất công việc JSON từ ChatGPT" />
      </label>
      {parsed.error && <p role="alert" className="tanooki-planner-ai-error">{parsed.error}</p>}
      {unique.length>0 && <div className="tanooki-planner-ai-review">
        <div><FileJson size={18} aria-hidden="true" /><strong>Xem trước: {unique.length} công việc mới</strong>
          {duplicateCount>0 && <small>· bỏ qua {duplicateCount} công việc đã có</small>}
        </div>
        <ul>{unique.map((item,index)=><li key={index}>
          <strong>{item.title}</strong><span>{item.description||'Không có mô tả'}</span>
          <small>{item.due_date?'Deadline: '+item.due_date:'Chưa đặt deadline'} · {item.priority==='high'?'Ưu tiên cao':item.priority==='low'?'Ưu tiên thấp':'Bình thường'}</small>
        </li>)}</ul>
        <button type="button" className="tanooki-planner-primary" disabled={busy||readonly}
          onClick={()=>{void importTasks();}}><Plus size={18} aria-hidden="true" /> Thêm {unique.length} công việc vào Planner</button>
      </div>}
      {saved && <p role="status" className="tanooki-planner-ai-success"><Check size={18} /> Đã thêm các công việc vào Planner.</p>}
      <p className="tanooki-planner-ai-tip">Đây là quy trình sao chép/dán có xác nhận, <strong>chưa phải AI chạy trực tiếp trong Tanooki</strong>. Không có yêu cầu API trả phí.</p>
    </div>}
  </section>;
}
