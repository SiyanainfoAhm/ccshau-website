import type { Metadata } from "next";
import { Playfair_Display, Noto_Sans, Noto_Sans_Devanagari } from "next/font/google";

import { NavigationProgress } from "@/components/navigation/navigation-progress";
import { A11Y_BOOTSTRAP_SCRIPT } from "@/lib/a11y/accessibility-storage";

import "./globals.css";

const playfair = Playfair_Display({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-playfair",
  display: "swap",
});

const notoSans = Noto_Sans({
  subsets: ["latin"],
  variable: "--font-noto-sans",
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

/**
 * Safety net for Supabase email links (password reset / faculty invite). If Supabase
 * falls back to the Site URL (e.g. "/"), the session tokens land on the wrong page:
 * forward them, hash intact, to the reset page so the user can set a password.
 */
const AUTH_HASH_REDIRECT_SCRIPT = `(function(){try{var h=location.hash;if(!h||location.pathname==="/admin/reset-password")return;var p=new URLSearchParams(h.slice(1));var t=p.get("type");if((p.get("access_token")&&(t==="recovery"||t==="invite"))||p.get("error_code")==="otp_expired"){location.replace("/admin/reset-password"+h);}}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "CCSHAU Hisar",
    template: "%s | CCSHAU Hisar",
  },
  description:
    "Chaudhary Charan Singh Haryana Agricultural University, Hisar — official website",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      translate="no"
      className={`notranslate ${playfair.variable} ${notoSans.variable} ${notoDevanagari.variable} h-full`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: AUTH_HASH_REDIRECT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: A11Y_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="notranslate min-h-full flex flex-col antialiased" suppressHydrationWarning>
        <NavigationProgress />
        {children}
      </body>
    </html>
  );
}
