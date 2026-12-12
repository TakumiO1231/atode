import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-jp";
import "./globals.css";
import "./ledger.css";
import "./settlement.css";
import "./activity.css";
import "./recovery.css";
import "./event-list.css";
import { Header } from "@/components/shell";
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
      <body>
        <Header />
        {children}
      </body>
    </html>
  );
}
