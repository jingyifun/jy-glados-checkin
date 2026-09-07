'use client';

import { GiftCodesDialog } from '@/components/app/gift-codes-dialog';
import { LoginForm, type LoginFormMode } from '@/components/login-form';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  CheckCircle2,
  ChevronsUpDown,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

function getApiBase() {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  if (typeof window === 'undefined') return 'http://localhost:3000';
  return `${window.location.protocol}//${window.location.hostname}:3000`;
}

type AuthMode = LoginFormMode;
type AppShellView = 'signin' | 'signup' | 'forgotPassword' | 'dashboard';
type TodayStatus = 'checked' | 'failed' | 'not_checked';

interface User {
  id: string;
  email: string;
  displayName: string | null;
  role: string;
}

interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

interface Account {
  id: string;
  displayName: string;
  remark: string | null;
  enabled: boolean;
  lastStatus: string | null;
  lastCheckinAt: string | null;
  lastMessage: string | null;
  leftDays: number | null;
  memberDays: number | null;
  plan: string | number | null;
  vip: number | null;
  points: number | null;
  lastCheckinReward: number | null;
  gladosEmail: string | null;
  emailType: string;
  gladosUserId: string | null;
  lastStatusCheckedAt: string | null;
  todayCheckinStatus: TodayStatus;
  todayCheckinMessage: string | null;
  todayCheckinAt: string | null;
  canCheckin: boolean;
  createdAt: string;
  updatedAt: string;
}

interface CheckinResult {
  id: string;
  accountId: string;
  accountName: string;
  checkinDay: string;
  triggerType: string;
  status: string;
  message: string;
  leftDays: number | null;
  retryable: boolean;
  startedAt: string;
  finishedAt: string;
  createdAt: string;
}

interface NotificationSettings {
  recipientEmail: string;
  emailEnabled: boolean;
  failureEmailEnabled: boolean;
  dailySummaryEnabled: boolean;
}

interface PasswordInputProps {
  id: string;
  label: string;
  value: string;
  autoComplete: string;
  onChange: (value: string) => void;
}

interface EmailTypeStat {
  emailType: string;
  total: number;
  enabledCount: number;
}

const defaultAccountQuery = {
  page: 1,
  pageSize: 10,
  search: '',
  emailType: 'all',
  enabled: 'all',
  todayStatus: 'all',
  sort: 'memberDays',
  order: 'asc',
};

const defaultResultQuery = {
  page: 1,
  pageSize: 20,
  name: '',
  sort: 'finishedAt',
  order: 'desc',
};

function toQuery(params: Record<string, string | number>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== '') search.set(key, String(value));
  }
  return search.toString();
}

