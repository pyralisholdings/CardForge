/**
 * Guest work follows the person into their account on sign-in, on every device,
 * not only the first time. Merging is append-only: an entry already present in the
 * account keeps the account's version, and everything else in the account
 * workspace, including its settings, is left exactly as it was.
 */
const COLLECTIONS = ['cardSets', 'storedCards', 'userTemplates'] as const;
type CollectionKey = typeof COLLECTIONS[number];

export interface GuestWorkspaceMergeCounts {
  sets: number;
  cards: number;
  templates: number;
}

export interface GuestWorkspaceMergeResult {
  state: Record<string, unknown>;
  adopted: GuestWorkspaceMergeCounts;
  kept: GuestWorkspaceMergeCounts;
}

const entriesOf = (value: unknown): Record<string, unknown>[] => (
  Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null) : []
);

const idOf = (entry: Record<string, unknown>): string | null => (
  typeof entry.id === 'string' && entry.id ? entry.id : null
);

const collectionOf = (state: Record<string, unknown>, key: CollectionKey): Record<string, unknown>[] => entriesOf(state[key]);

const adoptedCount = (counts: GuestWorkspaceMergeCounts): number => counts.sets + counts.cards + counts.templates;

/** True when the merge would bring nothing across, so the guest copy must be kept. */
export const isGuestWorkspaceMergeEmpty = (result: GuestWorkspaceMergeResult): boolean => adoptedCount(result.adopted) === 0;

export const mergeGuestWorkspaceIntoAccount = (
  accountState: Record<string, unknown>,
  guestState: Record<string, unknown>,
): GuestWorkspaceMergeResult => {
  const adopted: GuestWorkspaceMergeCounts = { sets: 0, cards: 0, templates: 0 };
  const kept: GuestWorkspaceMergeCounts = { sets: 0, cards: 0, templates: 0 };

  const accountSets = collectionOf(accountState, 'cardSets');
  const guestSets = collectionOf(guestState, 'cardSets');
  const accountSetIds = new Set(accountSets.map(idOf).filter((id): id is string => id !== null));
  const mergedSets = [...accountSets];
  const collidedSetIds = new Set<string>();
  for (const set of guestSets) {
    const id = idOf(set);
    if (id && accountSetIds.has(id)) {
      collidedSetIds.add(id);
      kept.sets += 1;
      continue;
    }
    mergedSets.push(set);
    adopted.sets += 1;
    if (id) accountSetIds.add(id);
  }

  const accountCards = collectionOf(accountState, 'storedCards');
  const accountCardIds = new Set(accountCards.map(idOf).filter((id): id is string => id !== null));
  const mergedCards = [...accountCards];
  for (const card of collectionOf(guestState, 'storedCards')) {
    const id = idOf(card);
    const setId = typeof card.setId === 'string' ? card.setId : null;
    // A card belonging to a Set the account already holds would duplicate that
    // Set's contents, so the account's copy wins.
    if ((id && accountCardIds.has(id)) || (setId && collidedSetIds.has(setId))) {
      kept.cards += 1;
      continue;
    }
    mergedCards.push(card);
    adopted.cards += 1;
    if (id) accountCardIds.add(id);
  }

  const accountTemplates = collectionOf(accountState, 'userTemplates');
  const accountTemplateIds = new Set(accountTemplates.map(idOf).filter((id): id is string => id !== null));
  const mergedTemplates = [...accountTemplates];
  for (const template of collectionOf(guestState, 'userTemplates')) {
    const id = idOf(template);
    if (id && accountTemplateIds.has(id)) {
      kept.templates += 1;
      continue;
    }
    mergedTemplates.push(template);
    adopted.templates += 1;
    if (id) accountTemplateIds.add(id);
  }

  const merged: Record<string, unknown> = { ...accountState };
  if (Array.isArray(accountState.cardSets) || guestSets.length) merged.cardSets = mergedSets;
  if (Array.isArray(accountState.storedCards) || mergedCards.length) merged.storedCards = mergedCards;
  if (Array.isArray(accountState.userTemplates) || mergedTemplates.length) merged.userTemplates = mergedTemplates;

  return { state: merged, adopted, kept };
};

/** Counts used to decide whether a guest lane holds anything worth adopting. */
export const countGuestWorkspaceEntries = (state: Record<string, unknown>): GuestWorkspaceMergeCounts => ({
  sets: collectionOf(state, 'cardSets').length,
  cards: collectionOf(state, 'storedCards').length,
  templates: collectionOf(state, 'userTemplates').length,
});
