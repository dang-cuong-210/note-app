# Tanooki MCP / ChatGPT Plugin — Foundation

## Objective

Use ChatGPT (and CONE) as the conversation interface, while Tanooki keeps
its existing UI, Supabase data, and user permissions. Existing Tanooki PWA,
Notes, Planner, and Habit Tracker remain untouched.

## Phase 1 source in this branch

- `supabase/functions/tanooki-mcp/index.ts`: an **unpublished** MCP endpoint.
- Tools (read-only): `list_planner_projects`, `list_planner_tasks`,
  `get_planner_progress`.
- Each tool is invoked with an authenticated Supabase user-scoped client and
  explicit `user_id` / `project_id` filters; existing Planner RLS applies.
- No service role secret, delete operations, credential export or calls to an
  external AI provider.
- Guest Mode is intentionally excluded because it only exists in device
  localStorage, not in Supabase.

## Why this is NOT a connected ChatGPT plugin yet

The Sites MCP hosting integration is unavailable in this session. Source code
can be prepared and reviewed here, but this branch does not provision the
canonical Sites App/plugin. Do not call it installed, connected, or functional
against personal Tanooki data.

Supabase's OAuth 2.1 authorization-server feature must first be enabled and
configured **in the correct Tanooki project**. A Tanooki consent page must
show the OAuth client, requested access, approve/deny buttons, and route the
user through Supabase Auth's authorization APIs. Existing users' passwords
must never be given to an MCP tool. Enable dynamic client registration only
after reviewing its exposure and redirect rules.

**Critical:** OAuth access tokens may access any table that the current
account has permission to access via Supabase Data API, regardless of the
OAuth UI's displayed `openid`/`email`/`profile` scopes. Before enabling
third-party clients, review RLS for all Notes, Habits, attachments and Planner
tables, and add client-specific allowlists where appropriate. Never rely on
OAuth scopes alone to restrict database access.

Deployment remains blocked until:
1. OAuth authorization and consent are configured, including revoke access.
2. MCP server integration is tested end-to-end with a **separate QA account**.
3. Authless POST/GET requests return a proper OAuth discovery challenge and
   cannot list projects or tasks.
4. User A cannot read user B's projects/tasks (including forged IDs).
5. ChatGPT can discover all three tools and finish an OAuth PKCE flow.
6. The final release is reviewed and intentionally published as the owner's
   private plugin; install/connect only through the authenticated ChatGPT UI.

## Future tools after read-only works

- Planner write tools to create projects, add tasks, update statuses and
  construct Mind Map parent relationships (per-write confirmation in ChatGPT).
- Notes search/create, then Habit Tracker read, with separate permission reviews.
- Explicit confirmation before destructive operations; no generic SQL tool.
- Rate limiting, audit trail and record limits.

## Hosting/setup notes

If installing into the existing Supabase Edge Functions infrastructure, reuse
`tanooki-mcp` rather than creating a second database, and configure the
runtime's JWT setting according to the authentication middleware's documented
requirements. `verify_jwt=false` is *only* acceptable when the middleware
verifies and rejects requests before the MCP handler runs. This is **not**
authorization to deploy unauthenticated code.

References:
- https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication
- https://supabase.com/docs/guides/auth/oauth-server/token-security
- https://supabase.com/docs/guides/auth/oauth-server/getting-started
- https://developers.openai.com/api/docs/guides/custom-mcp-server
