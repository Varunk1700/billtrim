import type { Metadata, Viewport } from "next";
import { Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const sans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "BillTrim: what your LLM API bill should cost",
  description:
    "Price your OpenAI, Anthropic, Gemini, Mistral, DeepSeek and open-model workload, and see the cheaper model, caching and batch savings from published rates.",
};

export const viewport: Viewport = {
  themeColor: "#0b0b0a",
};

/**
 * Runs before first paint. Plays the opening calculator on every full page load. Under
 * reduced motion it marks the page "calm": the calculator types its figures without the
 * spin or the dive. `?motion=on` plays the full version anyway, for demos.
 */
const INTRO_SCRIPT = `try{var d=document.documentElement;if(/[?&]motion=on(&|$)/.test(location.search))d.dataset.motion="force";else if(matchMedia("(prefers-reduced-motion: reduce)").matches)d.dataset.motion="calm";d.dataset.intro="play"}catch(e){document.documentElement.dataset.intro="seen"}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
