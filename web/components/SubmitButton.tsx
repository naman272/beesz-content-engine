"use client";
import { useFormStatus } from "react-dom";

/** Submit button that shows a busy label while its server action runs. */
export default function SubmitButton({ children, busy, className }: { children: React.ReactNode; busy: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={pending}>{pending ? busy : children}</button>;
}
