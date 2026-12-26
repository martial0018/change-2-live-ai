import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";

const analysisInputSchema = z
  .object({
    symbol: z.string().min(1).max(32),
    bid: z.number().finite().positive(),
    ask: z.number().finite().positive(),
    dayChangePercent: z.number().finite().optional(),
  })
  .strict();

export const requestVantexAnalysis = createServerFn({ method: "POST" })
  .validator((input: unknown) => analysisInputSchema.parse(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { requireVantexAccess } = await import("./vantex-access.server");
    await requireVantexAccess(context.userId);
    const { analyzeVantexSnapshot } = await import("./vantex-analysis.server");
    return analyzeVantexSnapshot(data);
  });
