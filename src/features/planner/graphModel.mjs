/** Pure graph model. Both the Mind Map and Kanban edit the same planner_tasks rows. */
export const MAP_NODE_WIDTH = 194;
export const MAP_NODE_HEIGHT = 74;
export const MAP_ROOT_WIDTH = 204;
export const MAP_STAGE_MARGIN = 86;

export function clampMapCoordinate(value, fallback, bound = 4000) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return fallback;
  return Math.max(0, Math.min(bound, Math.round(Number(value))));
}

export function mayParentPlannerTask(tasks, taskId, newParentId) {
  if (!newParentId) return true;
  if (taskId === newParentId) return false;
  const byId = new Map(tasks.map(task => [task.id, task]));
  const source = byId.get(taskId);
  const parent = byId.get(newParentId);
  if (!source || !parent || source.project_id !== parent.project_id || source.user_id !== parent.user_id) return false;
  const visited = new Set();
  let current = parent;
  while (current && !visited.has(current.id)) {
    if (current.id === taskId) return false;
    visited.add(current.id);
    current = current.parent_task_id ? byId.get(current.parent_task_id) : null;
  }
  return !current;
}

export function getPlannerMapLayout(tasks) {
  const sorted = [...tasks].sort((a,b) => a.sort_order - b.sort_order ||
    a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const index = new Map(sorted.map(task => [task.id,task]));
  const children = new Map();
  for (const task of sorted) {
    const parent = task.parent_task_id && index.has(task.parent_task_id) && task.parent_task_id !== task.id
      ? task.parent_task_id : null;
    const siblings = children.get(parent) ?? [];
    siblings.push(task);
    children.set(parent, siblings);
  }
  let row = 0;
  const positions = new Map();
  const visited = new Set();
  let highestDepth = 0;
  function walk(task, depth) {
    if (visited.has(task.id)) return null;
    visited.add(task.id);
    highestDepth = Math.max(highestDepth, depth);
    const subtree = (children.get(task.id) ?? []).map(child => walk(child,depth+1)).filter(v=>v !== null);
    let y;
    if (subtree.length) y = (subtree[0] + subtree[subtree.length-1])/2;
    else { y = 95 + row*125; row++; }
    const fallbackX = 385 + (depth-1)*252;
    const x = clampMapCoordinate(task.map_x, fallbackX);
    const posY = clampMapCoordinate(task.map_y, y);
    positions.set(task.id,{ id:task.id,task,x,y:posY,width:MAP_NODE_WIDTH,height:MAP_NODE_HEIGHT,
      parentId:task.parent_task_id && index.has(task.parent_task_id) ? task.parent_task_id:null });
    return posY;
  }
  for (const task of children.get(null)??[]) walk(task,1);
  // Incomplete or corrupt guest data should not make nodes disappear.
  for (const task of sorted) if(!visited.has(task.id)) walk(task,1);
  const nodes = sorted.map(task => positions.get(task.id)).filter(Boolean);
  const maxX = Math.max(0,...nodes.map(node=>node.x + MAP_NODE_WIDTH));
  const maxY = Math.max(0,...nodes.map(node=>node.y + MAP_NODE_HEIGHT));
  const width = Math.max(920, maxX + MAP_STAGE_MARGIN, 430+highestDepth*252);
  const height = Math.max(530, maxY + 90);
  const rootY = nodes.length ? Math.max(90, Math.min(height-150,(Math.min(...nodes.map(n=>n.y))+Math.max(...nodes.map(n=>n.y)))/2)) : 225;
  const root = {x:70,y:rootY,width:MAP_ROOT_WIDTH,height:MAP_NODE_HEIGHT};
  const edges = nodes.map(node=>{
    const parent = node.parentId ? positions.get(node.parentId) : null;
    const from = parent ?? root;
    return {
      from: {x:from.x+from.width,y:from.y+from.height/2},
      to: {x:node.x,y:node.y+node.height/2},
      id:node.id,
    };
  });
  return {nodes,edges,root,width,height};
}

/** Preserve order after moving to a different Kanban column. */
export function kanbanMovePatch(tasks, taskId, nextStatus) {
  const source = tasks.find(task => task.id === taskId);
  if (!source || !['todo','doing','done'].includes(nextStatus) || source.status === nextStatus) return null;
  const destination = tasks.filter(task=>task.status === nextStatus);
  const maxOrder = destination.reduce((max,t)=>Math.max(max,t.sort_order), -1);
  return {status:nextStatus,sort_order:maxOrder+1};
}
