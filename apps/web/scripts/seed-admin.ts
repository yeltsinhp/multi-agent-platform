import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { z } from "zod";

loadEnv({ path: resolve(import.meta.dirname, "../../../.env"), override: false, quiet: true });

const [{ getPrisma }, { createAuth }] = await Promise.all([
  import("@multi-agent-platform/database"),
  import("../lib/auth.js"),
]);

const seedSchema = z.object({
  INITIAL_ADMIN_NAME: z.string().trim().min(2).max(100),
  INITIAL_ADMIN_EMAIL: z.string().trim().toLowerCase().email(),
  INITIAL_ADMIN_PASSWORD: z.string().min(12).max(128),
});

const parsed = seedSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(
    "INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL e INITIAL_ADMIN_PASSWORD son obligatorias y deben ser válidas",
  );
}

const prisma = getPrisma();
try {
  const existing = await prisma.user.findUnique({
    where: { email: parsed.data.INITIAL_ADMIN_EMAIL },
    select: { id: true },
  });
  if (existing !== null) {
    console.log("Usuario inicial ya existe; no se realizaron cambios.");
    process.exitCode = 0;
  } else {
    const users = await prisma.user.count();
    if (users > 0) {
      throw new Error(
        "Ya existen usuarios y el correo indicado no coincide; creación cancelada",
      );
    }
    const auth = createAuth({ allowSignUp: true });
    const created = await auth.api.signUpEmail({
      body: {
        name: parsed.data.INITIAL_ADMIN_NAME,
        email: parsed.data.INITIAL_ADMIN_EMAIL,
        password: parsed.data.INITIAL_ADMIN_PASSWORD,
      },
    });
    await prisma.user.update({
      where: { id: created.user.id },
      data: { emailVerified: true },
    });
    console.log("Usuario inicial creado de forma segura.");
  }
} finally {
  await prisma.$disconnect();
}
