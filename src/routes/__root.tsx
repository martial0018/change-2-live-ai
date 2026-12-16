import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { SignedIn, UserButton } from "@/lib/auth/gates";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import appCss from "../styles.css?url";

const APP_NAME = "Meridian Terminal";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      { name: "theme-color", content: "#0b1016" },
      {
        name: "description",
        content:
          "Meridian Terminal is a paper-trading desk with a market watch, candlestick chart, and order ticket.",
      },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap",
      },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
    ],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <SignedIn>
            <details className="fixed right-3 top-3 z-50 text-ink">
              <summary className="cursor-pointer rounded border border-line bg-panel px-3 py-2 text-data shadow-lg">
                Account
              </summary>
              <div className="mt-1 rounded border border-line bg-panel p-3 shadow-lg">
                <UserButton />
              </div>
            </details>
          </SignedIn>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
