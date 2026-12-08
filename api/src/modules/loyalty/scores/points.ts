import { dealLoyaltyProcedures } from './dealLoyalty.ts';
import { recordPointProcedures } from './recordPoints.ts';

// What selling screens read of a sale's points: what a programme may pay of it, and a deal's
// loyalty (what it stands at in core, and what its stages earn). The points' history is core's.

export const loyaltyPointProcedures = { ...recordPointProcedures, ...dealLoyaltyProcedures };
