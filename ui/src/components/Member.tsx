import { memberQueries } from '@erxes/core-contract/client';
import { MemberLink } from 'erxes-ui';

/** A team member: avatar and name; a click opens their card. */
export const Member = ({ id }: { id: string }) => (
  <MemberLink memberId={id} members={memberQueries} />
);
