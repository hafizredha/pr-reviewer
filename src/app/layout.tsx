import type { Metadata } from "next";
import { Fira_Code, Fira_Sans } from "next/font/google";
import "./globals.css";

const firaSans = Fira_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-fira-sans",
  display: "swap",
});

const firaCode = Fira_Code({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-fira-code",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PR Reviewer — AI-powered Pull Request Analysis",
  description: "Review GitHub pull requests with AI-powered analysis and local repo sync",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${firaSans.variable} ${firaCode.variable}`}>
      <body className="antialiased font-sans bg-bg text-fg">
        {/* Ambient brand backdrop */}
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 -z-10"
          style={{
            background:
              "radial-gradient(60rem 40rem at 50% -10%, rgb(139 92 246 / 0.12), transparent 60%)," +
              "radial-gradient(40rem 30rem at 100% 0%, rgb(99 102 241 / 0.08), transparent 55%)",
          }}
        />
        {children}
      </body>
    </html>
  );
}
