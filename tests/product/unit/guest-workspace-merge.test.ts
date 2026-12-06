import { expect, it } from 'vitest';
import {
  countGuestWorkspaceEntries,
  isGuestWorkspaceMergeEmpty,
  mergeGuestWorkspaceIntoAccount,
} from '@/features/project/persistence/guestWorkspaceMerge';

const account = {
  cardSets: [{ id: 'set-account', name: 'Account Set' }],
  storedCards: [{ id: 'card-account', setId: 'set-account', name: 'Account card' }],
  userTemplates: [{ id: 'template-account', name: 'Account Template' }],
  activeCardSet: 'set-account',
  appearanceStyles: [{ id: 'account-style' }],
};

it('brings guest work into an account that already has work, without touching its settings',()=>{
  const guest = {
    cardSets: [{ id: 'set-guest', name: 'Guest Set' }],
    storedCards: [{ id: 'card-guest', setId: 'set-guest', name: 'Guest card' }],
    userTemplates: [{ id: 'template-guest', name: 'Guest Template' }],
    activeCardSet: 'set-guest',
    appearanceStyles: [{ id: 'guest-style' }],
  };
  const result = mergeGuestWorkspaceIntoAccount(account, guest);
  expect(result.adopted).toEqual({ sets: 1, cards: 1, templates: 1 });
  expect(result.kept).toEqual({ sets: 0, cards: 0, templates: 0 });
  expect(result.state.cardSets).toEqual([{ id: 'set-account', name: 'Account Set' }, { id: 'set-guest', name: 'Guest Set' }]);
  expect(result.state.storedCards).toEqual([
    { id: 'card-account', setId: 'set-account', name: 'Account card' },
    { id: 'card-guest', setId: 'set-guest', name: 'Guest card' },
  ]);
  // The account keeps its own active Set and its own appearance: guest settings never replace them.
  expect(result.state.activeCardSet).toBe('set-account');
  expect(result.state.appearanceStyles).toEqual([{ id: 'account-style' }]);
});

it('keeps the account copy when a Set identity already exists, and does not duplicate its cards',()=>{
  const guest = {
    cardSets: [{ id: 'set-account', name: 'Guest rename of the same Set' }],
    storedCards: [{ id: 'card-guest', setId: 'set-account', name: 'Guest card in the account Set' }],
  };
  const result = mergeGuestWorkspaceIntoAccount(account, guest);
  expect(result.adopted).toEqual({ sets: 0, cards: 0, templates: 0 });
  expect(result.kept).toEqual({ sets: 1, cards: 1, templates: 0 });
  expect(result.state.cardSets).toEqual([{ id: 'set-account', name: 'Account Set' }]);
  expect(result.state.storedCards).toEqual([{ id: 'card-account', setId: 'set-account', name: 'Account card' }]);
  expect(isGuestWorkspaceMergeEmpty(result)).toBe(true);
});

it('keeps the account card when only the card identity collides',()=>{
  const guest = { storedCards: [{ id: 'card-account', setId: 'set-guest', name: 'Guest version' }] };
  const result = mergeGuestWorkspaceIntoAccount(account, guest);
  expect(result.kept.cards).toBe(1);
  expect(result.state.storedCards).toEqual([{ id: 'card-account', setId: 'set-account', name: 'Account card' }]);
});

it('keeps the account Template when the Template identity collides',()=>{
  const guest = { userTemplates: [{ id: 'template-account', name: 'Guest version' }] };
  const result = mergeGuestWorkspaceIntoAccount(account, guest);
  expect(result.kept.templates).toBe(1);
  expect(result.state.userTemplates).toEqual([{ id: 'template-account', name: 'Account Template' }]);
});

it('appends guest entries that carry no identity instead of dropping them',()=>{
  const guest = { storedCards: [{ name: 'Unidentified card' }] };
  const result = mergeGuestWorkspaceIntoAccount(account, guest);
  expect(result.adopted.cards).toBe(1);
  expect(result.state.storedCards).toHaveLength(2);
});

it('reports an empty merge when the guest lane holds nothing, so the guest copy is preserved',()=>{
  const result = mergeGuestWorkspaceIntoAccount(account, { defaultTemplates: [{ id: 'x' }] });
  expect(isGuestWorkspaceMergeEmpty(result)).toBe(true);
  expect(result.state.cardSets).toEqual(account.cardSets);
});

it('counts only authored work when deciding whether a guest lane is worth adopting',()=>{
  expect(countGuestWorkspaceEntries({ defaultTemplates: [{ id: 'x' }], appearanceStyles: [{ id: 'y' }] }))
    .toEqual({ sets: 0, cards: 0, templates: 0 });
  expect(countGuestWorkspaceEntries({ cardSets: [{ id: 'a' }], storedCards: [{ id: 'b' }], userTemplates: [{ id: 'c' }] }))
    .toEqual({ sets: 1, cards: 1, templates: 1 });
});
