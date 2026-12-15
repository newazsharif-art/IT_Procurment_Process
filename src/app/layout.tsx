import type { Metadata } from "next";
import { Roboto } from "next/font/google";
import { cookies } from "next/headers";
import "material-symbols/outlined.css";
import "./globals.css";
import ThemeRegistry from "@/components/ThemeRegistry";
import { THEME_COOKIE } from "@/lib/session";

const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"], display: "swap", variable: "--font-roboto" });

export const metadata: Metadata = {
  title: "IT Procurement Request Portal (Demo)",
  description: "Demo portal for IT hardware requests, approvals, RFQs, quotation scoring and POs, automated with Opus.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const mode = (await cookies()).get(THEME_COOKIE)?.value === "dark" ? "dark" : "light";
  return (
    <html lang="en-MY" className={roboto.variable} style={{ colorScheme: mode }}>
      <body>
        <ThemeRegistry initialMode={mode}>{children}</ThemeRegistry>
      </body>
    </html>
  );
}
