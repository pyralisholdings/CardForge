export {
  discardBrowserWorkspaceRecovery,
  getBrowserWorkspaceRecoveryState,
  restoreBrowserWorkspaceRecovery,
  type BrowserWorkspaceRecoverySource,
  type BrowserWorkspaceRecoveryState,
} from '../persistence/projectPersistenceScope';
export {
  BROWSER_WORKSPACE_RECORD_VERSION,
  BrowserWorkspaceConflictError,
  parseBrowserWorkspaceRecord,
  serializeBrowserWorkspaceRecord,
} from '../persistence/workspaceRevision';
export type {
  BrowserWorkspaceRecord,
  ParsedBrowserWorkspaceRecord,
} from '../persistence/workspaceRevision';
export { adoptGuestWorkspaceForAccount } from '../persistence/guestWorkspaceAdoption';
export {
  BROWSER_WORKSPACE_REMOTE_CHANGE_EVENT,
  captureProjectWorkspaceReturnGuard,
  isProjectWorkspaceReturnGuardValid,
  isProjectWorkspaceReturnCurrent,
  PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT,
  createProjectPersistenceScope,
  createScopedProjectStorage,
  getProjectPersistenceScope,
  getScopedProjectStorageNamespace,
  LEGACY_PROJECT_ASSETS_NAMESPACE,
  LEGACY_PROJECT_WORKSPACE_NAMESPACE,
  setProjectPersistenceScope,
} from '../persistence/projectPersistenceScope';
export type { ProjectPersistenceScope, ProjectWorkspaceReturnGuard } from '../persistence/projectPersistenceScope';
