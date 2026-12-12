// Tanooki MCP — Phase 1 read-only integration for ChatGPT and CONE.
// Protected with Supabase Auth OAuth 2.1. This function must NEVER use service_role
// for user-facing tool calls. All records are filtered by auth.uid() through RLS.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { pipeline } from "npm:@supabase/middleware@1";
import { withOAuthProtectedResource, withSupabase } from "npm:@supabase/server@1";
import { McpServer } from "npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js";
import { z } from "npm:zod@4.1.13";

type UserClient = {
  auth: { getUser: () => Promise<{data:{user:{id:string}|null};error:unknown}> };
  from: (table:string) => any;
};

const toolResult = (value:unknown) => ({content:[{type:"text" as const,text:JSON.stringify(value)}]});
const toolError = (message:string) => ({isError:true,content:[{type:"text" as const,text:message}]});

function createMcpServer(db:UserClient,userId:string) {
  const server = new McpServer({name:"tanooki-planner",version:"0.1.0"});

  server.registerTool("list_planner_projects",{
    title:"Danh sách dự án Tanooki",
    description:"Read the signed-in user's Tanooki Planner projects and their deadlines. Never reads other accounts.",
    inputSchema:{include_archived:z.boolean().optional()}
  },async ({include_archived})=>{
    let query=db.from("planner_projects")
      .select("id,name,description,due_date,status,updated_at")
      .eq("user_id",userId).order("updated_at",{ascending:false}).limit(100);
    if(!include_archived) query=query.eq("status","active");
    const {data,error}=await query;
    return error?toolError("Không thể tải dự án."):toolResult({projects:data??[]});
  });

  server.registerTool("list_planner_tasks",{
    title:"Công việc dự án Tanooki",
    description:"Read the signed-in user's tasks in one Planner project: status, priority, dates and Mind Map relations.",
    inputSchema:{project_id:z.string().uuid(),include_done:z.boolean().optional()}
  },async ({project_id,include_done})=>{
    const project=await db.from("planner_projects").select("id,name")
      .eq("id",project_id).eq("user_id",userId).maybeSingle();
    if(project.error || !project.data)return toolError("Không tìm thấy dự án hoặc không có quyền truy cập.");
    let query=db.from("planner_tasks")
      .select("id,project_id,title,description,status,priority,start_date,due_date,parent_task_id,sort_order")
      .eq("project_id",project_id).eq("user_id",userId).order("sort_order",{ascending:true}).limit(200);
    if(!include_done)query=query.neq("status","done");
    const {data,error}=await query;
    return error?toolError("Không thể tải công việc."):toolResult({project:project.data,tasks:data??[]});
  });

  server.registerTool("get_planner_progress",{
    title:"Tiến độ dự án Tanooki",
    description:"Summarize completed, in-progress and overdue tasks for an authorized Planner project; no mutation.",
    inputSchema:{project_id:z.string().uuid()}
  },async ({project_id})=>{
    const project=await db.from("planner_projects").select("id,name,due_date")
      .eq("id",project_id).eq("user_id",userId).maybeSingle();
    if(project.error || !project.data)return toolError("Không tìm thấy dự án hoặc không có quyền truy cập.");
    const {data,error}=await db.from("planner_tasks")
      .select("status,due_date").eq("project_id",project_id).eq("user_id",userId).limit(2000);
    if(error)return toolError("Không thể tải tiến độ.");
    const rows=data??[];
    const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const done=rows.filter((task:{status:string})=>task.status==="done").length;
    const doing=rows.filter((task:{status:string})=>task.status==="doing").length;
    const overdue=rows.filter((task:{status:string;due_date:string|null})=>task.status!=="done"&&task.due_date&&task.due_date<today).length;
    return toolResult({project:project.data,summary:{total:rows.length,done,doing,overdue,progress_percent:rows.length?Math.round(done/rows.length*100):0}});
  });
  return server;
}

// OAuth middleware answers discovery/challenges and verifies the user's Supabase
// JWT. It passes an RLS-scoped client. No Supabase API secret is present in tools.
Deno.serve(pipeline(
  [withOAuthProtectedResource(),withSupabase({auth:"user"})],
  async (request,{supabase})=>{
    if(request.method!=="POST") {
      return new Response("Method not allowed",{status:405,headers:{"Allow":"POST"}});
    }
    const {data,error}=await supabase.auth.getUser();
    if(error || !data.user)return new Response("Unauthorized",{status:401});
    const mcp=createMcpServer(supabase as unknown as UserClient,data.user.id);
    const transport=new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator:undefined
    });
    await mcp.connect(transport);
    try {return await transport.handleRequest(request);}
    finally {await transport.close();await mcp.close();}
  }
));
