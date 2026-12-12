import { useRef, useState } from 'react';
import { CalendarDays, GripVertical, Pencil, Trash2 } from 'lucide-react';
import type { PlannerTask, PlannerTaskStatus } from '@/features/planner/types';
import { PLANNER_TASK_COLUMNS, getPlannerDeadlineLabel, getPlannerBoardGroups } from '@/features/planner/plannerModel.mjs';

type KanbanProps = {
  tasks: PlannerTask[];
  busy: boolean;
  onMove: (taskId: string, status: PlannerTaskStatus) => void;
  onEdit: (task: PlannerTask) => void;
  onDelete: (task: PlannerTask) => void;
};
type DragState = {
  taskId: string; title: string; startX: number; startY: number;
  clientX: number; clientY: number; from: PlannerTaskStatus;
  over: PlannerTaskStatus | null; moved: boolean;
};
const validStatuses: PlannerTaskStatus[] = ['todo', 'doing', 'done'];
const labelFor = (status: PlannerTaskStatus) => PLANNER_TASK_COLUMNS.find(x => x.status === status)?.label ?? status;

/** Pointer Events are used instead of HTML5 drag/drop so iPhone Home Screen PWAs work. */
export function PlannerKanbanBoard({ tasks, busy, onMove, onEdit, onDelete }: KanbanProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const grouped = getPlannerBoardGroups(tasks);

  const begin = (event: React.PointerEvent<HTMLButtonElement>, task: PlannerTask) => {
    if (busy || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const value: DragState = {
      taskId: task.id, title: task.title, from: task.status,
      startX: event.clientX, startY: event.clientY,
      clientX: event.clientX, clientY: event.clientY, over: task.status, moved: false,
    };
    dragRef.current = value;
    setDrag(value);
  };

  const move = (event: React.PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current;
    if (!current) return;
    const moved = current.moved || Math.hypot(event.clientX-current.startX, event.clientY-current.startY) > 7;
    const hovered = document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-planner-kanban-column]');
    const next = hovered?.dataset.plannerKanbanColumn;
    const over = next && validStatuses.includes(next as PlannerTaskStatus) ? next as PlannerTaskStatus : null;
    const state = { ...current,clientX:event.clientX,clientY:event.clientY,over,moved };
    dragRef.current = state;
    setDrag(state);
  };

  const end = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (state?.moved && state.over && state.over !== state.from && !busy) onMove(state.taskId,state.over);
  };

  return <div className="tanooki-planner-kanban-workspace">
    <p className="tanooki-planner-kanban-help">Kéo biểu tượng <GripVertical size={16} aria-hidden="true" /> sang cột khác để đổi trạng thái. Trên iPhone cũng có thể chọn trạng thái ở từng thẻ.</p>
    <div className="tanooki-planner-board" aria-label="Bảng Kanban">
      {grouped.map(group => <section key={group.status}
        data-planner-kanban-column={group.status}
        className={'tanooki-planner-column' + (drag?.moved && drag.over === group.status ? ' is-drop-target' : '')}
        aria-label={group.label}>
        <h4>{group.label}<span>{group.tasks.length}</span></h4>
        {group.tasks.length ? group.tasks.map(task => {
          const due = getPlannerDeadlineLabel(task.due_date,task.status==='done');
          return <article key={task.id} className={'tanooki-planner-kanban-task' + (drag?.taskId === task.id && drag.moved ? ' is-being-dragged' : '')}>
            <div className="tanooki-planner-kanban-task-top">
              <button type="button" className="tanooki-planner-drag-handle"
                disabled={busy} aria-label={'Kéo ' + task.title + ' sang cột khác'}
                title="Giữ và kéo để đổi trạng thái"
                onPointerDown={event=>begin(event,task)} onPointerMove={move}
                onPointerUp={end} onPointerCancel={end}>
                <GripVertical size={21} aria-hidden="true" />
              </button>
              <strong>{task.title}</strong>
            </div>
            {task.description && <p>{task.description}</p>}
            <div className="tanooki-planner-kanban-task-bottom">
              <span className={'tanooki-planner-deadline is-' + due.tone}><CalendarDays size={13} aria-hidden="true" />{due.label}</span>
              {task.priority === 'high' && <span className="tanooki-planner-priority">Cao</span>}
            </div>
            <div className="tanooki-planner-kanban-task-actions">
              <label>
                <span className="sr-only">Trạng thái {task.title}</span>
                <select aria-label={'Chuyển trạng thái ' + task.title} value={task.status} disabled={busy}
                  onChange={event=>onMove(task.id,event.target.value as PlannerTaskStatus)}>
                  {PLANNER_TASK_COLUMNS.map(col=><option key={col.status} value={col.status}>{col.label}</option>)}
                </select>
              </label>
              <button type="button" disabled={busy} title="Sửa công việc" aria-label={'Sửa ' + task.title} onClick={()=>onEdit(task)}><Pencil size={17} /></button>
              <button type="button" disabled={busy} title="Xóa công việc" aria-label={'Xóa ' + task.title} onClick={()=>onDelete(task)}><Trash2 size={17} /></button>
            </div>
          </article>;
        }) : <p className="tanooki-planner-column-empty">Kéo công việc vào đây</p>}
      </section>)}
    </div>
    {drag?.moved && <div className="tanooki-planner-drag-ghost"
      style={{left:drag.clientX+14,top:drag.clientY+14}} aria-hidden="true">
      <strong>{drag.title}</strong>
      <small>{drag.over ? 'Chuyển đến: '+labelFor(drag.over) : 'Kéo đến một cột'}</small>
    </div>}
  </div>;
}
