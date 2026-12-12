import { useMemo, useState } from 'react';
import {
  ArrowLeft, CalendarDays, CheckCircle2, ChevronRight, Circle, ClipboardList,
  Columns3, Edit3, FolderKanban, GitBranch, LayoutList, LoaderCircle, ChartGantt,
  Plus, RotateCw, Trash2,
} from 'lucide-react';
import { TanookiMark } from '@/components/TanookiBrand';
import { usePlannerData } from '@/features/planner/usePlannerData';
import { PlannerKanbanBoard } from '@/components/PlannerKanbanBoard';
import { PlannerTaskNotes } from '@/components/PlannerTaskNotes';
import { PlannerAIAssistant } from '@/components/PlannerAIAssistant';
import type { Note } from '@/types';
import { PlannerMindMap } from '@/components/PlannerMindMap';
import { PlannerCalendarView, PlannerTimelineView } from '@/components/PlannerScheduleViews';
import { offsetPlannerMonth, validatePlannerDateRange } from '@/features/planner/calendarModel.mjs';
import { kanbanMovePatch, mayParentPlannerTask } from '@/features/planner/graphModel.mjs';
import {
  getPlannerProgress, getPlannerDeadlineLabel,
  getProjectPlannerTasks, plannerToday, validatePlannerProject, validatePlannerTask,
} from '@/features/planner/plannerModel.mjs';
import type { PlannerTask, PlannerTaskPriority, PlannerTaskStatus } from '@/features/planner/types';

interface PlannerWorkspaceProps {
  userId: string | null;
  onBackToHome: () => void;
  notes: Note[];
  onOpenNote: (id: string) => void;
  initialProjectId?: string | null;
  onProjectChange?: (id: string | null) => void;
}
type TaskDraft = { title: string; description: string; start_date: string; due_date: string; priority: PlannerTaskPriority };
const emptyTask = (): TaskDraft => ({ title: '', description: '', start_date: '', due_date: '', priority: 'normal' });
const statusLabels: Record<PlannerTaskStatus, string> = { todo: 'Cần làm', doing: 'Đang làm', done: 'Hoàn thành' };

function prettyDate(value: string | null): string {
  if (!value) return 'Chưa có deadline';
  return value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(0, 4);
}

function ProgressSummary({ tasks, label }: { tasks: PlannerTask[]; label: string }) {
  const { done, total, percent } = getPlannerProgress(tasks);
  return <div className="tanooki-planner-progress">
    <div><span>{label}</span><strong>{percent}%</strong></div>
    <progress value={done} max={Math.max(1, total)} aria-label={label + ': ' + done + '/' + total + ' công việc hoàn thành'} />
    <small>{done}/{total} công việc hoàn thành</small>
  </div>;
}

