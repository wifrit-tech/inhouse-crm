import "./globals.css";
export const metadata = {
  title: "CRM Workspace",
  description: "Customer relationship management workspace",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
