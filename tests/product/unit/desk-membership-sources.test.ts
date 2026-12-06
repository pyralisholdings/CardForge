import { expect, it } from 'vitest';
import { deskMembershipKey, deviceDeskMembershipKey, normalizeDeskMembershipEntry, normalizeDeskMembershipIds } from '@/features/desk/model/deskMembership';

it('names the source a Desk entry lives in, so the entry can outlive the browser copy',()=>{
  expect(deskMembershipKey({localSetId:'s1'})).toBe('device:s1');
  expect(deskMembershipKey({localFolderWorkId:'f1'})).toBe('folder:f1');
  expect(deskMembershipKey({driveFileId:'d1',driveAccountId:'a1'})).toBe('drive:a1:d1');
});

it('prefers device work when a Set has more than one copy',()=>{
  expect(deskMembershipKey({localSetId:'s1',localFolderWorkId:'f1',driveFileId:'d1',driveAccountId:'a1'})).toBe('device:s1');
});

it('refuses a Drive entry without the account that owns it',()=>{
  expect(deskMembershipKey({driveFileId:'d1'})).toBeNull();
});

it('returns nothing for an item with no source at all',()=>{
  expect(deskMembershipKey({})).toBeNull();
});

it('reads a bare id written before source keys existed as device work',()=>{
  expect(normalizeDeskMembershipEntry('s1')).toBe('device:s1');
  expect(normalizeDeskMembershipEntry('device:s1')).toBe('device:s1');
  expect(normalizeDeskMembershipEntry('folder:f1')).toBe('folder:f1');
  expect(normalizeDeskMembershipEntry('drive:a1:d1')).toBe('drive:a1:d1');
});

it('migrates an existing Desk without losing or duplicating an entry',()=>{
  expect(normalizeDeskMembershipIds(['s1','s2'])).toEqual(['device:s1','device:s2']);
  expect(normalizeDeskMembershipIds(['s1','device:s1'])).toEqual(['device:s1']);
  expect(normalizeDeskMembershipIds([])).toEqual([]);
});

it('agrees with the device key used when a created Set is placed',()=>{
  expect(deviceDeskMembershipKey('s1')).toBe(deskMembershipKey({localSetId:'s1'}));
});