function formatNumber(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '-';
  const text = Number(value).toFixed(digits);
  if (digits <= 0) return text;
  return text.replace(/\.?0+$/, '');
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function msUntilNextChinaMidnight(now = new Date()) {
  const chinaOffsetMs = 8 * 60 * 60 * 1000;
  const chinaNowMs = now.getTime() + chinaOffsetMs;
  const chinaNow = new Date(chinaNowMs);
  const nextMidnightMs = Date.UTC(
    chinaNow.getUTCFullYear(),
    chinaNow.getUTCMonth(),
    chinaNow.getUTCDate() + 1,
    0,
    0,
    1,
  );
  return Math.max(1000, nextMidnightMs - chinaNowMs);
}

function emailTypeLabel(value: string | null | undefined) {
  const normalized = (value || 'unknown').toLowerCase();
  const labels: Record<string, string> = {
    gmail: 'Gmail',
    qq: 'QQ',
    foxmail: 'Foxmail',
    outlook: 'Outlook',
    icloud: 'iCloud',
    yahoo: 'Yahoo',
    unknown: '未知',
  };
  return labels[normalized] ?? normalized;
}

function emailTypeGridColumns(count: number) {
  return `repeat(${Math.max(1, Math.min(count, 4))}, minmax(0, 1fr))`;
}

function todayStatusText(status: TodayStatus) {
  if (status === 'checked') return '已签到';
  if (status === 'failed') return '签到失败';
  return '未签到';
}

function todayStatusVariant(status: TodayStatus) {
  if (status === 'checked') return 'default' as const;
  if (status === 'failed') return 'destructive' as const;
  return 'secondary' as const;
}

function triggerText(value: string) {
  if (value === 'manual') return '手动';
  if (value === 'scheduled') return '自动';
  return value || '-';
}

function resultStatusText(value: string) {
  if (value === 'success') return '成功';
  if (value === 'failed') return '失败';
  return value || '-';
}

function translateErrorMessage(message: unknown): string {
  const text = String(message || '请求失败').trim();
  const exactMessages: Record<string, string> = {
    'Invalid or expired verification code': '验证码无效或已过期。',
    'Invalid request body': '请求参数无效。',
    'Invalid email or password': '邮箱或密码错误。',
    'Email already registered': '该邮箱已注册。',
    'User is disabled': '用户已被禁用。',
    'Email is not verified': '邮箱尚未验证。',
    Unauthorized: '请先登录。',
    'Admin access required': '需要管理员权限。',
    'Invalid or expired token': '验证链接无效或已过期。',
    'Invalid token': '验证链接无效。',
    'User not found': '用户不存在。',
    'Account not found': '账号不存在。',
    'Invalid account id': '账号 ID 无效。',
    'Account limit reached': '账号数量已达到上限。',
    'Invalid query': '查询参数无效。',
    'Invalid request': '请求参数无效。',
    'Current password is incorrect': '当前密码不正确。',
  };
  if (exactMessages[text]) return exactMessages[text];
  if (/verification code/i.test(text)) return '验证码无效或已过期。';
  if (/invalid .*token|expired .*token/i.test(text)) return '验证链接无效或已过期。';
  if (/failed to fetch/i.test(text)) return '网络请求失败，请检查服务是否正常运行。';
  if (/GLaDOS request failed/i.test(text)) return text.replace(/^GLaDOS request failed:\s*/i, '请求 GLaDOS 失败：');
  if (/GLaDOS returned invalid JSON/i.test(text)) return 'GLaDOS 返回数据格式不正确。';
  return text;
}

function userDisplayName(user: User | null) {
  return user?.displayName || user?.email || '-';
}

function authModeFromView(view: AppShellView): AuthMode {
  if (view === 'signup') return 'register';
  if (view === 'forgotPassword') return 'forgotPassword';
  return 'login';
}

function authPathForMode(mode: AuthMode): string {
  if (mode === 'register') return '/auth/signup';
  if (mode === 'forgotPassword') return '/auth/forgot-password';
  return '/auth/signin';
}

function userInitials(user: User | null) {
  const value = userDisplayName(user).trim();
  if (!value || value === '-') return 'U';
  const namePart = value.includes('@') ? value.split('@')[0] : value;
  return namePart.slice(0, 2).toUpperCase();
}

function serialNumber(pagination: Pagination | null, index: number) {
  return ((pagination?.page ?? 1) - 1) * (pagination?.pageSize ?? 0) + index + 1;
}

function nextSortOrder(currentSort: string, currentOrder: string, nextSort: string, defaultOrder = 'asc') {
  if (currentSort !== nextSort) return defaultOrder;
  return currentOrder === 'asc' ? 'desc' : 'asc';
}

function SelectControl({
  value,
  options,
  className,
  placeholder,
  onChange,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  className?: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={className || 'w-full'}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PasswordInputField({ id, label, value, autoComplete, onChange }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          minLength={6}
          maxLength={20}
          className="pr-10"
          required
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none"
          aria-label={visible ? '隐藏密码' : '显示密码'}
          aria-pressed={visible}
          disabled={!value}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </Field>
  );
}

interface AppShellProps {
  view: AppShellView;
}

export function AppShell({ view }: AppShellProps) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const isDashboardView = view === 'dashboard';
  const isAuthView = view === 'signin' || view === 'signup' || view === 'forgotPassword';
  const [token, setToken] = useState('');
  const [tokenReady, setTokenReady] = useState(false);
  const [themeReady, setThemeReady] = useState(false);
  const [mode, setMode] = useState<AuthMode>(authModeFromView(view));
  const [user, setUser] = useState<User | null>(null);
  const [authForm, setAuthForm] = useState({ email: '', password: '', code: '' });
  const [codeSending, setCodeSending] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [savingPassword, setSavingPassword] = useState(false);
  const [accountCookie, setAccountCookie] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [detailAccount, setDetailAccount] = useState<Account | null>(null);
  const [giftCodeAccount, setGiftCodeAccount] = useState<Account | null>(null);
  const [editAccount, setEditAccount] = useState<Account | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRemark, setEditRemark] = useState('');
  const [editCookieDraft, setEditCookieDraft] = useState('');
  const [editEnabled, setEditEnabled] = useState(false);
  const [deleteAccount, setDeleteAccount] = useState<Account | null>(null);
  const [settings, setSettings] = useState<NotificationSettings>({
    recipientEmail: '',
    emailEnabled: false,
    failureEmailEnabled: false,
    dailySummaryEnabled: false,
  });
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [emailTypeStats, setEmailTypeStats] = useState<EmailTypeStat[]>([]);
  const [savingAccountIds, setSavingAccountIds] = useState<Set<string>>(new Set());
  const [accountQuery, setAccountQuery] = useState(defaultAccountQuery);
  const [accountPagination, setAccountPagination] = useState<Pagination | null>(null);
  const [results, setResults] = useState<CheckinResult[]>([]);
  const [detailResult, setDetailResult] = useState<CheckinResult | null>(null);
  const [resultQuery, setResultQuery] = useState(defaultResultQuery);
  const [resultPagination, setResultPagination] = useState<Pagination | null>(null);

  const signedIn = Boolean(token && user);

  const api = useMemo(() => {
    return async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers);
      if (options.body !== undefined) headers.set('content-type', 'application/json');
      if (token) headers.set('authorization', `Bearer ${token}`);
      const init: RequestInit = { ...options, headers };
      if ((options.method ?? 'GET').toUpperCase() === 'GET') {
        init.cache = 'no-store';
      }
      const response = await fetch(`${getApiBase()}${path}`, init);
      if (response.status === 204) return null as T;
      const body = await response.json();
      if (!response.ok) throw new Error(translateErrorMessage(body.error || '请求失败'));
      return body as T;
    };
  }, [token]);

  function notify(text: string, variant: 'default' | 'destructive' = 'default') {
    if (variant === 'destructive') {
      toast.error(text);
      return;
    }

    toast.success(text);
  }

  async function loadDashboard() {
    const accountPath = `/glados-accounts?${toQuery(accountQuery)}`;
    const resultPath = `/checkin-results?${toQuery(resultQuery)}`;
    const [me, accountBody, settingsBody, resultBody] = await Promise.all([
      api<{ user: User | null }>('/auth/me'),
      api<{ accounts: Account[]; emailTypeStats: EmailTypeStat[]; pagination: Pagination }>(accountPath),
      api<{ settings: NotificationSettings | null }>('/notification-settings'),
      api<{ results: CheckinResult[]; pagination: Pagination }>(resultPath),
    ]);
    setUser(me.user);
    setAccounts(accountBody.accounts);
    setEmailTypeStats(accountBody.emailTypeStats);
    setAccountPagination(accountBody.pagination);
    setResults(resultBody.results);
    setResultPagination(resultBody.pagination);
    if (settingsBody.settings) setSettings(settingsBody.settings);
  }

  async function loadAccounts() {
    const accountPath = `/glados-accounts?${toQuery(accountQuery)}`;
    const accountBody = await api<{ accounts: Account[]; emailTypeStats: EmailTypeStat[]; pagination: Pagination }>(accountPath);
    setAccounts(accountBody.accounts);
    setEmailTypeStats(accountBody.emailTypeStats);
    setAccountPagination(accountBody.pagination);
  }

  useEffect(() => {
    const stored = window.localStorage.getItem('token') || '';
    setToken(stored);
    setTokenReady(true);
    setThemeReady(true);
  }, []);

  useEffect(() => {
    setMode(authModeFromView(view));
  }, [view]);

  useEffect(() => {
    if (!isDashboardView || !token) return;
    loadDashboard().catch(() => {
      setToken('');
      window.localStorage.removeItem('token');
      setUser(null);
      router.replace('/auth/signin');
    });
  }, [token, accountQuery, resultQuery, isDashboardView, router]);

  useEffect(() => {
    if (!tokenReady) return;
    if (isDashboardView && !token) router.replace('/auth/signin');
  }, [tokenReady, token, isDashboardView, router]);

  useEffect(() => {
    if (isAuthView && signedIn) router.replace('/dashboard');
  }, [isAuthView, signedIn, router]);

  useEffect(() => {
    if (!isDashboardView || !signedIn) return;

    const timeout = window.setTimeout(() => {
      setAccounts((current) =>
        current.map((account) => ({
          ...account,
          todayCheckinStatus: 'not_checked',
          todayCheckinMessage: null,
          todayCheckinAt: null,
          canCheckin: account.enabled,
        })),
      );
      loadDashboard().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        notify(`跨天刷新失败：${message}`, 'destructive');
      });
    }, msUntilNextChinaMidnight());

    return () => window.clearTimeout(timeout);
  }, [isDashboardView, signedIn, accountQuery, resultQuery]);

  async function requestRegisterCode() {
    if (!authForm.email) {
      notify('请先填写邮箱。', 'destructive');
      return;
    }
    setCodeSending(true);
    try {
      await api(mode === 'forgotPassword' ? '/auth/password-reset-code' : '/auth/register-code', {
        method: 'POST',
        body: JSON.stringify({ email: authForm.email }),
      });
      notify(mode === 'forgotPassword' ? '找回密码验证码已发送，请检查邮箱。' : '验证码已发送，请检查邮箱。');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    } finally {
      setCodeSending(false);
    }
  }

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    try {
      if (mode === 'register') {
        await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify(authForm),
        });
        notify('注册成功，请登录。');
        router.replace('/auth/signin');
        return;
      }
      if (mode === 'forgotPassword') {
        const body = await api<{ ok: boolean; message?: string }>('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify(authForm),
        });
        notify(body.message || '密码已重置，请重新登录。');
        setAuthForm({ email: authForm.email, password: '', code: '' });
        router.replace('/auth/signin');
        return;
      }
      const body = await api<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: authForm.email, password: authForm.password }),
      });
      setToken(body.token);
      setUser(body.user);
      window.localStorage.setItem('token', body.token);
      router.replace('/dashboard');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    }
  }

  async function addAccount(event: FormEvent) {
    event.preventDefault();
    if (addingAccount) return;

    setAddingAccount(true);
    try {
      const body = await api<{ account: Account }>('/glados-accounts', {
        method: 'POST',
        body: JSON.stringify({ cookie: accountCookie }),
      });
      setAccountCookie('');
      const text = `首次添加成功：${body.account.displayName}`;
      notify(text);
      await loadDashboard();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const text = message.includes('已添加') ? message : `添加失败：${message}`;
      notify(text, 'destructive');
    } finally {
      setAddingAccount(false);
    }
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/notification-settings', {
        method: 'PATCH',
        body: JSON.stringify(settings),
      });
      notify('设置已保存。');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    try {
      const body = await api<{ ok: boolean; message?: string; user: User }>('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: profileDisplayName.trim() || null }),
      });
      setUser(body.user);
      setProfileOpen(false);
      notify(body.message || '个人资料已保存。');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    }
  }

  function openProfile() {
    setProfileDisplayName(user?.displayName || '');
    setProfileOpen(true);
  }

  function openPasswordDialog() {
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPasswordOpen(true);
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      notify('两次输入的新密码不一致。', 'destructive');
      return;
    }
    setSavingPassword(true);
    try {
      const body = await api<{ ok: boolean; message?: string }>('/auth/password', {
        method: 'PATCH',
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      });
      notify(body.message || '密码已修改。');
      setPasswordOpen(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    } finally {
      setSavingPassword(false);
    }
  }

  function toggleTheme() {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }

  function sortAccounts(sort: string, defaultOrder = 'asc') {
    setAccountQuery((current) => ({
      ...current,
      page: 1,
      sort,
      order: nextSortOrder(current.sort, current.order, sort, defaultOrder),
    }));
  }

  function sortResults(sort: string, defaultOrder = 'asc') {
    setResultQuery((current) => ({
      ...current,
      page: 1,
      sort,
      order: nextSortOrder(current.sort, current.order, sort, defaultOrder),
    }));
  }

  async function accountAction(account: Account, action: string) {
    try {
      if (action === 'checkin') {
        const body = await api<{ message?: string }>(`/glados-accounts/${account.id}/checkin`, {
          method: 'POST',
          body: '{}',
        });
        notify(body.message || '签到完成。');
      }
      if (action === 'status') {
        await api(`/glados-accounts/${account.id}/status`, { method: 'POST', body: '{}' });
        notify('账号状态已刷新。');
      }
      await loadDashboard();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    }
  }

  async function setAccountEnabled(account: Account, enabled: boolean) {
    setSavingAccountIds((current) => new Set(current).add(account.id));
    const previousAccounts = accounts;
    setAccounts((current) =>
      current.map((item) =>
        item.id === account.id
          ? {
              ...item,
              enabled,
              canCheckin: enabled && item.todayCheckinStatus !== 'checked',
            }
          : item,
      ),
    );

    try {
      const body = await api<{ ok: boolean; message?: string; account: Account }>(`/glados-accounts/${account.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
      setAccounts((current) => current.map((item) => (item.id === body.account.id ? body.account : item)));
      notify(body.message || (enabled ? '账号已启用。' : '账号已停用。'));
    } catch (error) {
      setAccounts(previousAccounts);
      const message = error instanceof Error ? error.message : String(error);
      notify(`状态更新失败：${message}`, 'destructive');
      return;
    } finally {
      setSavingAccountIds((current) => {
        const next = new Set(current);
        next.delete(account.id);
        return next;
      });
    }

    loadAccounts().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      notify(`账号状态已保存，列表刷新失败：${message}`);
    });
  }

  async function saveAccountEdit(event: FormEvent) {
    event.preventDefault();
    if (!editAccount) return;
    const displayName = editDisplayName.trim();
    if (!displayName) {
      notify('账号名称不能为空。', 'destructive');
      return;
    }

    const body: { displayName: string; remark: string | null; enabled: boolean; cookie?: string } = {
      displayName,
      remark: editRemark.trim() || null,
      enabled: editEnabled,
    };
    if (editCookieDraft.trim()) body.cookie = editCookieDraft.trim();

    try {
      const response = await api<{ ok: boolean; message?: string; account: Account }>(`/glados-accounts/${editAccount.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setAccounts((current) => current.map((item) => (item.id === response.account.id ? response.account : item)));
      setDetailAccount((current) => (current?.id === response.account.id ? response.account : current));
      notify(response.message || '账号已更新。');
      setEditAccount(null);
      setEditDisplayName('');
      setEditRemark('');
      setEditCookieDraft('');
      await loadDashboard();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    }
  }

  async function deleteSelectedAccount() {
    if (!deleteAccount) return;
    try {
      await api(`/glados-accounts/${deleteAccount.id}`, { method: 'DELETE' });
      notify('账号已删除。');
      setDeleteAccount(null);
      await loadDashboard();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'destructive');
    }
  }

  function logout() {
    setToken('');
    setUser(null);
    window.localStorage.removeItem('token');
    router.replace('/auth/signin');
  }

  if (isDashboardView && !signedIn) {
    return (
      <main className="grid min-h-screen place-items-center px-4 py-10 text-sm text-muted-foreground">
        正在进入控制台...
      </main>
    );
  }

  if (isAuthView && signedIn) {
    return (
      <main className="grid min-h-screen place-items-center px-4 py-10 text-sm text-muted-foreground">
        正在跳转...
      </main>
    );
  }

  return (
    <main className={isDashboardView ? 'min-h-screen' : 'grid min-h-screen place-items-center px-4 py-10'}>
      {isDashboardView && (
      <header className="sticky top-0 z-50 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4">
          <div>
            <h1 className="text-xl font-semibold">景屹小卖铺 GLaDOS 自动签到</h1>
            <p className="text-sm text-muted-foreground">多账号自动签到与邮件提醒</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={resolvedTheme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              onClick={toggleTheme}
            >
              {themeReady && resolvedTheme === 'dark' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="rounded-full outline-none ring-offset-background transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  aria-label="打开用户菜单"
                >
                  <Avatar className="size-8 border">
                    <AvatarFallback>{userInitials(user)}</AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>
                  <div className="grid gap-0.5">
                    <span className="truncate text-sm font-medium">{userDisplayName(user)}</span>
                    <span className="truncate text-xs font-normal text-muted-foreground">{user?.email}</span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={openProfile}>
                  <UserRound className="h-4 w-4" />
                  个人中心
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={openPasswordDialog}>
                  <KeyRound className="h-4 w-4" />
                  修改密码
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={logout}>
                  <LogOut className="h-4 w-4" />
                  退出
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      )}

      <div className={isDashboardView ? 'mx-auto grid w-full max-w-7xl min-w-0 gap-6 px-5 py-8' : 'w-full'}>
        {isAuthView ? (
          <LoginForm
            mode={mode}
            value={authForm}
            codeSending={codeSending}
            onModeChange={(value) => {
              router.push(authPathForMode(value));
            }}
            onForgotPassword={() => router.push('/auth/forgot-password')}
            onValueChange={setAuthForm}
            onSubmit={submitAuth}
            onRequestCode={requestRegisterCode}
            className="mx-auto w-full max-w-md"
          />
        ) : (
          <>
            <section className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">{user?.email}</h2>
                <p className="text-sm text-muted-foreground">{user?.role === 'admin' ? '管理员' : '普通用户'}</p>
              </div>
              <Button variant="outline" onClick={() => loadDashboard()}>
                <RefreshCw className="h-4 w-4" />
                刷新
              </Button>
            </section>

            {emailTypeStats.length > 0 && (
              <section
                className="grid min-w-0 gap-4"
                style={{ gridTemplateColumns: emailTypeGridColumns(emailTypeStats.length) }}
              >
                {emailTypeStats.map((stat) => (
                  <Card key={stat.emailType} size="sm">
                    <CardHeader>
                      <CardDescription>邮箱类型</CardDescription>
                      <CardTitle>{emailTypeLabel(stat.emailType)}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-semibold">{stat.total}</div>
                      <div className="mt-1 text-xs text-muted-foreground">启用 {stat.enabledCount} 个</div>
                    </CardContent>
                  </Card>
                ))}
              </section>
            )}

            <section className="grid min-w-0 items-stretch gap-6 lg:grid-cols-2">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>添加 GLaDOS 账号</CardTitle>
                  <CardDescription>显示名称会从官方状态接口自动获取。</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1">
                  <form className="flex flex-1" onSubmit={addAccount} aria-busy={addingAccount}>
                    <FieldGroup className="flex-1">
                      <Field className="flex-1">
                        <FieldLabel htmlFor="account-cookie">GLaDOS Cookie</FieldLabel>
                        <Textarea
                          id="account-cookie"
                          className="min-h-40 resize-y lg:min-h-[210px] lg:flex-1 lg:field-sizing-fixed"
                          placeholder="koa:sess=...; koa:sess.sig=..."
                          value={accountCookie}
                          onChange={(event) => setAccountCookie(event.target.value)}
                          disabled={addingAccount}
                          required
                        />
                        <FieldDescription>保存前会调用官方状态接口，显示名称自动使用官方邮箱。</FieldDescription>
                      </Field>
                      <Field>
                        <Button type="submit" disabled={addingAccount}>
                          {addingAccount ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <KeyRound className="h-4 w-4" />
                          )}
                          {addingAccount ? '添加中...' : '添加账号'}
                        </Button>
                      </Field>
                    </FieldGroup>
                  </form>
                </CardContent>
              </Card>

              <Card className="h-full">
                <CardHeader>
                  <CardTitle>邮件提醒</CardTitle>
                  <CardDescription>平台 SMTP 统一发送失败提醒和每日摘要。</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={saveSettings}>
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor="recipient-email">收件邮箱</FieldLabel>
                        <Input
                          id="recipient-email"
                          type="email"
                          placeholder="name@example.com"
                          value={settings.recipientEmail}
                          onChange={(event) => setSettings({ ...settings, recipientEmail: event.target.value })}
                          required
                        />
                      </Field>
                      <div className="grid gap-2">
                        {[
                          ['emailEnabled', '启用邮件', '关闭后不发送任何邮件通知。'],
                          ['failureEmailEnabled', '失败即时提醒', '签到失败后立即发送邮件。'],
                          ['dailySummaryEnabled', '每日摘要', '每天汇总发送一次签到结果。'],
                        ].map(([key, label, description]) => (
                          <label
                            key={key}
                            className="flex items-center justify-between gap-4 rounded-lg border bg-background px-3 py-2 text-sm"
                          >
                            <span>
                              <span className="block font-medium">{label}</span>
                              <span className="text-muted-foreground">{description}</span>
                            </span>
                            <Switch
                              checked={Boolean(settings[key as keyof NotificationSettings])}
                              onCheckedChange={(checked) => setSettings({ ...settings, [key]: checked })}
                            />
                          </label>
                        ))}
                      </div>
                      <Field>
                        <Button type="submit">
                          <Bell className="h-4 w-4" />
                          保存设置
                        </Button>
                      </Field>
                    </FieldGroup>
                  </form>
                </CardContent>
              </Card>
            </section>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>GLaDOS 账号</CardTitle>
              </CardHeader>
              <CardContent className="grid min-w-0 gap-5">
                <form
                  className="grid min-w-0 gap-2 md:grid-cols-[2fr_repeat(3,minmax(0,1fr))_auto_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setAccountQuery({ ...accountQuery, page: 1 });
                  }}
                >
                  <Input
                    placeholder="搜索邮箱、名称、备注、Plan、邮箱类型"
                    value={accountQuery.search}
                    onChange={(event) => setAccountQuery({ ...accountQuery, search: event.target.value })}
                  />
                  <SelectControl
                    value={accountQuery.emailType}
                    onChange={(value) => setAccountQuery({ ...accountQuery, page: 1, emailType: value })}
                    options={[
                      { value: 'all', label: '全部邮箱类型' },
                      ...emailTypeStats.map((stat) => ({
                        value: stat.emailType,
                        label: emailTypeLabel(stat.emailType),
                      })),
                    ]}
                  />
                  <SelectControl
                    value={accountQuery.enabled}
                    onChange={(value) => setAccountQuery({ ...accountQuery, enabled: value })}
                    options={[
                      { value: 'all', label: '全部启停' },
                      { value: 'enabled', label: '仅启用' },
                      { value: 'disabled', label: '仅停用' },
                    ]}
                  />
                  <SelectControl
                    value={accountQuery.todayStatus}
                    onChange={(value) => setAccountQuery({ ...accountQuery, todayStatus: value })}
                    options={[
                      { value: 'all', label: '全部签到' },
                      { value: 'checked', label: '已签到' },
                      { value: 'failed', label: '签到失败' },
                      { value: 'not_checked', label: '未签到' },
                    ]}
                  />
                  <Button type="submit">
                    <Search className="h-4 w-4" />
                    查询
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setAccountQuery(defaultAccountQuery)}>
                    重置
                  </Button>
                </form>

                <div className="min-w-0 overflow-x-auto rounded-xl border p-2">
                  <Table className="min-w-[1120px] table-fixed">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-14">序号</TableHead>
                        <SortableTableHead
                          className="w-72"
                          label="账号"
                          sortKey="displayName"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <SortableTableHead
                          className="w-28"
                          label="Plan"
                          sortKey="plan"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <SortableTableHead
                          className="w-32"
                          align="right"
                          label="会员天数"
                          sortKey="memberDays"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <SortableTableHead
                          className="w-28"
                          label="邮箱类型"
                          sortKey="emailType"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <SortableTableHead
                          className="w-32"
                          align="right"
                          label="积分"
                          sortKey="points"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <SortableTableHead
                          className="w-20"
                          align="center"
                          label="状态"
                          sortKey="enabled"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <SortableTableHead
                          className="w-28"
                          label="今日签到"
                          sortKey="todayStatus"
                          currentSort={accountQuery.sort}
                          currentOrder={accountQuery.order}
                          onSort={sortAccounts}
                        />
                        <TableHead className="sticky right-0 z-10 w-16 bg-card text-right shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]">
                          操作
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accounts.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                            没有匹配的 GLaDOS 账号。
                          </TableCell>
                        </TableRow>
                      ) : (
                        accounts.map((account, index) => (
                          <TableRow key={account.id}>
                            <TableCell className="text-muted-foreground">
                              {serialNumber(accountPagination, index)}
                            </TableCell>
                            <TableCell className="font-medium whitespace-normal">
                              <div className="min-w-0">
                                <div className="break-all">{account.displayName}</div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary">{account.plan ?? '-'}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {formatNumber(account.memberDays)} 天
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">{emailTypeLabel(account.emailType)}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {formatNumber(account.points, 0)}
                            </TableCell>
                            <TableCell className="text-center">
                              <Switch
                                size="sm"
                                checked={account.enabled}
                                disabled={savingAccountIds.has(account.id)}
                                aria-label={`${account.enabled ? '停用' : '启用'} ${account.displayName}`}
                                onCheckedChange={(checked) => setAccountEnabled(account, checked)}
                              />
                            </TableCell>
                            <TableCell>
                              <Badge className="w-fit" variant={todayStatusVariant(account.todayCheckinStatus)}>
                                {todayStatusText(account.todayCheckinStatus)}
                              </Badge>
                            </TableCell>
                            <TableCell className="sticky right-0 z-10 bg-card text-right shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={`${account.displayName} 操作`}>
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onSelect={() => setDetailAccount(account)}>
                                    <Eye className="h-4 w-4" />
                                    查看详情
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() => {
                                      setEditAccount(account);
                                      setEditDisplayName(account.displayName);
                                      setEditRemark(account.remark || '');
                                      setEditEnabled(account.enabled);
                                      setEditCookieDraft('');
                                    }}
                                  >
                                    <Pencil className="h-4 w-4" />
                                    编辑
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  {account.canCheckin && (
                                    <DropdownMenuItem onSelect={() => accountAction(account, 'checkin')}>
                                      <CheckCircle2 className="h-4 w-4" />
                                      立即签到
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem onSelect={() => accountAction(account, 'status')}>
                                    <RefreshCw className="h-4 w-4" />
                                    刷新状态
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => setGiftCodeAccount(account)}>
                                    <Gift className="h-4 w-4" />
                                    礼品码
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleteAccount(account)}>
                                    <Trash2 className="h-4 w-4" />
                                    删除
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
                <PaginationBar
                  pagination={accountPagination}
                  sizes={[10, 20, 50, 100]}
                  onPage={(page) => setAccountQuery({ ...accountQuery, page })}
                  onSize={(pageSize) => setAccountQuery({ ...accountQuery, page: 1, pageSize })}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>签到记录</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-5">
                <form
                  className="grid gap-2 md:grid-cols-[minmax(240px,1fr)_auto_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setResultQuery({ ...resultQuery, page: 1 });
                  }}
                >
                  <Input
                    placeholder="按账号名称查询"
                    value={resultQuery.name}
                    onChange={(event) => setResultQuery({ ...resultQuery, name: event.target.value })}
                  />
                  <Button type="submit">
                    <Search className="h-4 w-4" />
                    查询
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setResultQuery(defaultResultQuery)}>
                    重置
                  </Button>
                </form>
                <div className="min-w-0 overflow-x-auto rounded-xl border p-2">
                  <Table className="min-w-[720px] table-fixed">
                    <TableHeader>
                      <TableRow>
                        <SortableTableHead
                          className="w-72"
                          label="账号"
                          sortKey="accountName"
                          currentSort={resultQuery.sort}
                          currentOrder={resultQuery.order}
                          onSort={sortResults}
                        />
                        <SortableTableHead
                          className="w-24"
                          label="类型"
                          sortKey="triggerType"
                          currentSort={resultQuery.sort}
                          currentOrder={resultQuery.order}
                          onSort={sortResults}
                        />
                        <SortableTableHead
                          className="w-28"
                          label="状态"
                          sortKey="status"
                          currentSort={resultQuery.sort}
                          currentOrder={resultQuery.order}
                          onSort={sortResults}
                        />
                        <SortableTableHead
                          className="w-44"
                          label="签到时间"
                          sortKey="finishedAt"
                          currentSort={resultQuery.sort}
                          currentOrder={resultQuery.order}
                          defaultOrder="desc"
                          onSort={sortResults}
                        />
                        <TableHead className="sticky right-0 z-10 w-16 bg-card text-right shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]">
                          操作
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {results.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                            暂无签到记录。
                          </TableCell>
                        </TableRow>
                      ) : (
                        results.map((result) => (
                          <TableRow key={result.id}>
                            <TableCell className="font-medium whitespace-normal">{result.accountName}</TableCell>
                            <TableCell>{triggerText(result.triggerType)}</TableCell>
                            <TableCell>
                              <Badge variant={result.status === 'success' ? 'default' : 'destructive'}>
                                {resultStatusText(result.status)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {formatDateTime(result.finishedAt)}
                            </TableCell>
                            <TableCell className="sticky right-0 z-10 bg-card text-right shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={`${result.accountName} 签到记录操作`}>
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onSelect={() => setDetailResult(result)}>
                                    <Eye className="h-4 w-4" />
                                    查看详情
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
                <PaginationBar
                  pagination={resultPagination}
                  sizes={[20, 50, 100]}
                  onPage={(page) => setResultQuery({ ...resultQuery, page })}
                  onSize={(pageSize) => setResultQuery({ ...resultQuery, page: 1, pageSize })}
                />
              </CardContent>
            </Card>
          </>
        )}
      </div>
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>个人中心</DialogTitle>
            <DialogDescription>编辑你的平台个人资料。</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveProfile}>
            <FieldGroup>
              <div className="flex items-center gap-3 rounded-lg border bg-background p-3">
                <Avatar className="size-10 border">
                  <AvatarFallback>{userInitials(user)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{userDisplayName(user)}</div>
                  <div className="truncate text-xs text-muted-foreground">{user?.email}</div>
                </div>
              </div>
              <Field>
                <FieldLabel htmlFor="profile-display-name">显示名称</FieldLabel>
                <Input
                  id="profile-display-name"
                  value={profileDisplayName}
                  onChange={(event) => setProfileDisplayName(event.target.value)}
                  maxLength={80}
                  placeholder="不填写则使用邮箱"
                />
                <FieldDescription>用于右上角头像菜单展示，不影响登录邮箱。</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="profile-email">登录邮箱</FieldLabel>
                <Input id="profile-email" value={user?.email || ''} disabled readOnly />
              </Field>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">取消</Button>
                </DialogClose>
                <Button type="submit">保存</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={passwordOpen}
        onOpenChange={(open) => {
          setPasswordOpen(open);
          if (!open) {
            setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>修改密码</DialogTitle>
            <DialogDescription>修改当前登录账号的密码。</DialogDescription>
          </DialogHeader>
          <form onSubmit={savePassword}>
            <FieldGroup>
              <PasswordInputField
                id="current-password"
                label="当前密码"
                value={passwordForm.currentPassword}
                autoComplete="current-password"
                onChange={(currentPassword) => setPasswordForm((current) => ({ ...current, currentPassword }))}
              />
              <PasswordInputField
                id="new-password"
                label="新密码"
                value={passwordForm.newPassword}
                autoComplete="new-password"
                onChange={(newPassword) => setPasswordForm((current) => ({ ...current, newPassword }))}
              />
              <PasswordInputField
                id="confirm-password"
                label="确认新密码"
                value={passwordForm.confirmPassword}
                autoComplete="new-password"
                onChange={(confirmPassword) => setPasswordForm((current) => ({ ...current, confirmPassword }))}
              />
              <FieldDescription>密码长度为 6 到 20 位。修改成功后，请下次登录使用新密码。</FieldDescription>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline" disabled={savingPassword}>取消</Button>
                </DialogClose>
                <Button type="submit" disabled={savingPassword}>
                  {savingPassword ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      保存中...
                    </>
                  ) : (
                    '保存'
                  )}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      {signedIn && giftCodeAccount && (
        <GiftCodesDialog
          key={giftCodeAccount.id}
          account={giftCodeAccount}
          api={api}
          onClose={() => setGiftCodeAccount(null)}
        />
      )}

      <Dialog open={Boolean(detailResult)} onOpenChange={(open) => !open && setDetailResult(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>签到详情</DialogTitle>
            <DialogDescription>{detailResult?.accountName || '签到记录'}</DialogDescription>
          </DialogHeader>
          {detailResult && (
            <div className="grid gap-3 sm:grid-cols-2">
              <DetailItem label="账号" value={detailResult.accountName} />
              <DetailItem label="状态" value={resultStatusText(detailResult.status)} />
              <DetailItem label="签到日期" value={detailResult.checkinDay} />
              <DetailItem label="触发类型" value={triggerText(detailResult.triggerType)} />
              <DetailItem label="剩余天数" value={`${detailResult.leftDays ?? '-'} 天`} />
              <DetailItem label="是否可重试" value={detailResult.retryable ? '是' : '否'} />
              <DetailItem label="开始时间" value={formatDateTime(detailResult.startedAt)} />
              <DetailItem label="完成时间" value={formatDateTime(detailResult.finishedAt)} />
              <DetailItem label="创建时间" value={formatDateTime(detailResult.createdAt)} />
              <DetailItem label="账号 ID" value={detailResult.accountId} />
              <DetailItem className="sm:col-span-2" label="消息" value={detailResult.message || '-'} />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detailAccount)} onOpenChange={(open) => !open && setDetailAccount(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>账号详情</DialogTitle>
            <DialogDescription>{detailAccount?.displayName || 'GLaDOS 账号'}</DialogDescription>
          </DialogHeader>
          {detailAccount && (
            <div className="grid gap-3 sm:grid-cols-2">
              <DetailItem label="邮箱" value={detailAccount.gladosEmail || '-'} />
              <DetailItem label="邮箱类型" value={emailTypeLabel(detailAccount.emailType)} />
              <DetailItem label="名称" value={detailAccount.displayName} />
              <DetailItem label="User ID" value={detailAccount.gladosUserId || '-'} />
              <DetailItem label="Plan" value={String(detailAccount.plan ?? '-')} />
              <DetailItem label="VIP 原始值" value={detailAccount.vip ?? '-'} />
              <DetailItem label="会员天数" value={`${formatNumber(detailAccount.memberDays)} 天`} />
              <DetailItem label="积分" value={formatNumber(detailAccount.points, 0)} />
              <DetailItem label="今日签到" value={todayStatusText(detailAccount.todayCheckinStatus)} />
              <DetailItem label="今日签到时间" value={formatDateTime(detailAccount.todayCheckinAt)} />
              <DetailItem label="最近签到时间" value={formatDateTime(detailAccount.lastCheckinAt)} />
              <DetailItem label="最近奖励" value={`${formatNumber(detailAccount.lastCheckinReward, 0)} Points`} />
              <DetailItem label="官方状态刷新时间" value={formatDateTime(detailAccount.lastStatusCheckedAt)} />
              <DetailItem label="添加时间" value={formatDateTime(detailAccount.createdAt)} />
              <DetailItem label="更新时间" value={formatDateTime(detailAccount.updatedAt)} />
              <DetailItem className="sm:col-span-2" label="备注" value={detailAccount.remark || '-'} />
              <DetailItem className="sm:col-span-2" label="今日签到消息" value={detailAccount.todayCheckinMessage || '-'} />
              <DetailItem className="sm:col-span-2" label="最近结果" value={detailAccount.lastMessage || '-'} />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editAccount)}
        onOpenChange={(open) => {
          if (!open) {
            setEditAccount(null);
            setEditDisplayName('');
            setEditRemark('');
            setEditCookieDraft('');
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>编辑 GLaDOS 账号</DialogTitle>
            <DialogDescription>
              {editAccount ? `编辑 ${editAccount.displayName} 的状态或 Cookie。` : '编辑 GLaDOS 账号。'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveAccountEdit}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="edit-display-name">账号名称</FieldLabel>
                <Input
                  id="edit-display-name"
                  value={editDisplayName}
                  onChange={(event) => setEditDisplayName(event.target.value)}
                  maxLength={100}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="edit-remark">备注</FieldLabel>
                <Textarea
                  id="edit-remark"
                  value={editRemark}
                  onChange={(event) => setEditRemark(event.target.value)}
                  maxLength={500}
                  placeholder="可填写用途、归属人、到期提醒等备注"
                />
              </Field>
              <Field>
                <FieldLabel>自动签到状态</FieldLabel>
                <div className="flex items-center justify-between rounded-lg border bg-background px-3 py-2">
                  <span className="text-sm text-muted-foreground">{editEnabled ? '启用' : '停用'}</span>
                  <Switch checked={editEnabled} onCheckedChange={setEditEnabled} />
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="edit-cookie">新的 GLaDOS Cookie</FieldLabel>
                <Textarea
                  id="edit-cookie"
                  value={editCookieDraft}
                  onChange={(event) => setEditCookieDraft(event.target.value)}
                  placeholder="不修改 Cookie 可留空"
                />
                <FieldDescription>填写后会重新校验账号身份并刷新官方状态。</FieldDescription>
              </Field>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">取消</Button>
                </DialogClose>
                <Button type="submit">保存</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteAccount)}
        onOpenChange={(open) => {
          if (!open) setDeleteAccount(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <Trash2 className="h-5 w-5" />
            </AlertDialogMedia>
            <AlertDialogTitle>删除 GLaDOS 账号</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteAccount
                ? `确认删除 ${deleteAccount.displayName}？删除后该账号不会继续自动签到。`
                : '确认删除该账号？删除后该账号不会继续自动签到。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deleteSelectedAccount}>
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </main>
  );
}

function PaginationBar({
  pagination,
  sizes,
  onPage,
  onSize,
}: {
  pagination: Pagination | null;
  sizes: number[];
  onPage: (page: number) => void;
  onSize: (pageSize: number) => void;
}) {
  if (!pagination) return null;
  const start = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(pagination.total, pagination.page * pagination.pageSize);
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 text-right text-sm text-muted-foreground">
      <span>
        {start}-{end} / {pagination.total} 条 · 第 {pagination.page} / {pagination.totalPages} 页
      </span>
      <label className="inline-flex items-center gap-2">
        每页
        <SelectControl
          className="w-28"
          value={String(pagination.pageSize)}
          onChange={(value) => onSize(Number(value))}
          options={sizes.map((size) => ({ value: String(size), label: `${size} 条` }))}
        />
      </label>
      <Button variant="outline" disabled={!pagination.hasPrev} onClick={() => onPage(pagination.page - 1)}>
        上一页
      </Button>
      <Button variant="outline" disabled={!pagination.hasNext} onClick={() => onPage(pagination.page + 1)}>
        下一页
      </Button>
    </div>
  );
}

function SortableTableHead({
  className = '',
  label,
  sortKey,
  currentSort,
  currentOrder,
  defaultOrder = 'asc',
  align = 'left',
  onSort,
}: {
  className?: string;
  label: string;
  sortKey: string;
  currentSort: string;
  currentOrder: string;
  defaultOrder?: string;
  align?: 'left' | 'center' | 'right';
  onSort: (sort: string, defaultOrder?: string) => void;
}) {
  const active = currentSort === sortKey;
  const Icon = active ? (currentOrder === 'asc' ? ArrowUp : ArrowDown) : ChevronsUpDown;
  const justify = align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';

  return (
    <TableHead className={className} aria-sort={active ? (currentOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        className={`flex w-full items-center gap-1 text-inherit transition-colors hover:text-foreground ${justify}`}
        onClick={() => onSort(sortKey, defaultOrder)}
      >
        <span>{label}</span>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </button>
    </TableHead>
  );
}

function DetailItem({
  label,
  value,
  className = '',
}: {
  label: string;
  value: string | number;
  className?: string;
}) {
  return (
    <div className={`min-w-0 rounded-lg border bg-background px-3 py-2 ${className}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-all text-sm font-medium">{value}</div>
    </div>
  );
}
