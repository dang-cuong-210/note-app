import { useMemo, useRef, useState } from 'react';
import { CalendarDays, Grip, Link2, Pencil, Plus, Unlink, ZoomIn, ZoomOut } from 'lucide-react';
import { getPlannerMapLayout, mayParentPlannerTask, clampMapCoordinate } from '@/features/planner/graphModel.mjs';
import { getPlannerDeadlineLabel } from '@/features/planner/plannerModel.mjs';
import type { PlannerProject, PlannerTask } from '@/features/planner/types';

type MapProps = {
  project: PlannerProject;
  tasks: PlannerTask[];
  busy: boolean;
  onEditTask: (task: PlannerTask) => void;
  onAddChild: (parentTaskId: string | null) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onReparent: (id: string, parentId: string | null) => void;
};

type DraggingNode = {
  id: string; startX: number; startY: number;
  originalX: number; originalY: number;
  x: number; y: number; moved: boolean;
};

const MAP_MAX = 4000;

export function PlannerMindMap({ project, tasks, busy, onEditTask, onAddChild, onMoveNode, onReparent }: MapProps) {
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<DraggingNode | null>(null);
  const dragRef = useRef<DraggingNode | null>(null);
  const layout = useMemo(() => getPlannerMapLayout(tasks),[tasks]);
  const selected = tasks.find(t=>t.id === selectedId) ?? null;
  const displayNodes = layout.nodes.map(node=> dragging?.id === node.id ? {...node,x:dragging.x,y:dragging.y}:node);
  const index = new Map(displayNodes.map(node=>[node.id,node]));
  const width = Math.max(layout.width, ...displayNodes.map(node=>node.x+node.width+100));
  const height = Math.max(layout.height, ...displayNodes.map(node=>node.y+node.height+85));

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>, id: string, x: number, y: number) => {
    if (busy || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const next={id,startX:event.clientX,startY:event.clientY,originalX:x,originalY:y,x,y,moved:false};
    dragRef.current=next;
    setDragging(next);
    setSelectedId(id);
  };
  const moveDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const from=dragRef.current;
    if (!from) return;
    const x=clampMapCoordinate(from.originalX+(event.clientX-from.startX)/zoom,from.originalX,MAP_MAX);
    const y=clampMapCoordinate(from.originalY+(event.clientY-from.startY)/zoom,from.originalY,MAP_MAX);
    const state={...from,x,y,moved:from.moved || Math.hypot(event.clientX-from.startX,event.clientY-from.startY)>5};
    dragRef.current=state;
    setDragging(state);
  };
  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state=dragRef.current;
    dragRef.current=null;
    setDragging(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (state?.moved && !busy && (state.originalX!==state.x || state.originalY!==state.y)) onMoveNode(state.id,state.x,state.y);
  };
  const cancelDrag = () => { dragRef.current=null; setDragging(null); };
  const updateParent = (value: string) => {
    if (!selected || busy) return;
    const parentId=value || null;
    if (!mayParentPlannerTask(tasks,selected.id,parentId)) return;
    onReparent(selected.id,parentId);
  };

  return <section className="tanooki-planner-interactive-map" aria-label="Mind Map chỉnh sửa công việc">
    <div className="tanooki-planner-map-toolbar">
      <div><strong>Mind Map</strong><p>Di chuyển nút bằng <Grip size={14} aria-hidden="true" />; kéo trên nền để xem toàn bộ bản đồ.</p></div>
      <div className="tanooki-planner-map-zoom">
        <button type="button" aria-label="Thu nhỏ sơ đồ" onClick={()=>setZoom(x=>Math.max(.65,Math.round((x-.15)*100)/100))} disabled={zoom<=.65}><ZoomOut size={18} /></button>
        <span aria-live="polite">{Math.round(zoom*100)}%</span>
        <button type="button" aria-label="Phóng to sơ đồ" onClick={()=>setZoom(x=>Math.min(1.55,Math.round((x+.15)*100)/100))} disabled={zoom>=1.55}><ZoomIn size={18} /></button>
      </div>
    </div>
    <div className="tanooki-planner-map-scroller" role="region" tabIndex={0} aria-label="Vùng Mind Map có thể cuộn ngang và dọc">
      <div className="tanooki-planner-map-scaled" style={{width:width*zoom,height:height*zoom}}>
        <div className="tanooki-planner-map-canvas" style={{width,height,transform:'scale('+zoom+')',transformOrigin:'top left'}}>
          <svg aria-hidden="true" className="tanooki-planner-map-edges" width={width} height={height}>
            {displayNodes.map(node=>{
              const parent=node.parentId ? index.get(node.parentId) : null;
              const from=parent??layout.root;
              const x1=from.x+from.width, y1=from.y+from.height/2;
              const x2=node.x, y2=node.y+node.height/2;
              const elbow=Math.max(55,Math.abs(x2-x1)*.42);
              return <path key={node.id} d={'M '+x1+' '+y1+' C '+(x1+elbow)+' '+y1+', '+(x2-elbow)+' '+y2+', '+x2+' '+y2} />;
            })}
          </svg>
          <div className="tanooki-planner-map-project-node" style={{left:layout.root.x,top:layout.root.y,width:layout.root.width,height:layout.root.height}}>
            <strong>{project.name}</strong>
            <button type="button" disabled={busy} aria-label="Thêm nhánh từ dự án" onClick={()=>onAddChild(null)}><Plus size={17} /> Thêm nhánh</button>
          </div>
          {displayNodes.map(node=>{
            const deadline=getPlannerDeadlineLabel(node.task.due_date,node.task.status==='done');
            return <div key={node.id} style={{left:node.x,top:node.y,width:node.width,height:node.height}}
              className={'tanooki-planner-map-task-node is-'+node.task.status+(selectedId===node.id?' is-selected':'')}>
              <button type="button" className="tanooki-planner-map-drag-handle" title="Giữ và kéo để di chuyển" disabled={busy}
                aria-label={'Di chuyển nút '+node.task.title}
                onPointerDown={event=>startDrag(event,node.id,node.x,node.y)}
                onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={cancelDrag}>
                <Grip size={17} aria-hidden="true" />
              </button>
              <button type="button" className="tanooki-planner-map-node-title" aria-pressed={selectedId===node.id}
                onClick={()=>setSelectedId(node.id)}>{node.task.title}<small className={'is-'+deadline.tone}>{deadline.label}</small></button>
              <button type="button" className="tanooki-planner-map-node-add" disabled={busy} aria-label={'Thêm nhánh con cho '+node.task.title}
                title="Thêm nhánh con" onClick={()=>onAddChild(node.id)}><Plus size={17} /></button>
            </div>;
          })}
        </div>
      </div>
    </div>
    {selected && <div className="tanooki-planner-map-inspector" aria-label={'Điều chỉnh nút '+selected.title}>
      <div><strong>{selected.title}</strong><span>{selected.status==='done'?'Hoàn thành':selected.status==='doing'?'Đang làm':'Cần làm'}</span></div>
      <label><Link2 size={16} aria-hidden="true" /> Nhánh cha
        <select value={selected.parent_task_id??''} disabled={busy} onChange={event=>updateParent(event.target.value)} aria-label={'Chọn nhánh cha của '+selected.title}>
          <option value="">Dự án chính</option>
          {tasks.filter(t=>mayParentPlannerTask(tasks,selected.id,t.id)).map(t=>
            <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy} onClick={()=>onEditTask(selected)}><Pencil size={16}/> Sửa</button>
      <button type="button" disabled={busy} onClick={()=>onAddChild(selected.id)}><Plus size={16}/> Nhánh con</button>
      {selected.parent_task_id && <button type="button" disabled={busy} onClick={()=>onReparent(selected.id,null)}><Unlink size={16}/> Tách nhánh</button>}
    </div>}
    <p className="tanooki-planner-map-note">Các nút là công việc thật: đổi nhánh và vị trí sẽ lưu lên tài khoản (Chế độ khách lưu trên thiết bị). Có thể chỉnh deadline trong mục Sửa.</p>
  </section>;
}
