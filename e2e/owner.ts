/** The synthetic owner of a fresh database, created by the e2e setup project. */
export const OWNER = {
  organizationName: 'E2E Sales',
  // Mongolia, so amounts are MNT, the one currency eBarimt and Erkhet take.
  country: 'MN' as const,
  firstName: 'Olivia',
  lastName: 'Owner',
  email: 'owner@e2e.test',
  password: 'E2e-owner-pass-1',
};
