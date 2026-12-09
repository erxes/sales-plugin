import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  ASSIGNMENT_AUDIENCES,
  ASSIGNMENT_REWARDS,
  ASSIGNMENT_SCHEDULES,
  type Assignment,
} from './labels.ts';

/** The form: what the API takes, every field set. */
export type AssignmentDraft = Pick<
  Assignment,
  | 'title'
  | 'description'
  | 'ownerType'
  | 'audience'
  | 'segmentId'
  | 'ownerIds'
  | 'reward'
  | 'programId'
  | 'points'
  | 'couponCampaignId'
  | 'voucherCampaignId'
  | 'tier'
  | 'schedule'
  | 'runAt'
  | 'endsAt'
>;

/** The form's values for an assignment, or a blank one: points to a segment's customers, once. */
export const assignmentDraftOf = (assignment?: Assignment): AssignmentDraft => ({
  title: assignment?.title ?? '',
  description: assignment?.description ?? '',
  ownerType: assignment?.ownerType ?? 'customer',
  audience: assignment?.audience ?? 'segment',
  segmentId: assignment?.segmentId ?? null,
  ownerIds: assignment?.ownerIds ?? [],
  reward: assignment?.reward ?? 'points',
  programId: assignment?.programId ?? null,
  points: assignment?.points ?? null,
  couponCampaignId: assignment?.couponCampaignId ?? null,
  voucherCampaignId: assignment?.voucherCampaignId ?? null,
  tier: assignment?.tier ?? null,
  schedule: assignment?.schedule ?? 'once',
  runAt: assignment?.runAt ?? null,
  endsAt: assignment?.endsAt ?? null,
});

/** The fields the form's checks read. */
const Fields = z.object({
  title: z.string(),
  audience: z.enum(ASSIGNMENT_AUDIENCES),
  segmentId: z.string().nullable(),
  ownerIds: z.array(z.string()),
  reward: z.enum(ASSIGNMENT_REWARDS),
  programId: z.string().nullable(),
  points: z.number().nullable(),
  couponCampaignId: z.string().nullable(),
  voucherCampaignId: z.string().nullable(),
  tier: z.string().nullable(),
  schedule: z.enum(ASSIGNMENT_SCHEDULES),
  runAt: z.date().nullable(),
  endsAt: z.date().nullable(),
});

type Check = {
  path: keyof AssignmentDraft;
  message: string;
  fails: (draft: z.infer<typeof Fields>) => boolean;
};

/** What the form needs before saving, each under its field; the API checks the rest. */
export const useAssignmentSchema = () => {
  const { t } = useTranslation('sales');

  const checks: Check[] = [
    {
      path: 'title',
      message: t('title-needed', 'A title is needed'),
      fails: (draft) => !draft.title.trim(),
    },
    {
      path: 'segmentId',
      message: t('pick-segment', 'Pick a segment'),
      fails: (draft) => draft.audience === 'segment' && !draft.segmentId,
    },
    {
      path: 'ownerIds',
      message: t('pick-owners', 'Pick who gets it'),
      fails: (draft) => draft.audience === 'owners' && !draft.ownerIds.length,
    },
    {
      path: 'programId',
      message: t('pick-program', 'Pick a programme'),
      fails: (draft) => (draft.reward === 'points' || draft.reward === 'tier') && !draft.programId,
    },
    {
      path: 'points',
      message: t('points-whole-above-zero', 'Whole points, more than zero'),
      fails: (draft) =>
        draft.reward === 'points' && !(Number.isInteger(draft.points) && (draft.points ?? 0) > 0),
    },
    {
      path: 'couponCampaignId',
      message: t('pick-coupon-campaign', 'Pick a coupon campaign'),
      fails: (draft) => draft.reward === 'coupon' && !draft.couponCampaignId,
    },
    {
      path: 'voucherCampaignId',
      message: t('voucher-campaign-needed', 'Pick a campaign'),
      fails: (draft) => draft.reward === 'voucher' && !draft.voucherCampaignId,
    },
    {
      path: 'tier',
      message: t('pick-tier', 'Pick a tier'),
      fails: (draft) => draft.reward === 'tier' && !draft.tier,
    },
    {
      path: 'endsAt',
      message: t('end-after-first-run', 'The end comes after the first run'),
      fails: (draft) =>
        draft.schedule === 'daily' &&
        Boolean(draft.runAt && draft.endsAt && draft.endsAt <= draft.runAt),
    },
  ];

  return Fields.superRefine((draft, context) => {
    for (const check of checks.filter((each) => each.fails(draft))) {
      context.addIssue({ code: 'custom', path: [check.path], message: check.message });
    }
  });
};
