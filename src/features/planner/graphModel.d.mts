import type { PlannerTask, PlannerTaskStatus } from './types';
export const MAP_NODE_WIDTH: number;
export const MAP_NODE_HEIGHT: number;
export const MAP_ROOT_WIDTH: number;
export const MAP_STAGE_MARGIN: number;
export function clampMapCoordinate(value: number | null | undefined, fallback: number, bound?: number): number;
export function mayParentPlannerTask(tasks: PlannerTask[], taskId: string, newParentId: string | null): boolean;
export interface PlannerMapRect { x:number; y:number; width:number; height:number }
export interface PlannerMapNode extends PlannerMapRect { id:string; task: PlannerTask; parentId:string|null }
export interface PlannerMapLayout {
 nodes: PlannerMapNode[];
 edges: Array<{id:string; from:{x:number;y:number};to:{x:number;y:number}}>;
 root: PlannerMapRect; width:number;height:number;
}
export function getPlannerMapLayout(tasks: PlannerTask[]): PlannerMapLayout;
export function kanbanMovePatch(tasks: PlannerTask[], taskId: string, nextStatus: PlannerTaskStatus): {status:PlannerTaskStatus;sort_order:number}|null;
