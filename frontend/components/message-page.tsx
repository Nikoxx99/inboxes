import { Postmark } from "@/components/postmark";
import { cn } from "@/lib/utils";

/** A full page with one thing to say: a mark, a title, a line and a way out. */
export function MessagePage({
  mark,
  title,
  children,
  action,
  className,
}: {
  mark: { place: string; note?: string };
  title: string;
  children: React.ReactNode;
  action: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-5 px-5 text-center", className)}>
      <Postmark {...mark} className="postmark-lg postmark-in w-72 -rotate-6 md:w-96" />
      <h1 className="title mt-4 text-3xl leading-tight md:text-4xl">{title}</h1>
      <p className="max-w-md text-balance text-sm text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}
