import Link from "next/link";
import { MessagePage } from "@/components/message-page";

export default function NotFound() {
  return (
    <MessagePage
      className="h-full"
      mark={{ place: "Return to sender", note: "404" }}
      title="Page not found"
      action={
        <Link href="/" className="stamp mt-2 inline-flex h-11 items-center px-6 text-sm">
          Go home
        </Link>
      }
    >
      The page you&apos;re looking for doesn&apos;t exist or has been moved.
    </MessagePage>
  );
}
