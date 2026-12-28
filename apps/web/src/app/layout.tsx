import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { AuthProvider } from "@/components/AuthProvider";
import { RouteGuard } from "@/components/layout/RouteGuard";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "EduFlow CRM — Global Admissions & CRM Platform",
  description: "Soft, premium, module-wise CRM & Study-Abroad Admissions frontend.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">
        <ToastProvider>
          <AuthProvider><RouteGuard>{children}</RouteGuard></AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
