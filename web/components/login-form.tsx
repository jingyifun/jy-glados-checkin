"use client"

import { AlertCircle, Eye, EyeOff, GalleryVerticalEnd, Loader2, Mail } from "lucide-react"
import * as React from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export type LoginFormMode = "login" | "register" | "forgotPassword"

interface AuthFormValue {
  email: string
  password: string
  code: string
}

interface LoginFormProps extends Omit<React.ComponentProps<"div">, "onSubmit"> {
  mode: LoginFormMode
  value: AuthFormValue
  message?: string
  messageVariant?: "default" | "destructive"
  codeSending?: boolean
  onModeChange: (mode: LoginFormMode) => void
  onValueChange: (value: AuthFormValue) => void
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  onRequestCode: () => void
  onForgotPassword: () => void
}

export function LoginForm({
  className,
  mode,
  value,
  message,
  messageVariant = "default",
  codeSending = false,
  onModeChange,
  onValueChange,
  onSubmit,
  onRequestCode,
  onForgotPassword,
  ...props
}: LoginFormProps) {
  const isRegister = mode === "register"
  const isForgotPassword = mode === "forgotPassword"
  const needsCode = isRegister || isForgotPassword
  const submitText = isRegister ? "注册" : isForgotPassword ? "重置密码" : "登录"
  const [passwordVisible, setPasswordVisible] = React.useState(false)

  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <form onSubmit={onSubmit}>
        <FieldGroup>
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="flex flex-col items-center gap-2 font-medium">
              <div className="flex size-8 items-center justify-center rounded-md">
                <GalleryVerticalEnd className="size-6" />
              </div>
              <span className="sr-only">景屹小卖铺 GLaDOS 自动签到</span>
            </div>
            <h1 className="text-xl font-bold">
              {isRegister
                ? "创建景屹小卖铺 GLaDOS 自动签到账号"
                : isForgotPassword
                  ? "找回密码"
                  : "登录 景屹小卖铺 GLaDOS 自动签到"}
            </h1>
            <FieldDescription>
              {isForgotPassword ? "输入邮箱验证码后重置密码。" : isRegister ? "已有账号？" : "还没有账号？"}{" "}
              <button
                type="button"
                className="underline underline-offset-4 hover:text-primary"
                onClick={() => onModeChange(isRegister || isForgotPassword ? "login" : "register")}
              >
                {isRegister || isForgotPassword ? "返回登录" : "注册"}
              </button>
            </FieldDescription>
          </div>

          {message && (
            <Alert variant={messageVariant}>
              <AlertCircle className="size-4" />
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}

          <Field>
            <FieldLabel htmlFor={`${mode}-email`}>邮箱</FieldLabel>
            <Input
              id={`${mode}-email`}
              type="email"
              autoComplete="email"
              value={value.email}
              onChange={(event) => onValueChange({ ...value, email: event.target.value })}
              required
            />
          </Field>

          <Field>
            <div className="flex items-center justify-between gap-3">
              <FieldLabel htmlFor={`${mode}-password`}>
                {isForgotPassword ? "新密码" : "密码"}
              </FieldLabel>
              {!isRegister && !isForgotPassword && (
                <button
                  type="button"
                  className="text-sm text-muted-foreground underline underline-offset-4 hover:text-primary"
                  onClick={onForgotPassword}
                >
                  忘记密码？
                </button>
              )}
            </div>
            <div className="relative">
              <Input
                id={`${mode}-password`}
                type={passwordVisible ? "text" : "password"}
                autoComplete={isRegister || isForgotPassword ? "new-password" : "current-password"}
                minLength={6}
                maxLength={20}
                value={value.password}
                onChange={(event) => onValueChange({ ...value, password: event.target.value })}
                className="pr-10"
                required
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none"
                aria-label={passwordVisible ? "隐藏密码" : "显示密码"}
                aria-pressed={passwordVisible}
                onClick={() => setPasswordVisible((current) => !current)}
                disabled={!value.password}
              >
                {passwordVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>

          {needsCode && (
            <Field>
              <FieldLabel htmlFor={`${mode}-code`}>
                {isForgotPassword ? "找回密码验证码" : "邮箱验证码"}
              </FieldLabel>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  id={`${mode}-code`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  value={value.code}
                  onChange={(event) => onValueChange({ ...value, code: event.target.value })}
                  required
                />
                <Button type="button" variant="outline" onClick={onRequestCode} disabled={codeSending}>
                  {codeSending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                  获取验证码
                </Button>
              </div>
            </Field>
          )}

          <Field>
            <Button type="submit">{submitText}</Button>
          </Field>

          <FieldSeparator>或</FieldSeparator>

          <Field>
            <Button
              variant="outline"
              type="button"
              onClick={() => onModeChange(isRegister || isForgotPassword ? "login" : "register")}
            >
              {isRegister || isForgotPassword ? "使用已有账号登录" : "使用邮箱验证码注册"}
            </Button>
          </Field>
        </FieldGroup>
      </form>
      <FieldDescription className="px-6 text-center">
        {isForgotPassword
          ? "重置完成后请使用新密码登录。"
          : "注册即表示你确认只添加和管理自己有权使用的 GLaDOS 账号。"}
      </FieldDescription>
    </div>
  )
}
