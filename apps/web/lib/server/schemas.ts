import { z } from "zod";

const optionalText = (max: number) =>
  z.string().trim().max(max).transform((value) => value === "" ? null : value)
    .optional();

export const workspaceInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: optionalText(500),
  category: optionalText(60),
}).strict();

export const workspaceUpdateSchema = workspaceInputSchema.partial().strict();

export const projectInputSchema = z.object({
  workspaceId: z.string().min(1).max(100),
  name: z.string().trim().min(2).max(120),
  description: optionalText(1000),
  projectPurpose: optionalText(1000),
  localPath: z.string().min(3).max(1024),
  lifecycleStage: z.enum(["EXISTING", "NEW", "MIGRATING", "UNKNOWN"]),
  declaredArchitecture: optionalText(120),
  architectureTags: z.array(z.string().max(80)).max(12).default([]),
}).strict();

export const projectUpdateSchema = projectInputSchema
  .omit({ workspaceId: true })
  .partial()
  .strict();

export type WorkspaceInput = z.input<typeof workspaceInputSchema>;
export type ProjectInput = z.input<typeof projectInputSchema>;
