import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { AlertsMenu } from "@/components/layout/alerts-menu";
import { AnnouncementsMenu } from "@/components/layout/announcements-menu";
import { MobileTabBar, Navbar } from "@/components/layout/navbar";
import { Providers } from "@/components/layout/providers";
import { ViewerSync } from "@/components/layout/viewer-sync";
import { getMyAlerts } from "@/lib/data/alerts";
import { getAnnouncements } from "@/lib/data/announcements";
import "./globals.css";

/** The navbar's announcements button, with the list read on the server. */
async function NavbarAnnouncements() {
  return <AnnouncementsMenu feed={await getAnnouncements()} />;
}

/** The bell with this citizen's own alerts. Guests and admins get none. The key starts a fresh bell for each person. */
async function NavbarAlerts() {
  const feed = await getMyAlerts();
  return feed && <AlertsMenu key={feed.userId} feed={feed} />;
}

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Mutiara with you",
    template: "%s · Mutiara with you",
  },
  description: "Track Mutiara LRT Line construction and road closures across Penang.",
};

/**
 * Some browsers and extensions (Edge form autofill, password managers,
 * Bitdefender…) stamp attributes such as `fdprocessedid` onto buttons and
 * inputs before React loads, which React reports as a hydration mismatch.
 * This runs first and removes them as they appear.
 *
 * It keeps watching for the life of the page rather than stopping after load:
 * a tab that sleeps in the background can hydrate much later (Edge stamps the
 * fields as the tab wakes), and Suspense / preserved pages hydrate on their own
 * schedule. Each element is cleaned at most a few times, so it can never get
 * into a tug-of-war with an extension that re-adds the attribute.
 *
 * Development only: production React does not compare attributes on hydration.
 */
const STRIP_EXTENSION_ATTRIBUTES = `(() => {
  try {
    const names = ["fdprocessedid", "bis_skin_checked", "bis_size", "bis_id"];
    const cleaned = new WeakMap();
    new MutationObserver((records) => {
      for (const { target, attributeName } of records) {
        if (!attributeName || !target.hasAttribute(attributeName)) continue;
        const times = (cleaned.get(target) || 0) + 1;
        if (times > 8) continue;
        cleaned.set(target, times);
        target.removeAttribute(attributeName);
      }
    }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: names });
  } catch {}
})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: extensions also add attributes to <html>/<body>; this only silences those two tags.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {process.env.NODE_ENV === "development" && <script dangerouslySetInnerHTML={{ __html: STRIP_EXTENSION_ATTRIBUTES }} />}
      </head>
      <body suppressHydrationWarning className="min-h-full bg-slate-50 text-slate-900">
        <Providers>
          {/* Who is signed in, checked on the server. It reads cookies, so it waits inside Suspense. */}
          <Suspense fallback={null}>
            <ViewerSync />
          </Suspense>
          {/* Soft colour at the top of every page, so the frosted navbar reads as glass even before scrolling */}
          <div aria-hidden className="mu-aurora pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem] overflow-hidden" />
          {/* The announcement list is read for each visit, so it waits inside Suspense (the button shows at once). */}
          <Navbar
            announcements={
              <Suspense fallback={<AnnouncementsMenu feed={null} />}>
                <NavbarAnnouncements />
              </Suspense>
            }
            // Private: it reads the login cookie, so it waits inside its own Suspense and is never cached.
            alerts={
              <Suspense fallback={null}>
                <NavbarAlerts />
              </Suspense>
            }
          />
          {children}
          <MobileTabBar />
        </Providers>
      </body>
    </html>
  );
}
