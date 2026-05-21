import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/sonner';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '景屹小卖铺 GLaDOS 自动签到服务',
  description: '多账号自动签到与邮件提醒',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning className="antialiased font-sans">
      <body>
        <ThemeProvider>
          {children}
          <Toaster closeButton richColors position="top-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
