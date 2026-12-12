import { useMemo, useState } from 'react';
import { FileText, Link2, Search, Unlink } from 'lucide-react';
import type { Note } from '@/types';
import type { PlannerNoteLink } from '@/features/planner/types';

type Props = {
  taskId: string;
  notes: Note[];
  links: PlannerNoteLink[];
  guest: boolean;
  busy: boolean;
  readonly: boolean;
  onLink: (taskId: string,noteId: string) => Promise<boolean>;
  onUnlink: (taskId: string,noteId: string) => Promise<boolean>;
  onOpenNote: (id: string) => void;
};

export function PlannerTaskNotes({ taskId, notes, links, guest, busy, readonly, onLink, onUnlink, onOpenNote }: Props) {
  const [query,setQuery]=useState('');
  const [showPicker,setShowPicker]=useState(false);
  const [selection,setSelection]=useState('');
  const active=notes.filter(n=>!n.trashed);
  const linkedIds=new Set(links.filter(link=>link.task_id===taskId).map(link=>link.note_id));
  const linked=active.filter(note=>linkedIds.has(note.id));
  const available=useMemo(()=>active.filter(note=>
    !linkedIds.has(note.id) &&
    (guest || (!note.syncPending && typeof note.revision==='number')) &&
    ((note.title||'Không có tiêu đề').toLocaleLowerCase('vi-VN').includes(query.toLocaleLowerCase('vi-VN')) ||
     note.content.toLocaleLowerCase('vi-VN').includes(query.toLocaleLowerCase('vi-VN')))
  ).slice(0,30),[active,linkedIds,guest,query]);

  const attach=async()=>{
    if(!selection || !available.some(note=>note.id===selection) || busy || readonly)return;
    const ok=await onLink(taskId,selection);
    if(ok){setSelection('');setShowPicker(false);setQuery('');}
  };

  return <div className="tanooki-planner-notes">
    <div className="tanooki-planner-notes-heading">
      <div><Link2 size={17} aria-hidden="true" /><strong>Ghi chú liên kết</strong><small>{linked.length}</small></div>
      <button type="button" disabled={busy || readonly} onClick={()=>setShowPicker(v=>!v)}
        aria-expanded={showPicker}>+ Liên kết ghi chú</button>
    </div>
    {linked.length ? <div className="tanooki-planner-linked-notes">
      {linked.map(note=><div key={note.id}>
        <button type="button" className="tanooki-planner-linked-note-open" onClick={()=>onOpenNote(note.id)}>
          <FileText size={17} aria-hidden="true" /><span>{note.title||'Ghi chú chưa đặt tên'}</span>
        </button>
        <button type="button" disabled={busy||readonly} onClick={()=>{void onUnlink(taskId,note.id);}}
          aria-label={'Gỡ liên kết '+(note.title||'ghi chú')} title="Gỡ liên kết, không xóa ghi chú">
          <Unlink size={17} aria-hidden="true" />
        </button>
      </div>)}
    </div> : <p>Chưa liên kết ghi chú nào. Có thể mở, chỉnh sửa ghi chú trực tiếp từ đây.</p>}
    {linkedIds.size>linked.length && <small>Một số liên kết chưa có ghi chú trên thiết bị này hoặc đã bị xóa.</small>}
    {showPicker && <div className="tanooki-planner-note-picker">
      <label><Search size={17} aria-hidden="true" /> Tìm ghi chú
        <input value={query} onChange={event=>{setQuery(event.target.value);setSelection('');}} placeholder="Nhập tiêu đề hoặc nội dung…" />
      </label>
      <select aria-label="Chọn ghi chú để liên kết" value={selection} onChange={event=>setSelection(event.target.value)}>
        <option value="">Chọn một ghi chú</option>
        {available.map(note=><option key={note.id} value={note.id}>{note.title||'Ghi chú chưa đặt tên'}</option>)}
      </select>
      {!guest && <small>Chỉ liên kết ghi chú đã đồng bộ lên Supabase. Hãy kết nối mạng nếu ghi chú mới chưa xuất hiện.</small>}
      {!available.length && <small>Không tìm thấy ghi chú có thể liên kết.</small>}
      <div><button type="button" disabled={!selection||busy||readonly} onClick={()=>{void attach();}}>Liên kết</button>
        <button type="button" onClick={()=>setShowPicker(false)}>Hủy</button></div>
    </div>}
  </div>;
}
