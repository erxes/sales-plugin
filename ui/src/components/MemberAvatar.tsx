import { Avatar, Tooltip } from 'erxes-ui';
import { nameOf } from '~/lib/people.ts';

type Person = { avatarUrl?: string | null; fullName?: string | null; email?: string | null };

const initials = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

const MemberAvatar = ({ member, size = 'sm' }: { member: Person; size?: 'xs' | 'sm' }) => {
  const name = nameOf(member);

  return (
    <Tooltip.Provider>
      <Tooltip>
        <Tooltip.Trigger render={<span className="shrink-0" />}>
          <Avatar size={size}>
            {member.avatarUrl && <Avatar.Image src={member.avatarUrl} alt="" />}
            <Avatar.Fallback aria-hidden>{initials(name)}</Avatar.Fallback>
          </Avatar>
          {/* Screen readers get the name, not the initials. */}
          <span className="sr-only">{name}</span>
        </Tooltip.Trigger>
        <Tooltip.Content>{name}</Tooltip.Content>
      </Tooltip>
    </Tooltip.Provider>
  );
};

/** Overlapping avatars, the first few of `members`. */
export const MemberAvatars = ({
  members,
  max = 3,
}: {
  members: (Person & { id: string })[];
  max?: number;
}) => (
  <span className="flex -space-x-1.5">
    {members.slice(0, max).map((member) => (
      <MemberAvatar key={member.id} member={member} size="xs" />
    ))}
    {members.length > max && (
      <span className="text-xs text-muted-foreground pl-2">+{members.length - max}</span>
    )}
  </span>
);
