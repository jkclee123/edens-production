import { createFileRoute } from "@tanstack/react-router";

import { signIn } from "@/lib/session";
import { useSearchParams } from "@/lib/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/Button";
import logo from "@/src/crew.png";

function LoginContent() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/todo";
  const error = searchParams.get("error");
  const [isSigningIn, setIsSigningIn] = useState(false);

  const getErrorMessage = (errorCode: string | null) => {
    switch (errorCode) {
      case "OAuthSignin":
      case "OAuthCallback":
        return "There was a problem signing in with Google. Please try again.";
      case "OAuthAccountNotLinked":
        return "This email is already associated with another account.";
      case "Callback":
        return "Sign-in was interrupted. Please try again.";
      default:
        return errorCode
          ? "An error occurred during sign-in. Please try again."
          : null;
    }
  };

  const errorMessage = getErrorMessage(error);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4 pt-safe pb-safe">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="mb-2 text-center">
          <img
            src={logo}
            alt="Eden's Production"
            width={128}
            height={128}
            className="mx-auto rounded-2xl"
          />
        </div>

        {/* Error message */}
        {errorMessage && (
          <div className="mb-6 rounded-lg bg-error/10 border border-error/20 p-4 text-center">
            <p className="text-sm text-error">{errorMessage}</p>
          </div>
        )}

        {/* Sign in card */}
        <div className="flex justify-center">
          <Button
            onClick={() => {
              setIsSigningIn(true);
              void signIn(callbackUrl).catch(() => setIsSigningIn(false));
            }}
            isLoading={isSigningIn}
            className="w-[80%]"
            size="lg"
          >
            {!isSigningIn && (
              <svg className="h-5 w-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            Continue with Google
          </Button>
        </div>
      </div>
    </div>
  );
}

function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}

export const Route = createFileRoute("/login")({ component: LoginPage });
