import "./globals.css";
import { Plus_Jakarta_Sans } from "next/font/google";
import { UIProvider } from "../components/ui";

const plusJakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-plus-jakarta-sans", display: "swap" });

export const metadata = {
  title: "CRM Workspace",
  description: "Education consultancy CRM workspace",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={plusJakarta.variable}><UIProvider>{children}</UIProvider></body></html>;
}
