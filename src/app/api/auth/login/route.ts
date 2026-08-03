import { NextResponse } from "next/server";

import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { ApiError, handleRouteError, readJson } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";

/** POST /api/auth/login */
export async function POST(req: Request) {
  try {
    const body = loginSchema.parse(await readJson(req));
    const email = body.email.toLowerCase().trim();

    const user = await prisma.user.findUnique({ where: { email } });
    const passwordOk = user ? await verifyPassword(body.password, user.passwordHash) : false;
    if (!user || !passwordOk) {
      throw new ApiError(401, "Invalid email or password");
    }

    await setSessionCookie(user.id);
    return NextResponse.json({
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
