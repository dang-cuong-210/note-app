import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { PlannerProject, PlannerProjectInput, PlannerTask, PlannerTaskInput, PlannerTaskStatus } from './types';

const GUEST_PLANNER_KEY = 'tanooki:planner:guest:v1';

function readGuestPlanner(): { projects: PlannerProject[]; tasks: PlannerTask[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(GUEST_PLANNER_KEY) || '{}');
    return {
      projects: Array.isArray(saved.projects) ? saved.projects.filter((p: PlannerProject) => p?.id && p?.name) : [],
      tasks: Array.isArray(saved.tasks) ? saved.tasks.filter((t: PlannerTask) => t?.id && t?.project_id && t?.title) : [],
    };
  } catch {
    return { projects: [], tasks: [] };
  }
}
function toMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Không thể lưu dữ liệu kế hoạch. Vui lòng kiểm tra kết nối.';
}

export function usePlannerData(userId: string | null) {
  const guest = !userId;
  const [projects, setProjects] = useState<PlannerProject[]>([]);
  const [tasks, setTasks] = useState<PlannerTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mutationBusy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (guest) {
      const state = readGuestPlanner();
      setProjects(state.projects);
      setTasks(state.tasks);
      setLoading(false);
      return;
    }
    try {
      const [projectResult, taskResult] = await Promise.all([
        supabase.from('planner_projects').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
        supabase.from('planner_tasks').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      ]);
      if (projectResult.error) throw projectResult.error;
      if (taskResult.error) throw taskResult.error;
      if (mounted.current) {
        setProjects(projectResult.data as PlannerProject[]);
        setTasks(taskResult.data as PlannerTask[]);
      }
    } catch (cause) {
      if (mounted.current) setError(toMessage(cause));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [guest, userId]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!guest || loading) return;
    try {
      localStorage.setItem(GUEST_PLANNER_KEY, JSON.stringify({ projects, tasks }));
    } catch { setError('Bộ nhớ thiết bị đã đầy. Không thể lưu Planner trong Chế độ khách.'); }
  }, [guest, loading, projects, tasks]);

  const mutate = useCallback(async (operation: () => Promise<void>): Promise<boolean> => {
    if (mutationBusy.current) return false;
    mutationBusy.current = true;
    setSaving(true);
    setError(null);
    try {
      await operation();
      return true;
    } catch (cause) {
      setError(toMessage(cause));
      return false;
    } finally {
      mutationBusy.current = false;
      setSaving(false);
    }
  }, []);

  const createProject = async (input: PlannerProjectInput): Promise<string | null> => {
    const id = crypto.randomUUID();
    const time = new Date().toISOString();
    const row: PlannerProject = {
      id, user_id: userId ?? 'tanooki-guest', name: input.name.trim(),
      description: input.description.trim(), due_date: input.due_date || null,
      status: 'active', created_at: time, updated_at: time,
    };
    const ok = await mutate(async () => {
      if (userId) {
        const { data, error: saveError } = await supabase.from('planner_projects').insert(row).select('*').single();
        if (saveError) throw saveError;
        setProjects(current => [data as PlannerProject, ...current]);
      } else setProjects(current => [row, ...current]);
    });
    return ok ? id : null;
  };

  const updateProject = (id: string, patch: Partial<Pick<PlannerProject, 'name' | 'description' | 'due_date' | 'status'>>) => mutate(async () => {
    if (userId) {
      const { data, error: saveError } = await supabase.from('planner_projects')
        .update(patch).eq('id', id).eq('user_id', userId).select('*').single();
      if (saveError) throw saveError;
      setProjects(current => current.map(p => p.id === id ? data as PlannerProject : p));
    } else setProjects(current => current.map(p => p.id === id ? { ...p, ...patch, updated_at: new Date().toISOString() } : p));
  });

  const deleteProject = (id: string) => mutate(async () => {
    if (userId) {
      const { error: saveError } = await supabase.from('planner_projects').delete().eq('id', id).eq('user_id', userId);
      if (saveError) throw saveError;
    }
    setProjects(current => current.filter(p => p.id !== id));
    setTasks(current => current.filter(t => t.project_id !== id));
  });

  const createTask = async (input: PlannerTaskInput): Promise<boolean> => {
    const id = crypto.randomUUID();
    const time = new Date().toISOString();
    const row: PlannerTask = {
      id, user_id: userId ?? 'tanooki-guest', project_id: input.project_id,
      title: input.title.trim(), description: input.description.trim(),
      start_date: input.start_date || null, due_date: input.due_date || null, status: 'todo', priority: input.priority,
      sort_order: tasks.filter(t => t.project_id === input.project_id).length,
      parent_task_id: input.parent_task_id ?? null, map_x: null, map_y: null,
      created_at: time, updated_at: time,
    };
    return mutate(async () => {
      if (userId) {
        const { data, error: saveError } = await supabase.from('planner_tasks').insert(row).select('*').single();
        if (saveError) throw saveError;
        setTasks(current => [...current, data as PlannerTask]);
      } else setTasks(current => [...current, row]);
    });
  };

  const updateTask = (id: string, patch: Partial<Pick<PlannerTask, 'title' | 'description' | 'start_date' | 'due_date' | 'priority' | 'status' | 'sort_order' | 'parent_task_id' | 'map_x' | 'map_y'>>) => mutate(async () => {
    if (userId) {
      const { data, error: saveError } = await supabase.from('planner_tasks')
        .update(patch).eq('id', id).eq('user_id', userId).select('*').single();
      if (saveError) throw saveError;
      setTasks(current => current.map(t => t.id === id ? data as PlannerTask : t));
    } else setTasks(current => current.map(t => t.id === id ? { ...t, ...patch, updated_at: new Date().toISOString() } : t));
  });

  const deleteTask = (id: string) => mutate(async () => {
    if (userId) {
      const { error: saveError } = await supabase.from('planner_tasks').delete().eq('id', id).eq('user_id', userId);
      if (saveError) throw saveError;
    }
    setTasks(current => current.filter(t => t.id !== id).map(t => t.parent_task_id === id ? { ...t, parent_task_id: null } : t));
  });

  const changeTaskStatus = (id: string, status: PlannerTaskStatus) => updateTask(id, { status });

  return {
    projects, tasks, loading, saving, error, guest,
    refresh, createProject, updateProject, deleteProject,
    createTask, updateTask, deleteTask, changeTaskStatus,
  };
}
