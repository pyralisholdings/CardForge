import 'server-only';

import { AccountToolAccessError } from '@/features/account/server';
import type { ContributorScope } from '@/features/contributor-access/server';

import { getMcpStudioAccess, getMcpStudioReadAccess, type McpStudioAccess } from './mcpStudioAccess';

/**
 * Contributor plugin access. CardForge has three enforced identities: creator, Contributor and
 * Owner. The Owner endpoint fails closed for non-Owners; this endpoint fails closed for any
 * account that is not an active Contributor, so the Contributor plugin can never be used as a
 * second creator grant or as a back door into Owner operations.
 */
export interface McpContributorAccess extends McpStudioAccess {
  isContributor: true;
}

const requireContributor = (access: McpStudioAccess): McpContributorAccess => {
  if (!access.isContributor) {
    throw new AccountToolAccessError(
      'CardForge Contributor access is required for this plugin.',
      403,
    );
  }
  return { ...access, isContributor: true };
};

/** OAuth/account/profile inspection without the mutation enrollment path. */
export const getMcpContributorReadAccess = async (): Promise<McpContributorAccess> =>
  requireContributor(await getMcpStudioReadAccess());

/** Mutation enrollment path for Contributor writes. */
export const getMcpContributorAccess = async (): Promise<McpContributorAccess> =>
  requireContributor(await getMcpStudioAccess());

/** Scope assertion for a Contributor action that needs more than active status. */
export const requireContributorScope = (
  access: McpContributorAccess,
  scope: ContributorScope,
): void => {
  if (!access.scopes.includes(scope)) {
    throw new AccountToolAccessError(
      `CardForge Contributor scope "${scope}" is required for this action.`,
      403,
    );
  }
};
