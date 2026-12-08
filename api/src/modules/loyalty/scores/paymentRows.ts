import type { PaymentType } from '#/db/schema/pipelines.ts';
import { liveProgram, type Program } from '../programs.ts';
import { programPaymentType } from './pointPayments.ts';

/**
 * The payment types a pipeline or POS saves. A programme's row takes the programme's key, and its
 * name when untitled; a programme listed twice keeps its first row. Each programme is one core
 * lists for sales (`programs`), live.
 */
export const programPaymentRows = (programs: Program[], rows: PaymentType[]): PaymentType[] => {
  const seen = new Set<string>();

  return rows.flatMap((row) => {
    if (!row.programId) return [row];

    const program = liveProgram(programs, row.programId);

    if (seen.has(program.id)) return [];

    seen.add(program.id);

    return [{ ...row, type: programPaymentType(program.id), title: row.title || program.name }];
  });
};
