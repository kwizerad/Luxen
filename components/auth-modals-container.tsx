"use client";

import nextDynamic from "next/dynamic";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAuthModals } from "@/lib/auth-modals-context";

const LoginForm = nextDynamic(
  () => import("@/components/login-form").then((m) => m.LoginForm),
  { ssr: false }
);
const SignUpForm = nextDynamic(
  () => import("@/components/sign-up-form").then((m) => m.SignUpForm),
  { ssr: false }
);
const RecoverPasswordModal = nextDynamic(
  () => import("@/components/recover-password-modal").then((m) => m.RecoverPasswordModal),
  { ssr: false }
);

export function AuthModalsContainer() {
  const { isLoginOpen, isSignUpOpen, isRecoverOpen, closeLogin, closeSignUp, closeRecover, switchToLogin, switchToSignUp } = useAuthModals();

  return (
    <>
      {/* Login Modal */}
      <Dialog open={isLoginOpen} onOpenChange={closeLogin}>
        <DialogContent className="sm:max-w-md bg-card/95 dark:bg-zinc-900/95 border-border/80 dark:border-white/15 text-card-foreground dark:text-white backdrop-blur-2xl rounded-3xl p-6 shadow-none">
          <DialogTitle className="sr-only">Sign In</DialogTitle>
          {isLoginOpen && <LoginForm onSuccess={closeLogin} onSwitchToSignUp={switchToSignUp} />}
        </DialogContent>
      </Dialog>

      {/* Sign Up Modal */}
      <Dialog open={isSignUpOpen} onOpenChange={closeSignUp}>
        <DialogContent className="sm:max-w-md bg-card/95 dark:bg-zinc-900/95 border-border/80 dark:border-white/15 text-card-foreground dark:text-white backdrop-blur-2xl rounded-3xl p-6 shadow-none">
          <DialogTitle className="sr-only">Sign Up</DialogTitle>
          {isSignUpOpen && <SignUpForm onSuccess={closeSignUp} onSwitchToLogin={switchToLogin} />}
        </DialogContent>
      </Dialog>

      {/* Password Recovery Modal */}
      {isRecoverOpen && (
        <RecoverPasswordModal open={isRecoverOpen} onOpenChange={closeRecover} onSuccess={closeRecover} />
      )}
    </>
  );
}
