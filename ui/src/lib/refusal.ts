import { z } from 'zod';

/** A refused input: what the API said of each field. */
const Refusal = z.object({
  data: z.object({ issues: z.array(z.object({ message: z.string() })).min(1) }),
});

/** Each problem the API named in an input it refused, or its message. */
export const refusalOf = (error: Error) =>
  Refusal.safeParse(error)
    .data?.data.issues.map((issue) => issue.message)
    .join(' · ') ?? error.message;
