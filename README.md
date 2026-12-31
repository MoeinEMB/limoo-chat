<div align="center">
  <img src="./public/favicon.svg" alt="Limoo Chat Logo" width="84" height="84" />
  <h1>لیمو چت — Limoo Chat</h1>
  <p>
    <strong>یک هارنس چت هوش مصنوعی سبک، فارسی (RTL)، موبایل‌فرندلی و قابل نصب به‌صورت PWA</strong><br />
    با تنها <strong>یک وابستگی اجرایی (<code>pg</code>)</strong>، سازگار با هر API استاندارد OpenAI و آماده‌ی دیپلوی رایگان روی Vercel + Neon PostgreSQL
  </p>

  <p>
    <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMoeinEMB%2Flimoo-chat&env=LLM_API_KEY,LLM_BASE_URL,DATABASE_URL,SEED_USERS_JSON,SESSION_SECRET&project-name=limoo-chat&repository-name=limoo-chat">
      <img src="https://vercel.com/button" alt="Deploy with Vercel" />
    </a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/License-MIT-eab308?style=flat-square" alt="MIT License" />
    <img src="https://img.shields.io/badge/Node.js-20%2B-4d7c0f?style=flat-square" alt="Node.js 20+" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Runtime_Deps-Only_pg-1b1e14?style=flat-square" alt="Only pg runtime dependency" />
    <img src="https://img.shields.io/badge/PWA-Installable-facc15?style=flat-square" alt="PWA Ready" />
  </p>
</div>

---

## ویژگی‌های کلیدی (Features)

- **رابط کاربری فارسی-بومی (RTL) با تم لیمویی روشن و تاریک:** طراحی مینیمال و خلوت مشابه Claude/ChatGPT، کاملاً ریسپانسیو برای موبایل و دسکتاپ، و **قابل نصب به‌صورت PWA** روی اندروید، iOS و دسکتاپ.
- **سازگار با هر سرویس OpenAI-Compatible:** فقط `LLM_BASE_URL` و `LLM_API_KEY` را بدهید (OpenAI، OpenRouter، Groq، Together، Adaption Labs، Ollama، vLLM و…). مدل‌ها به‌صورت خودکار از `/models` خوانده می‌شوند.
- **امکانات کامل یک Web AI Harness:**
  - استریم زنده‌ی پاسخ‌ها (SSE) + نمایش بخش بازشوی «روند تحلیل مدل» برای مدل‌های استدلالی
  - تولید مجدد (`Regenerate`)، ادامه‌ی پاسخ (`Continue`)، ویرایش درون‌خطی پیام و ارسال مجدد (`Edit & Rewind`)، و انشعاب گفت‌وگو (`Branch`)
  - پین کردن و تغییر نام گفت‌وگوها، جستجوی سراسری با پالت فرمان (`Ctrl+K`)، و خروجی Markdown / JSON
  - **پیوست تصویر (Vision)** با فشرده‌سازی خودکار سمت مرورگر + **پیوست فایل متنی/کد** + پیست مستقیم اسکرین‌شات (`Ctrl+V`)
  - **جستجوی زنده‌ی وب (`web_search`)** از طریق Responses API (با fallback خودکار در صورت نبود پشتیبانی در مدل)
  - **پیش‌نمایش زنده‌ی Artifacts** برای بلوک‌های `HTML`، `SVG` و نمودار `Mermaid` داخل `iframe` کاملاً ایزوله (`sandbox="allow-scripts"` بدون `allow-same-origin`)
  - رندر فرمول‌های ریاضی **LaTeX / KaTeX**، چک‌لیست‌ها و بلوک‌های کد
  - **حافظه‌ی شخصی (`Memories`)**، دستورالعمل سفارشی (`Custom Instructions`) و ساخت **دستیارهای سفارشی (`Assistants`)**
  - **تایپ صوتی فارسی** با Web Speech API (`fa-IR`)
- **امنیت، Waitlist و پنل مدیریت:**
  - ورود خصوصی + فرم **درخواست عضویت (Waitlist)** با تأیید/رد دستی توسط مدیر
  - **پنل مدیریت:** تأیید/رد صف انتظار، تنظیم سهمیه‌ی اختصاصی برای هر کاربر، تغییر رمز کاربران (با ابطال فوری نشست‌ها)، پاک‌سازی فایل‌های پیوست قدیمی، و **گزارش مصرف توکن و برآورد اعتبار** به تفکیک کاربر و مدل
  - کلید API فقط سمت سرور، هش رمز `PBKDF2-SHA512` (۳۱۰٬۰۰۰ تکرار)، نشست‌های ذخیره در PostgreSQL با کوکی امضاشده (`HttpOnly`, `Secure`, `SameSite=Lax`)، رندر مارک‌داون ضد XSS و CSP سخت‌گیرانه.

---

## معماری (Architecture)

```mermaid
flowchart LR
    Browser["Limoo Chat PWA (RTL / Vanilla ESM)"]
    Server["Node.js / Vercel Fluid Compute\n(Zero framework, only pg)"]
    PG[("PostgreSQL / Neon\nusers, sessions, chats, memories, usage")]
    LLM["Any OpenAI-Compatible API\n(/models, /chat/completions, /responses)"]

    Browser <-->|"HTTPS + SSE Stream"| Server
    Server <--> PG
    Server <-->|"Server-side API Key"| LLM
```

