'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { copyText } from '@/lib/clipboard';
import { Copy, Gift, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

interface GiftCode {
  id: string | null;
  type: 'system' | 'gift';
  code: string;
  days: number | null;
  status: string | null;
  usedTimes: number | null;
}

interface GiftCodesDialogProps {
  account: { id: string; displayName: string };
  api: <T>(path: string, options?: RequestInit) => Promise<T>;
  onClose: () => void;
}

type CodesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; codes: GiftCode[] };

function codeStatusLabel(status: string | null) {
  const labels: Record<string, string> = {
    valid: '有效',
    used: '已使用',
    expired: '已过期',
    obsolete: '已作废',
  };
  return status ? labels[status] ?? status : '未知状态';
}

export function GiftCodesDialog({ account, api, onClose }: GiftCodesDialogProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<CodesState>({ status: 'loading' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    api<{ codes: GiftCode[] }>(`/glados-accounts/${account.id}/codes`, { signal: controller.signal })
      .then(({ codes }) => {
        if (!controller.signal.aborted) setState({ status: 'ready', codes });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ status: 'error', message: error instanceof Error ? error.message : '获取礼品码失败，请重试。' });
        }
      });

    return () => controller.abort();
  }, [account.id, api, refreshKey]);

  const codes = state.status === 'ready' ? state.codes : [];
  const allCodes = [...new Set(codes.map((item) => item.code))];

  async function copyCodes(text: string, message: string) {
    if (!contentRef.current || copying) return;
    setCopying(true);
    try {
      await copyText(text, contentRef.current);
      toast.success(message);
    } catch {
      toast.error('复制失败，请选中礼品码手动复制。');
    } finally {
      setCopying(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent ref={contentRef} className="flex max-h-[85dvh] flex-col sm:max-w-xl">
        <DialogHeader className="pr-8">
          <DialogTitle>礼品码</DialogTitle>
          <DialogDescription className="break-all">{account.displayName}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={state.status === 'loading'}>
          {state.status === 'loading' && (
            <div role="status" className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              正在获取礼品码...
            </div>
          )}
          {state.status === 'error' && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
              <p className="font-medium text-destructive">获取礼品码失败</p>
              <p className="mt-1 break-words text-sm text-muted-foreground">{state.message}</p>
            </div>
          )}
          {state.status === 'ready' && codes.length === 0 && (
            <div role="status" className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
              <Gift className="size-6" />
              <p>该账号暂无礼品码或邀请码。</p>
            </div>
          )}
          {state.status === 'ready' && codes.length > 0 && (
            <>
              <p className="mb-3 text-sm text-muted-foreground">
                共 {codes.length} 个码，包含礼品码和邀请码。复制全部时每行一个码。
              </p>
              <ul className="space-y-3" aria-label="礼品码列表">
                {codes.map((item, index) => (
                  <li key={`${item.type}:${item.id ?? item.code}:${index}`} className="rounded-lg border p-3">
                    <div className="flex items-start gap-3">
                      <code className="min-w-0 flex-1 select-all break-all py-1 font-mono text-sm">{item.code}</code>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        disabled={copying}
                        aria-label={`复制${item.type === 'system' ? '礼品码' : '邀请码'} ${item.code}`}
                        onClick={() => copyCodes(item.code, `${item.type === 'system' ? '礼品码' : '邀请码'}已复制。`)}
                      >
                        <Copy className="size-3.5" />
                        复制
                      </Button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="outline">{item.type === 'system' ? '礼品码' : '邀请码'}</Badge>
                      <Badge variant={item.status === 'valid' ? 'default' : 'secondary'}>{codeStatusLabel(item.status)}</Badge>
                      {item.days !== null && <span>{item.days} 天</span>}
                      {item.usedTimes !== null && <span>已使用 {item.usedTimes} 次</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">关闭</Button>
          </DialogClose>
          <Button
            type="button"
            variant="outline"
            disabled={state.status === 'loading'}
            onClick={() => setRefreshKey((current) => current + 1)}
          >
            <RefreshCw className="size-4" />
            {state.status === 'error' ? '重试' : '刷新'}
          </Button>
          <Button
            type="button"
            disabled={allCodes.length === 0 || copying}
            onClick={() => copyCodes(allCodes.join('\n'), `已复制全部 ${allCodes.length} 个码。`)}
          >
            <Copy className="size-4" />
            复制全部
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
