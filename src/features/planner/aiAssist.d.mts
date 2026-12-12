import type {PlannerProject,PlannerTask,PlannerTaskInput} from './types';
export function buildPlannerAIPrompt(project:PlannerProject,tasks:PlannerTask[]):string;
export function parsePlannerAIResponse(text:string,projectId:string):{tasks:PlannerTaskInput[];error:string|null};
