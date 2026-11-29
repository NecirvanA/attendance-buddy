import { validateSession, type UserAccount } from "@/lib/auth-db";

export const SESSION_COOKIE = "wabuddy_session";

export async function getCurrentUser(
  token: string | undefined
): Promise<UserAccount | null> {
  return token ? validateSession(token) : null;
}
