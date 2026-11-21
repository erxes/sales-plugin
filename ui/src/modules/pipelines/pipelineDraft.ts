import type { Client } from '@sales/api';
import type { PipelineDetail } from '~/lib/types.ts';

/** What `pipelines.update` takes, and the form: every setting, stages included. */
export type PipelineDraft = Parameters<Client['pipelines']['update']>[0];

/** The form for a saved pipeline, every field as it is now. */
export const draftOf = (pipeline: PipelineDetail): PipelineDraft => ({
  id: pipeline.id,
  name: pipeline.name,
  visibility: pipeline.visibility,
  memberIds: pipeline.memberIds,
  departmentIds: pipeline.departmentIds,
  branchIds: pipeline.branchIds,
  bgColor: pipeline.bgColor,
  onlyOwnDeals: pipeline.onlyOwnDeals,
  onlyTeamDeals: pipeline.onlyTeamDeals,
  seeAllUserIds: pipeline.seeAllUserIds,
  numberFormat: pipeline.numberFormat,
  numberSize: pipeline.numberSize,
  productCategoryIds: pipeline.productCategoryIds,
  excludeCategoryIds: pipeline.excludeCategoryIds,
  productIds: pipeline.productIds,
  excludeProductIds: pipeline.excludeProductIds,
  paymentTypes: pipeline.paymentTypes,
  stages: pipeline.stages.map((stage) => ({
    id: stage.id,
    name: stage.name,
    probability: stage.probability,
    color: stage.color,
    visibility: stage.visibility,
    memberIds: stage.memberIds,
    departmentIds: stage.departmentIds,
    canMoveMemberIds: stage.canMoveMemberIds,
    canEditMemberIds: stage.canEditMemberIds,
    exitRule: stage.exitRule,
    exitMemberIds: stage.exitMemberIds,
    code: stage.code,
    age: stage.age,
    defaultTick: stage.defaultTick,
  })),
});
