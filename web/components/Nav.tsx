"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/", "Dashboard"], ["/winners", "Winning scripts"], ["/scripts", "Script generator"], ["/studio", "Create post"], ["/posts", "Posts"], ["/knowledge", "Knowledge bank"], ["/activity", "Activity"]];

export default function Nav() {
  const path = usePathname();
  if (path.startsWith("/login")) return null;
  return (
    <nav className="top">
      <span className="brand">Beesz engine</span>
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "on" : ""}>{label}</Link>
      ))}
    </nav>
  );
}