function TaskCard({ task, busy, onStatus, onEdit, onDelete }: {
  task: PlannerTask;
  busy: boolean;
  onStatus: (status: PlannerTaskStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const deadline = getPlannerDeadlineLabel(task.due_date, task.status === 'done');
  return <article className={'tanooki-planner-task-card is-' + task.status}>
    <div className="tanooki-planner-task-title">
      <button type="button" aria-label={task.status === 'done' ? 'Đánh dấu chưa hoàn thành ' + task.title : 'Hoàn thành ' + task.title}
        title={task.status === 'done' ? 'Bỏ hoàn thành' : 'Đánh dấu hoàn thành'}
        disabled={busy} onClick={() => onStatus(task.status === 'done' ? 'todo' : 'done')}>
        {task.status === 'done' ? <CheckCircle2 size={23} aria-hidden="true" /> : <Circle size={23} aria-hidden="true" />}
      </button>
      <div><strong>{task.title}</strong>{task.description && <p>{task.description}</p>}</div>
    </div>
    <div className="tanooki-planner-task-footer">
      <span className={'tanooki-planner-deadline is-' + deadline.tone}><CalendarDays size={14} aria-hidden="true" />{deadline.label}</span>
      {task.priority === 'high' && <span className="tanooki-planner-priority">Ưu tiên cao</span>}
      <label className="tanooki-planner-status-select">
        <span className="sr-only">Trạng thái của {task.title}</span>
        <select value={task.status} disabled={busy} aria-label={'Trạng thái ' + task.title}
          onChange={event => onStatus(event.target.value as PlannerTaskStatus)}>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button type="button" className="tanooki-planner-card-action" onClick={onEdit} disabled={busy} aria-label={'Sửa ' + task.title}><Edit3 size={17} /></button>
      <button type="button" className="tanooki-planner-card-action is-danger" onClick={onDelete} disabled={busy} aria-label={'Xóa ' + task.title}><Trash2 size={17} /></button>
    </div>
  </article>;
}

export function PlannerWorkspace({ userId, onBackToHome, notes, onOpenNote, initialProjectId = null, onProjectChange }: PlannerWorkspaceProps) {
  const planner = usePlannerData(userId);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(initialProjectId);
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectDue, setProjectDue] = useState('');
  const [projectEditing, setProjectEditing] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  type PlannerMode = 'list' | 'board' | 'map' | 'calendar' | 'timeline';
  const [mode, setMode] = useState<PlannerMode>('list');
  const [scheduleMonth, setScheduleMonth] = useState(() => plannerToday().slice(0,7));
  const [scheduleDate, setScheduleDate] = useState(() => plannerToday());
  const [creatingTask, setCreatingTask] = useState(false);
  const [taskDraft, setTaskDraft] = useState<TaskDraft>(emptyTask);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [newTaskParentId, setNewTaskParentId] = useState<string | null>(null);
  const [returnToMode, setReturnToMode] = useState<PlannerMode>('list');
  const [formError, setFormError] = useState<string | null>(null);

  const selected = planner.projects.find(p => p.id === selectedProjectId);
  const projectTasks = useMemo(() =>
    selected ? getProjectPlannerTasks(planner.tasks, selected.id) : [],
    [selected, planner.tasks]
  );
  const activeProjects = planner.projects.filter(p => showArchived || p.status === 'active');
  const today = plannerToday();

  const clearFormError = () => setFormError(null);
  const openProject = (id: string) => {
    setSelectedProjectId(id);
    onProjectChange?.(id);
    setProjectEditing(false);
    setCreatingTask(false);
    setEditingTaskId(null);
    setNewTaskParentId(null);
    setTaskDraft(emptyTask());
    setMode('list');
    setScheduleMonth(plannerToday().slice(0,7));
    setScheduleDate(plannerToday());
    clearFormError();
  };
  const closeProject = () => {
    setSelectedProjectId(null);
    onProjectChange?.(null);
    setProjectEditing(false);
    setCreatingTask(false);
    setEditingTaskId(null);
    clearFormError();
  };
  const resetProjectDraft = () => { setProjectName(''); setProjectDescription(''); setProjectDue(''); };
  const createProject = async (event: React.FormEvent) => {
    event.preventDefault();
    const invalid = validatePlannerProject(projectName);
    if (invalid) { setFormError(invalid); return; }
    const id = await planner.createProject({ name: projectName, description: projectDescription, due_date: projectDue || null });
    if (id) { resetProjectDraft(); setCreatingProject(false); openProject(id); }
  };
  const beginProjectEdit = () => {
    if (!selected) return;
    setProjectName(selected.name); setProjectDescription(selected.description);
    setProjectDue(selected.due_date ?? ''); setProjectEditing(true); clearFormError();
  };
  const saveProjectEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    const invalid = validatePlannerProject(projectName);
    if (invalid) { setFormError(invalid); return; }
    const ok = await planner.updateProject(selected.id, { name: projectName.trim(), description: projectDescription.trim(), due_date: projectDue || null });
    if (ok) { setProjectEditing(false); clearFormError(); }
  };
  const removeProject = async () => {
    if (!selected) return;
    if (!window.confirm('Xóa dự án “' + selected.name + '” cùng ' + projectTasks.length + ' công việc? Không thể hoàn tác.')) return;
    if (await planner.deleteProject(selected.id)) closeProject();
  };
  const startTask = (parentId: string | null = null, presetDue?: string) => {
    setEditingTaskId(null); setNewTaskParentId(parentId);
    setTaskDraft({ ...emptyTask(), due_date: presetDue ?? '' }); setCreatingTask(true); setReturnToMode(mode); clearFormError();
  };
  const startEditTask = (task: PlannerTask) => {
    setCreatingTask(false); setEditingTaskId(task.id); setNewTaskParentId(null); setReturnToMode(mode);
    setTaskDraft({ title: task.title, description: task.description, start_date: task.start_date ?? '', due_date: task.due_date ?? '', priority: task.priority });
    setMode('list'); clearFormError();
  };
  const saveTask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    const invalid = validatePlannerTask(taskDraft.title);
    if (invalid) { setFormError(invalid); return; }
    const datesError = validatePlannerDateRange(taskDraft.start_date, taskDraft.due_date);
    if (datesError) { setFormError(datesError); return; }
    const input = { title: taskDraft.title.trim(), description: taskDraft.description.trim(), start_date: taskDraft.start_date || null, due_date: taskDraft.due_date || null, priority: taskDraft.priority };
    const ok = editingTaskId
      ? await planner.updateTask(editingTaskId, input)
      : await planner.createTask({ ...input, project_id: selected.id, parent_task_id: newTaskParentId });
    if (ok) {
      setCreatingTask(false); setEditingTaskId(null); setNewTaskParentId(null); setTaskDraft(emptyTask()); setMode(returnToMode); clearFormError();
    }
  };
  const removeTask = async (task: PlannerTask) => {
    if (!window.confirm('Xóa công việc “' + task.title + '”?')) return;
    await planner.deleteTask(task.id);
  };
  const cancelTask = () => { setCreatingTask(false); setEditingTaskId(null); setNewTaskParentId(null); setTaskDraft(emptyTask()); setMode(returnToMode); clearFormError(); };
  const moveKanbanTask = (taskId: string, targetStatus: PlannerTaskStatus) => {
    const patch = kanbanMovePatch(projectTasks,taskId,targetStatus);
    if (patch) void planner.updateTask(taskId,patch);
  };
  const shiftScheduleMonth = (offset: number) => {
    const next = offsetPlannerMonth(scheduleMonth, offset);
    if (!next) return;
    setScheduleMonth(next);
    setScheduleDate(next + '-01');
  };
  const selectScheduleDay = (date: string) => {
    setScheduleDate(date);
    if (date.slice(0,7) !== scheduleMonth) setScheduleMonth(date.slice(0,7));
  };
  const scheduleToday = () => {
    const today = plannerToday();
    setScheduleMonth(today.slice(0,7)); setScheduleDate(today);
  };
  const toggleTaskDone = (task: PlannerTask) => {
    void planner.changeTaskStatus(task.id, task.status === 'done' ? 'todo' : 'done');
  };
  const reparentMapTask = (taskId: string, parentId: string | null) => {
    if (!mayParentPlannerTask(projectTasks,taskId,parentId)) return;
    void planner.updateTask(taskId,{parent_task_id:parentId,map_x:null,map_y:null});
  };

  return <div className="tanooki-planner-page">
    <header className="tanooki-planner-header">
      <button type="button" className="tanooki-planner-home" onClick={onBackToHome} title="Về trang chủ" aria-label="Về trang chủ Tanooki">
        <TanookiMark /><span>Tanooki</span>
      </button>
      <div className="tanooki-planner-header-title"><FolderKanban size={23} aria-hidden="true" />
        <div><h1>Planner</h1><p>Dự án, deadline và tiến độ của bạn</p></div>
      </div>
    </header>
    <div className="tanooki-planner-scroll">
      {planner.guest && <p className="tanooki-planner-guest-note" role="status">Chế độ khách: dự án chỉ lưu trên thiết bị này. Đăng nhập để đồng bộ dự án giữa các thiết bị.</p>}
      {planner.error && <div role="alert" className="tanooki-planner-error"><span>{planner.error}</span><button type="button" onClick={() => { void planner.refresh(); }}><RotateCw size={16} /> Thử lại</button></div>}
      {planner.loading ? <div className="tanooki-planner-loading" role="status"><LoaderCircle size={20} className="animate-spin" />Đang mở Planner…</div> : !selected ? <>
        <div className="tanooki-planner-overview-top">
          <div><h2>Dự án của tôi</h2><p>Chia mục tiêu lớn thành những việc nhỏ, dễ theo dõi.</p></div>
          <button type="button" className="tanooki-planner-primary" onClick={() => { resetProjectDraft(); setCreatingProject(v => !v); clearFormError(); }}><Plus size={18} /> Dự án mới</button>
        </div>
        {creatingProject && <form className="tanooki-planner-form" onSubmit={event => { void createProject(event); }}>
          <h3>Tạo dự án</h3>
          <label>Tên dự án <input required maxLength={120} value={projectName} onChange={e => setProjectName(e.target.value)} placeholder="Ví dụ: Hoàn thiện VProject" /></label>
          <label>Mô tả (tùy chọn) <textarea maxLength={4000} rows={2} value={projectDescription} onChange={e => setProjectDescription(e.target.value)} placeholder="Mục tiêu của dự án" /></label>
          <label>Deadline (tùy chọn) <input type="date" value={projectDue} onChange={e => setProjectDue(e.target.value)} /></label>
          {formError && <p role="alert" className="tanooki-planner-form-error">{formError}</p>}
          <div className="tanooki-planner-form-actions"><button type="submit" className="tanooki-planner-primary" disabled={planner.saving}>Tạo dự án</button><button type="button" onClick={() => { setCreatingProject(false); clearFormError(); }} disabled={planner.saving}>Hủy</button></div>
        </form>}
        <div className="tanooki-planner-overview-tools">
          <span>{planner.projects.filter(p => p.status === 'active').length} dự án đang hoạt động</span>
          <label><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Hiện dự án lưu trữ</label>
        </div>
        {activeProjects.length === 0 ? <div className="tanooki-planner-empty">
          <ClipboardList size={38} aria-hidden="true" />
          <strong>{planner.projects.length ? 'Không có dự án đang hoạt động' : 'Chưa có dự án nào'}</strong>
          <p>Thêm dự án đầu tiên, đặt deadline và chia thành những công việc nhỏ.</p>
        </div> : <div className="tanooki-planner-project-grid">
          {activeProjects.map(project => {
            const tasks = planner.tasks.filter(task => task.project_id === project.id);
            const progress = getPlannerProgress(tasks);
            const deadline = getPlannerDeadlineLabel(project.due_date, progress.total > 0 && progress.done === progress.total, today);
            return <button type="button" key={project.id} onClick={() => openProject(project.id)} className="tanooki-planner-project-card">
              <span className="tanooki-planner-project-icon"><FolderKanban size={23} aria-hidden="true" /></span>
              <strong>{project.name}</strong>
              <p>{project.description || 'Nhấn để xem công việc và kế hoạch.'}</p>
              <ProgressSummary tasks={tasks} label="Tiến độ dự án" />
              <span className="tanooki-planner-project-card-foot"><span className={'tanooki-planner-deadline is-' + deadline.tone}><CalendarDays size={15} />{project.due_date ? prettyDate(project.due_date) + ' · ' + deadline.label : 'Chưa đặt deadline'}</span>
                {project.status === 'archived' ? <span>Đã lưu trữ</span> : <ChevronRight size={19} />}</span>
            </button>;
          })}
        </div>}
      </> : <>
        <button type="button" className="tanooki-planner-back" onClick={closeProject}><ArrowLeft size={18} /> Tất cả dự án</button>
        <div className="tanooki-planner-project-title">
          <div><h2>{selected.name}</h2><p>{selected.description || 'Chưa có mô tả dự án.'}</p>
            <span className="tanooki-planner-due"><CalendarDays size={16} />{prettyDate(selected.due_date)}</span></div>
          <div className="tanooki-planner-project-actions">
            <button type="button" disabled={planner.saving} onClick={beginProjectEdit}><Edit3 size={17} /> Sửa dự án</button>
            <button type="button" disabled={planner.saving} onClick={() => { void planner.updateProject(selected.id, { status: selected.status === 'active' ? 'archived' : 'active' }); }}>{selected.status === 'active' ? 'Lưu trữ' : 'Khôi phục'}</button>
            <button type="button" className="is-danger" disabled={planner.saving} onClick={() => { void removeProject(); }} aria-label={'Xóa dự án ' + selected.name}><Trash2 size={17} /></button>
          </div>
        </div>
        {projectEditing && <form className="tanooki-planner-form" onSubmit={event => { void saveProjectEdit(event); }}>
          <h3>Sửa thông tin dự án</h3>
          <label>Tên dự án <input required maxLength={120} value={projectName} onChange={e => setProjectName(e.target.value)} /></label>
          <label>Mô tả <textarea maxLength={4000} rows={2} value={projectDescription} onChange={e => setProjectDescription(e.target.value)} /></label>
          <label>Deadline <input type="date" value={projectDue} onChange={e => setProjectDue(e.target.value)} /></label>
          {formError && <p role="alert" className="tanooki-planner-form-error">{formError}</p>}
          <div className="tanooki-planner-form-actions"><button type="submit" disabled={planner.saving} className="tanooki-planner-primary">Lưu thay đổi</button><button type="button" onClick={() => setProjectEditing(false)} disabled={planner.saving}>Hủy</button></div>
        </form>}
        <div className="tanooki-planner-summary">
          <ProgressSummary tasks={projectTasks} label="Tiến độ hoàn thành" />
          <div><strong>{projectTasks.filter(t => t.status === 'doing').length}</strong><span>Đang thực hiện</span></div>
          <div><strong>{projectTasks.filter(t => t.status !== 'done' && t.due_date && t.due_date < today).length}</strong><span>Đã quá hạn</span></div>
        </div>
        <PlannerAIAssistant
          project={selected} tasks={projectTasks} busy={planner.saving}
          readonly={selected.status === 'archived'}
          onImport={planner.createTasks}
        />
        <div className="tanooki-planner-tasks-bar">
          <div><h3>Công việc <span>{projectTasks.length}</span></h3><p>Nhấn vào trạng thái để cập nhật tiến độ.</p></div>
          <button type="button" className="tanooki-planner-primary" disabled={selected.status === 'archived'} onClick={() => startTask()}><Plus size={17} /> Thêm việc</button>
        </div>
        {(creatingTask || editingTaskId) && <form className="tanooki-planner-form" onSubmit={event => { void saveTask(event); }}>
          <h3>{editingTaskId ? 'Chỉnh sửa công việc' : newTaskParentId ? 'Thêm nhánh con' : 'Thêm công việc mới'}</h3>
          {newTaskParentId && <p className="tanooki-planner-form-parent">Thuộc nhánh: {projectTasks.find(t => t.id === newTaskParentId)?.title ?? 'Dự án'}</p>}
          <label>Tên công việc <input required maxLength={160} value={taskDraft.title} onChange={e => setTaskDraft(v => ({ ...v, title: e.target.value }))} placeholder="Ví dụ: Hoàn thiện thiết kế nhân vật" /></label>
          <label>Mô tả (tùy chọn) <textarea rows={2} maxLength={4000} value={taskDraft.description} onChange={e => setTaskDraft(v => ({ ...v, description: e.target.value }))} /></label>
          <div className="tanooki-planner-form-grid">
            <label>Ngày bắt đầu <input type="date" value={taskDraft.start_date} max={taskDraft.due_date || undefined}
              onChange={e => { setTaskDraft(v => ({ ...v, start_date: e.target.value })); setFormError(null); }} /></label>
            <label>Deadline <input type="date" min={taskDraft.start_date || undefined} value={taskDraft.due_date} onChange={e => setTaskDraft(v => ({ ...v, due_date: e.target.value }))} /></label>
            <label>Độ ưu tiên <select value={taskDraft.priority} onChange={e => setTaskDraft(v => ({ ...v, priority: e.target.value as PlannerTaskPriority }))}>
              <option value="low">Thấp</option><option value="normal">Bình thường</option><option value="high">Cao</option>
            </select></label>
          </div>
          {editingTaskId && <PlannerTaskNotes taskId={editingTaskId} notes={notes} links={planner.links} guest={planner.guest}
            busy={planner.saving} readonly={selected.status === 'archived'}
            onLink={planner.linkNote} onUnlink={planner.unlinkNote} onOpenNote={onOpenNote} />}
          {!editingTaskId && <p className="tanooki-planner-notes-tip">Sau khi tạo công việc, chọn Sửa để gắn ghi chú có sẵn.</p>}
          {formError && <p role="alert" className="tanooki-planner-form-error">{formError}</p>}
          <div className="tanooki-planner-form-actions"><button type="submit" disabled={planner.saving} className="tanooki-planner-primary">{planner.saving ? 'Đang lưu…' : 'Lưu công việc'}</button><button type="button" disabled={planner.saving} onClick={cancelTask}>Hủy</button></div>
        </form>}
        <div className="tanooki-planner-tabs" role="group" aria-label="Kiểu hiển thị kế hoạch">
          <button type="button" aria-pressed={mode === 'list'} className={mode === 'list' ? 'is-active' : ''} onClick={() => setMode('list')}><LayoutList size={17} /> Danh sách</button>
          <button type="button" aria-pressed={mode === 'board'} className={mode === 'board' ? 'is-active' : ''} onClick={() => setMode('board')}><Columns3 size={17} /> Kanban</button>
          <button type="button" aria-pressed={mode === 'map'} className={mode === 'map' ? 'is-active' : ''} onClick={() => setMode('map')}><GitBranch size={17} /> Mind Map</button>
          <button type="button" aria-pressed={mode === 'calendar'} className={mode === 'calendar' ? 'is-active' : ''} onClick={() => setMode('calendar')}><CalendarDays size={17} /> Lịch</button>
          <button type="button" aria-pressed={mode === 'timeline'} className={mode === 'timeline' ? 'is-active' : ''} onClick={() => setMode('timeline')}><ChartGantt size={17} /> Timeline</button>
        </div>
        {mode === 'calendar' ? <PlannerCalendarView
          tasks={projectTasks} month={scheduleMonth} today={today} selectedDate={scheduleDate}
          readonly={planner.saving || selected.status === 'archived'}
          onSelectDate={selectScheduleDay} onPreviousMonth={() => shiftScheduleMonth(-1)}
          onNextMonth={() => shiftScheduleMonth(1)} onToday={scheduleToday}
          onEditTask={startEditTask} onAddTask={date => startTask(null,date)} onToggleDone={toggleTaskDone}
        /> : mode === 'timeline' ? <PlannerTimelineView
          tasks={projectTasks} month={scheduleMonth} today={today}
          readonly={planner.saving || selected.status === 'archived'}
          onPreviousMonth={() => shiftScheduleMonth(-1)} onNextMonth={() => shiftScheduleMonth(1)} onToday={scheduleToday}
          onEditTask={startEditTask} onAddTask={date => startTask(null,date)} onToggleDone={toggleTaskDone}
        /> : mode === 'map' ? <PlannerMindMap
          project={selected} tasks={projectTasks} busy={planner.saving || selected.status === 'archived'}
          onAddChild={parentId => startTask(parentId)}
          onEditTask={startEditTask}
          onMoveNode={(taskId,x,y) => { void planner.updateTask(taskId,{map_x:x,map_y:y}); }}
          onReparent={reparentMapTask}
        /> : !projectTasks.length ? (
          <div className="tanooki-planner-empty"><ClipboardList size={35} /><strong>Chưa có công việc</strong><p>Thêm các việc nhỏ để tự động tính tiến độ dự án.</p></div>
        ) : mode === 'list' ? (
          <div className="tanooki-planner-task-list">
            {projectTasks.map(task => <TaskCard key={task.id} task={task} busy={planner.saving || selected.status === 'archived'}
              onStatus={status => { void planner.changeTaskStatus(task.id, status); }} onEdit={() => startEditTask(task)} onDelete={() => { void removeTask(task); }} />)}
          </div>
        ) : <PlannerKanbanBoard
          tasks={projectTasks} busy={planner.saving || selected.status === 'archived'}
          onMove={moveKanbanTask} onEdit={startEditTask} onDelete={task => { void removeTask(task); }}
        />}

        {selected.status === 'archived' && <p role="status" className="tanooki-planner-archived-note">Dự án đã lưu trữ. Khôi phục dự án trước khi thêm hoặc sửa công việc.</p>}
      </>}
    </div>
  </div>;
}
