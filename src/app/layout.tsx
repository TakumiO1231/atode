import "@fontsource-variable/inter";
import "./globals.css";
import "./ledger.css";
import "./settlement.css";
import "./activity.css";
import "./recovery.css";
import "./event-list.css";
import "./board.css";
export const viewport = { interactiveWidget: "resizes-content" } as const;
export const metadata = {
  title: { default: "atode. | みんなの割り勘", template: "%s | atode." },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
