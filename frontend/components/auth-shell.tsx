import { Postmark } from "@/components/postmark";
import { ThemeToggle } from "@/components/theme-toggle";

/** The front of an envelope: the mark on one corner, the name where the address goes. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1.25fr_1fr] lg:grid-rows-1">
      <div className="relative flex flex-col justify-end overflow-hidden border-b px-5 pb-6 pt-36 lg:border-b-0 lg:border-r lg:px-12 lg:pb-12">
        <Postmark
          place="Inboxes"
          note="Resend"
          className="postmark-lg postmark-in absolute -right-6 top-5 w-56 rotate-6 lg:right-10 lg:top-12 lg:w-[min(30vw,460px)]"
        />
        <h1 className="poster text-[clamp(5rem,15.5vw,19rem)] leading-[1.02]">Inboxes</h1>
        <p className="mt-2 text-sm text-muted-foreground lg:mt-4 lg:text-lg">The missing inbox for Resend</p>
      </div>
      <div className="relative flex items-start justify-center px-5 py-8 lg:items-center lg:px-12">
        <div className="absolute right-3 top-3">
          <ThemeToggle />
        </div>
        <div className="auth-form w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
