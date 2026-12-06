import { createMcpHandler } from 'mcp-handler';
import { fromJsonSchema } from '@modelcontextprotocol/server';

import { getPublishedRegistryRows } from '@/features/pipeline/server';
import { observeMcpToolExecution } from '@/features/mcp-usage/server';
import {
  consumeRateLimit,
  RateLimitExceededError,
} from '@/infrastructure/security/abuseProtection';

import { pipelineInputSchema } from './mcpToolInputSchemas';
import { pipelineHandoffOutputSchema } from './mcpToolOutputSchemas';
import type { StudioAgentAccess } from './studioAgentAccess';
import { submitTemplateWorkingDocumentToPipeline } from './templateWorkingDocuments';

type RegistrationCallback = Parameters<typeof createMcpHandler>[0];
type McpRegistrationServer = Parameters<RegistrationCallback>[0];
type ToolErrorResult = {
  isError: boolean;
  content: Array<{ type: 'text'; text: string }>;
};

/**
 * The two tools that hand creator work into the Contributor Pipeline.
 *
 * They are Contributor capability, but they act on a private Studio document, so the definition
 * lives once here and is registered by both endpoints while the Creator plugin still carries
 * Contributor families. When the Contributor plugin proves parity, Studio stops registering this
 * module; the tool definitions do not change and no capability is duplicated.
 */
export const registerContributorHandoffTools = ({
  server,
  publicOrigin,
  getAccess,
  toolError,
}: {
  server: McpRegistrationServer;
  publicOrigin: string;
  getAccess: () => Promise<StudioAgentAccess>;
  toolError: (error: unknown) => ToolErrorResult;
}) => {
  const absoluteUrl = (path: string) => `${publicOrigin}${path}`;

  const runObserved = async <Result>({
    toolName,
    input,
    execute,
  }: {
    toolName: string;
    input: unknown;
    execute: (access: StudioAgentAccess) => Promise<Result>;
  }): Promise<Result | ToolErrorResult> => {
    try {
      const access = await getAccess();
      return await observeMcpToolExecution({
        ownerUserId: access.user.id,
        toolName,
        input,
        execute: async () => execute(access),
      });
    } catch (error) {
      return toolError(error);
    }
  };

  server.registerTool(
    'continue_template_in_pipeline',
    {
      title: 'Continue a Template in Forge Review',
      description: 'Create a Contributor Pipeline draft from a private Studio Template. For a reviewed revision, pass the exact revisionBase from get_contributor_review_feedback to continue its lineage. This does not publish.',
      inputSchema: pipelineInputSchema,
      outputSchema: pipelineHandoffOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ documentId, templateId, managedRasterSelection, revisionBase }) => runObserved({
      toolName: 'continue_template_in_pipeline',
      input: { documentId, templateId, managedRasterSelection, revisionBase },
      execute: async (access) => {
        const rateLimit = await consumeRateLimit({
          action: 'template-pipeline-draft',
          identity: access.user.id,
          limit: 60,
          windowSeconds: 3600,
        });
        if (!rateLimit.allowed) throw new RateLimitExceededError(
          'Too many Pipeline handoffs.',
          rateLimit.retryAfterSeconds,
          { resource: 'template_pipeline_handoffs', maximum: 60, unit: 'attempts_per_hour' },
        );
        const result = await submitTemplateWorkingDocumentToPipeline({
          access,
          documentId,
          templateId,
          managedRasterSelection,
          revisionBase,
        });
        return {
          content: [{
            type: 'text' as const,
            text: 'The Template is now a Pipeline draft. Open Forge Review to complete its metadata; nothing was invented or published.',
          }],
          structuredContent: {
            draftId: result.draft.id,
            openInPipelineUrl: absoluteUrl(result.openInPipelineUrl),
          },
        };
      },
    }),
  );

  server.registerTool(
    'discover_pipeline_previews',
    {
      title: 'Find exact published Pipeline preview identities',
      outputSchema: fromJsonSchema({ type: 'object', properties: { items: { type: 'array', items: { type: 'object', additionalProperties: true } } }, required: ['items'], additionalProperties: false }),
      description: 'Current accessible publications only, using native scoped catalog discovery. Returns immutable submission/lineage and current publication metadata, never name-based source substitution.',
      inputSchema: fromJsonSchema<{ query?: string; limit?: number }>({ type: 'object', additionalProperties: false, properties: { query: { type: 'string', maxLength: 200 }, limit: { type: 'integer', minimum: 1, maximum: 50 } } }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async input => runObserved({
      toolName: 'discover_pipeline_previews',
      input,
      execute: async (access) => {
      const rows = await getPublishedRegistryRows(access.entitlement.accessMode);
      const items = rows
        .filter(row => row.contributor_submission_id
          && row.lineage_id
          && row.name.toLowerCase().includes((input.query ?? '').toLowerCase()))
        .slice(0, input.limit ?? 20)
        .map(row => ({
          name: row.name,
          assetType: row.asset_type,
          publicationUpdatedAt: row.updated_at,
          source: {
            kind: 'pipeline',
            assetId: row.asset_id,
            submissionId: row.contributor_submission_id,
            lineageId: row.lineage_id,
            selection: 'current',
          },
        }));
      return {
        content: [{ type: 'text' as const, text: `Found ${items.length} exact accessible publications.` }],
        structuredContent: { items },
      };
      },
    }),
  );
};
