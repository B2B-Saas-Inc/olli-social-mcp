import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { readImageFile } from '../image-file.js'

/** The settings keys that PATCH /v1/workspaces/:id permits. */
const workspaceSettings = z
  .object({
    ai_instructions: z.string().optional().describe('Company instructions the AI follows when writing content'),
    brand_voice: z.string().optional().describe('Brand voice guidelines for the AI assistant'),
    common_misspellings: z
      .array(z.object({ wrong: z.string(), correct: z.string() }).strict())
      .optional()
      .describe('Misspellings and their corrections'),
    brand_block_list: z.array(z.string()).optional().describe('Words or phrases the AI must never use'),
  })
  .strict()

export function registerWorkspaceTools(server: McpServer, client: OlliClient) {
  server.tool(
    'list_workspaces',
    'List all workspaces the authenticated user belongs to. Supports pagination.',
    {
      page: z.number().optional().describe('Page number (default: 1)'),
      per_page: z.number().optional().describe('Results per page (default: 25, max: 100)'),
    },
    async ({ page, per_page }) => {
      const params = new URLSearchParams()
      if (page !== undefined) params.set('page', String(page))
      if (per_page !== undefined) params.set('per_page', String(Math.min(per_page, 100)))
      const qs = params.size ? `?${params}` : ''
      const data = await client.get(`/workspaces${qs}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'get_workspace',
    'Get details of a workspace including subscription and settings',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.get(`/workspaces/${workspace_id}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  // registerTool with a strict schema: the API drops parameters it does not
  // permit and still answers 200, so an unknown argument has to fail here.
  server.registerTool(
    'update_workspace',
    {
      description:
        'Update a workspace profile (name, description, domain, industry, company size, time zone) and its AI writing settings. To change the logo, use upload_workspace_logo. Requires workspace admin, a plan with API access, and a current subscription.',
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          name: z.string().optional().describe('Workspace name (2-100 characters)'),
          description: z.string().optional(),
          domain: z
            .string()
            .optional()
            .describe(
              'Workspace domain, e.g. example.com. Changing it clears domain verification; verify it again with create_domain_verification.',
            ),
          industry: z.string().optional(),
          company_size: z.string().optional(),
          time_zone: z
            .string()
            .optional()
            .describe(
              'IANA time zone name, e.g. Europe/London. Posting windows, goal weeks and streaks follow it. An unknown name is refused.',
            ),
          settings: workspaceSettings
            .optional()
            .describe(
              'AI writing settings. Only the keys you send change; the others stay stored. A list replaces the stored list, so to add or remove an item, read it with get_workspace and send the whole list. Send an empty string or empty array to clear that key.',
            ),
        })
        .strict(),
    },
    async ({ workspace_id, ...params }) => {
      const data = await client.patch(`/workspaces/${workspace_id}`, { workspace: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  // The logo goes in its own multipart request: multipart cannot express the
  // empty lists that clear a setting, so it is not part of update_workspace.
  server.registerTool(
    'upload_workspace_logo',
    {
      description:
        'Set or replace the workspace logo with an image file on this computer: PNG, JPEG, GIF or WebP, up to 5 MB. Anyone with the logo URL can view it. Requires workspace admin, a plan with API access, and a current subscription.',
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          file_path: z.string().describe('Absolute path of the image file'),
        })
        .strict(),
    },
    async ({ workspace_id, file_path }) => {
      const { bytes, type, extension } = await readImageFile(file_path)
      const form = new FormData()
      form.append('workspace[logo_attachment]', new Blob([bytes], { type }), `logo.${extension}`)
      const data = await client.patchForm(`/workspaces/${workspace_id}`, form)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'list_memberships',
    'List members of a workspace. Supports pagination.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      status: z.enum(['active', 'inactive', 'pending']).optional(),
      role: z.enum(['admin', 'member', 'influencer', 'vip']).optional(),
      page: z.number().optional().describe('Page number (default: 1)'),
      per_page: z.number().optional().describe('Results per page (default: 25, max: 100)'),
    },
    async ({ workspace_id, page, per_page, ...filters }) => {
      const params = new URLSearchParams()
      if (filters.status) params.set('status', filters.status)
      if (filters.role) params.set('role', filters.role)
      if (page !== undefined) params.set('page', String(page))
      if (per_page !== undefined) params.set('per_page', String(Math.min(per_page, 100)))
      const qs = params.size ? `?${params}` : ''
      const data = await client.get(`/workspaces/${workspace_id}/memberships${qs}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'update_membership',
    'Update a workspace membership role or status',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Membership UUID'),
      role: z.enum(['admin', 'member', 'influencer', 'vip']).optional(),
      status: z.enum(['active', 'inactive']).optional(),
    },
    async ({ workspace_id, id, ...params }) => {
      const data = await client.patch(`/workspaces/${workspace_id}/memberships/${id}`, { membership: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'remove_membership',
    'Remove a member from a workspace',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Membership UUID'),
    },
    async ({ workspace_id, id }) => {
      await client.delete(`/workspaces/${workspace_id}/memberships/${id}`)
      return { content: [{ type: 'text', text: 'Member removed.' }] }
    },
  )

  server.tool(
    'list_invitations',
    'List pending invitations for a workspace. Supports pagination.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      page: z.number().optional().describe('Page number (default: 1)'),
      per_page: z.number().optional().describe('Results per page (default: 25, max: 100)'),
    },
    async ({ workspace_id, page, per_page }) => {
      const params = new URLSearchParams()
      if (page !== undefined) params.set('page', String(page))
      if (per_page !== undefined) params.set('per_page', String(Math.min(per_page, 100)))
      const qs = params.size ? `?${params}` : ''
      const data = await client.get(`/workspaces/${workspace_id}/invitations${qs}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'create_invitation',
    'Invite one person to the workspace by email. Olli emails them a link; they become a member, and join the teams named in team_ids, when they accept. To invite several people, use invite_members. Requires workspace admin.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      email: z.string().email().describe('Email address to invite'),
      role: z.enum(['admin', 'member', 'influencer', 'vip']).default('member'),
      team_ids: z.array(z.string()).optional().describe('Team UUIDs (from list_teams) the person joins on accepting'),
    },
    async ({ workspace_id, ...params }) => {
      const data = await client.post(`/workspaces/${workspace_id}/invitations`, { invitation: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'delete_invitation',
    'Revoke a pending invitation',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Invitation UUID'),
    },
    async ({ workspace_id, id }) => {
      await client.delete(`/workspaces/${workspace_id}/invitations/${id}`)
      return { content: [{ type: 'text', text: 'Invitation revoked.' }] }
    },
  )

  server.tool(
    'get_feature_flags',
    'Get enabled feature flags for a workspace',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.get(`/workspaces/${workspace_id}/feature_flags`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'get_plan_features',
    'Get features available on the workspace current plan',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.get(`/workspaces/${workspace_id}/plan_features`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  // -- Domain Verification --

  // The API verifies the workspace's stored domain and ignores any other, so
  // this takes no domain. Strict, so that passing one fails instead.
  server.registerTool(
    'create_domain_verification',
    {
      description:
        "Get the DNS TXT record value that verifies the workspace's domain. Set the domain first with update_workspace, add the record, then call verify_domain.",
      inputSchema: z.object({ workspace_id: z.string().describe('Workspace slug or UUID') }).strict(),
    },
    async ({ workspace_id }) => {
      const data = await client.post(`/workspaces/${workspace_id}/domain_verification`, {})
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'get_domain_verification',
    'Check domain verification status',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.get(
        `/workspaces/${workspace_id}/domain_verification`,
      )
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'verify_domain',
    'Check the DNS TXT record and mark the domain verified (after create_domain_verification)',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.post(
        `/workspaces/${workspace_id}/domain_verification/verify`,
        {},
      )
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  // -- Onboarding --

  server.tool(
    'get_onboarding_status',
    'View onboarding progress and completion status for a workspace',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.get(
        `/workspaces/${workspace_id}/onboarding`,
      )
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'get_checklist',
    'Get the onboarding checklist with completion status for each item',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
    },
    async ({ workspace_id }) => {
      const data = await client.get(
        `/workspaces/${workspace_id}/checklist`,
      )
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )
}
