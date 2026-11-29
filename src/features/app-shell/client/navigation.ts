export {
  createDeskReturnHref,
  createContextualStudioHref,
  createLibraryReturnHref,
  createStudioHref,
  normalizeStudioReturnTo,
  resolveStudioReturnTarget,
  type StudioReturnTarget,
} from '../lib/studioNavigation';
export { libraryReturnMatchesScope, readSurfaceReturnContext, storeSurfaceReturnContext } from '../lib/surfaceReturnContext';
export type { DeskSurfaceReturnContext, LibrarySurfaceReturnContext, SurfaceReturnContext } from '../lib/surfaceReturnContext';
