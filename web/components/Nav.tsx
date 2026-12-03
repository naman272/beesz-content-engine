"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";

// 20px line icons (stroke uses currentColor)
const ICONS: Record<string, React.ReactNode> = {
  "/": <><path d="M3 12 12 4l9 8" /><path d="M5 10v10h14V10" /></>,
  "/competitors": <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  "/posts": <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="m10 8 6 4-6 4z" /></>,
  "/clips": <><rect x="2" y="6" width="14" height="12" rx="3" /><path d="m16 10 6-3v10l-6-3" /></>,
  "/library": <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></>,
  "/knowledge": <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 19V5" /></>,
  "/playbook": <><path d="M6 3h12v18l-6-4-6 4z" /></>,
  "/activity": <path d="M3 12h4l3-8 4 16 3-8h4" />,
};
const LINKS = [["/", "Dashboard"], ["/competitors", "Competitors"], ["/clips", "Clip stock"], ["/library", "Media library"], ["/posts", "Posts"], ["/knowledge", "Knowledge bank"], ["/playbook", "Playbook"],
  ["/activity", "Activity"]] as const;

export default function Nav() {
  const path = usePathname();
  if (path.startsWith("/login")) return null;
  return (
    <aside className="side">
      <Link href="/" className="logo" aria-label="Beesz content engine home">
        <img src="/logo.svg" alt="beesz" />
        <span>content engine</span>
      </Link>
      <nav>
        {LINKS.map(([href, label]) => {
          const on = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <Link key={href} href={href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[href]}</svg>
              {label}
            </Link>
          );
        })}
      </nav>
      <form action={logout} className="out"><button className="ghost" type="submit">Log out</button></form>
    </aside>
  );
}
