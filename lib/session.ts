import { createContext, useContext } from "react";
import { createAuthClient } from "better-auth/react";
import { callbackPath } from "./navigation";
import { disablePushOnLogout } from "./cdf/push-settings";

type Session = {
  user: { email: string; name: string };
  isCdfOwner: boolean;
  expiresAt: number;
};
export const SessionContext = createContext<Session | null>(null);
export function useSession() {
  const data = useContext(SessionContext);
  return { data, status: data ? "authenticated" : "loading" };
}

export async function signIn(path: string) {
  const { error } = await createAuthClient().signIn.social({
    provider: "google",
    callbackURL: callbackPath(path),
    errorCallbackURL: "/unauthorized?error=not_allowed",
  });
  if (error) window.location.assign("/login?error=OAuthSignin");
}

export async function signOut() {
  try {
    await disablePushOnLogout();
  } finally {
    const { error } = await createAuthClient().signOut();
    if (error) throw new Error(error.message);
    window.location.replace("/login");
  }
}
