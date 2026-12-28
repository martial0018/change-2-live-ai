import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";

const accessCodeInputSchema = z.object({ code: z.string().trim().min(1).max(128) }).strict();

export const getVantexAccessState = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { hasVantexAccess } = await import("./vantex-access.server");
    return { granted: await hasVantexAccess(context.userId) };
  });

export const verifyVantexAccessCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => accessCodeInputSchema.parse(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { grantVantexAccess } = await import("./vantex-access.server");
    await grantVantexAccess(context.userId, data.code);
    return { granted: true as const };
  });

export const revokeVantexAccess = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { revokeVantexAccess: revokeAccess } = await import("./vantex-access.server");
    await revokeAccess(context.userId);
    return { revoked: true as const };
  });