---

## راه‌اندازی سریع (Quick Start)

### ۱) اجرای محلی و تست‌ها

```bash
git clone https://github.com/MoeinEMB/limoo-chat.git
cd limoo-chat
npm ci
npm run typecheck
npm test
```

### ۲) ساخت هش رمز عبور و `SESSION_SECRET`

رمزها هرگز به‌صورت خام ذخیره نمی‌شوند. برای ساخت هش `PBKDF2-SHA512` و کلید نشست:

```bash
# ساخت هش رمز عبور برای کاربر اولیه
npm run build
npm run hash-password

# ساخت رشته‌ی تصادفی SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### ۳) دیپلوی رایگان روی Vercel + Neon PostgreSQL

1. روی دکمه‌ی **Deploy with Vercel** بالای صفحه بزنید (یا ریپو را در Vercel Import کنید).
2. از بخش **Storage / Marketplace** در Vercel یک دیتابیس رایگان **Neon Postgres** وصل کنید تا `DATABASE_URL` خودکار ست شود.
3. متغیرهای محیطی زیر را در **Settings → Environment Variables** تنظیم کنید:

| متغیر | الزامی | توضیحات |
| --- | --- | --- |
| `LLM_API_KEY` | بله | کلید API سرویس هوش مصنوعی (`OPENAI_API_KEY` هم پشتیبانی می‌شود) |
| `LLM_BASE_URL` | خیر | آدرس پایه‌ی OpenAI-compatible (پیش‌فرض: `https://api.openai.com/v1`) |
| `LLM_DEFAULT_MODEL` | خیر | شناسه‌ی مدل پیش‌فرض (مثلاً `gpt-4o-mini` یا `gemma-4-31b-it`) |
| `LLM_EXCLUDED_MODELS` | خیر | لیست مدل‌هایی که نمی‌خواهید در منو نمایش داده شوند (با کاما) |
| `DATABASE_URL` | بله | رشته‌ی اتصال PostgreSQL (از Neon / Supabase / Railway) |
| `DATABASE_SSL` | خیر | برای دیتابیس‌های ابری روی `true` بگذارید |
| `SEED_USERS_JSON` | بله | آرایه‌ی JSON کاربران اولیه با `passwordHash` (مطابق `.env.example`) |
| `ADMIN_USERNAMES` | خیر | نام کاربری مدیرها با کاما (پیش‌فرض: اولین کاربر `SEED_USERS_JSON`) |
| `SESSION_SECRET` | بله | رشته‌ی تصادفی حداقل ۳۲ کاراکتری برای امضای کوکی |
| `RATE_LIMIT_PER_MINUTE` | خیر | سقف پیش‌فرض پیام در دقیقه (پیش‌فرض: `10`) |
| `RATE_LIMIT_PER_DAY` | خیر | سقف پیش‌فرض پیام در ۲۴ ساعت (پیش‌فرض: `150`) |

4. در اولین درخواست، تمام جدول‌های دیتابیس و کاربران اولیه به‌صورت خودکار و idempotent ساخته می‌شوند.

### ۴) اجرای مستقل روی هر سرور Node.js / VPS / PaaS

```bash
npm ci && npm run build
NODE_ENV=production PORT=8080 npm start
```
مسیرهای Health Check روی `/healthz` و `/kaithhealth` آماده‌اند.

---

## نمونه‌ی تنظیمات برای سرویس‌دهنده‌های مختلف

```env
# OpenRouter
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_DEFAULT_MODEL=google/gemini-2.5-flash

# Groq
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_DEFAULT_MODEL=llama-3.3-70b-versatile

# Ollama (Local)
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
```

---

## English Overview

**Limoo Chat** is a lightweight, zero-bloat **Persian-first (RTL) Web AI Chat Harness** written in strict TypeScript with **only one runtime dependency (`pg`)**. It deploys cleanly to **Vercel (Fluid Compute) + Neon PostgreSQL** or any standard Node.js 20+ host, and connects to any **OpenAI-compatible API**.

- **Minimal Footprint:** Pure `node:http` + vanilla ESM frontend + PostgreSQL — no React/Next/Docker required.
- **Full Harness UX:** SSE streaming, reasoning traces, regenerate/edit/continue/branch, `Ctrl+K` global search, Markdown/JSON export, client-side compressed image & file attachments, native `web_search` (Responses API with graceful fallback), sandboxed HTML/SVG/Mermaid **Artifacts**, KaTeX math, persistent user memories, custom assistants, and Persian voice input.
- **Security & Governance:** Waitlist registration with manual admin approval, per-user rate limits, token/credit telemetry dashboard, PBKDF2-SHA512 password hashing, DB-backed HMAC-signed `HttpOnly`+`Secure` cookies, anti-XSS Markdown rendering, and strict CSP.

---

<p align="center">
  Made by <a href="https://github.com/MoeinEMB">Moein Moradi</a> with ❤️ · Released under the <a href="./LICENSE">MIT License</a>
</p>
