import { Logo } from "@/components/logo";

const columns = [
  {
    title: "Product",
    links: [
      { href: "#how", label: "How it works" },
      { href: "#matching", label: "Engineering matching" },
      { href: "#verification", label: "Physical verification" },
      { href: "#sourcing", label: "Sourcing options" },
    ],
  },
  {
    title: "Principles",
    links: [
      { href: "#matching", label: "Rules before scores" },
      { href: "#verification", label: "Proof before reservation" },
      { href: "#sourcing", label: "Time and cost together" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-white/15 bg-ink text-ivory">
      <div className="shell py-12 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <Logo />
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-steel">
              SpareAid is an industrial spare-parts discovery and verification platform.
              It helps factory engineers find missing parts from nearby factories, dealers
              and repair shops — and confirm that the part is physically there.
            </p>
          </div>

          {columns.map((column) => (
            <nav key={column.title} aria-label={column.title} className="lg:col-span-3">
              <h2 className="font-mono text-[10px] uppercase tracking-label text-steel/70">
                {column.title}
              </h2>
              <ul className="mt-4 space-y-3">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      className="link-underline text-sm text-ivory/85 transition-colors hover:text-safety"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-white/15 pt-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-steel/70 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} SpareAid · Landing page concept. Product
            workflow examples are illustrative.
          </p>
          <p className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
            Discover · Match · Verify
          </p>
        </div>
      </div>
    </footer>
  );
}
