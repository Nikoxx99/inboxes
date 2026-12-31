import { Postmark } from "@/components/postmark";

/** Nothing to read here: today's postmark over one line. */
export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-64 flex-col items-center justify-center gap-6 px-6 text-center">
      <Postmark className="postmark-in w-52 -rotate-6 md:w-64" />
      <div className="title flex max-w-md flex-col items-center gap-2 text-balance break-words text-lg leading-snug text-muted-foreground">
        {children}
      </div>
    </div>
  );
}
