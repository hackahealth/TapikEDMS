# TAPIK Online

سامانه تحت وب **شرکت توسعه انرژی پایدار یاران کهربا (TAPIK)** برای کنترل اسناد (DCC/EDMS)، مدیریت قراردادها، مالی و پورتال مشتریان.

Web system for TAPIK — document control, contracts (QC, O&M, inspection, design, procurement engineering, PM, testing & commissioning, handover & monitoring), finance and a two-way customer portal.

## امکانات

| بخش | خلاصه |
|---|---|
| **اسناد (DCC)** | شماره‌گذاری یکتا با قالب قابل تنظیم (`{PREFIX}{PRJ}{DISC}{TYP}{JYY}{SEQ}` …)، شماره دوم مطابق کدینگ کارفرما برای هر پروژه، ویرایش‌ها (Rev) با تاریخچه و قفل، کد بررسی A/B/C/D، ترانسمیتال، بایگانی فایل با SHA-256 |
| **قراردادها** | انواع قرارداد قابل تعریف، تعهدات با سررسید خودکار، متن و چاپ قرارداد، تحلیل فایل Word/PDF قرارداد، فرم‌های QC (بازدید، RFI، NCR، چک‌لیست، ITP، F08، پانچ‌لیست، گزارش ماهانه) |
| **تست‌شیت‌ها** | کتابخانه ۹۵ الگو (پست، خط، نیروگاه، تابلو MV، مانیتورینگ، نیروگاه ۵MW) + الگوهای کاربر، برنامه PM دوره‌ای، تأیید آنلاین مشتری |
| **طراحی / مهندسی خرید** | MDR با ورود اکسل/CSV (تطبیق ستون)، CBS، مدل قیمت مقطوع / پر داکیومنت / شناور / ساعتی، پیشرفت خودکار از وضعیت سند، درخواست تهیه سند با مذاکره قیمت |
| **صورت وضعیت موقت** | تجمعی − قبلی، کسورات، مالیات، خروجی اکسل با فرمول، تأیید مشتری، صدور فاکتور |
| **مالی** | فاکتور و پیش‌فاکتور (با و بدون قرارداد)، دریافت نقد/واریز/چک، طلب قراردادی از شروع قرارداد، تراز مشتری، نمودار درآمد گذشته و آینده و انحراف وصول |
| **وظایف** | تسک، یادداشت و پیگیری با ارجاع بین تیم تاپیک و کاربران مشتری، فهرست یکپارچه با درخواست‌ها و RFIها، نمای کانبان |
| **پورتال مشتری** | ورود امن، دسترسی تفکیکی (فنی / اسناد / درخواست / قرارداد / مالی / حق تأیید)، RFI و بازدید خارج از نوبت، پاسخ NCR، کد بررسی و کامنت‌شیت، تأیید تست‌شیت و صورت وضعیت |
| **ایمیل** | اتصال SMTP (STARTTLS/SSL) و اعلان رویدادها به کارکنان و مشتریان |

## اجرا

نیازمندی: **Node.js 18+** (بدون هیچ پکیج npm).

```bash
node server/server.js            # http://localhost:8765
PORT=8800 ADMIN_PASSWORD='...' node server/server.js
```

- اولین اجرا کاربر `admin` می‌سازد؛ رمز در کنسول و در `data/INITIAL-ADMIN-PASSWORD.txt` نمایش داده می‌شود.
- ویندوز: `START-Windows.bat` · Docker: `docker compose up -d`
- سرور اوبونتو با دامنه و HTTPS: `sudo bash deploy/install-ubuntu.sh dcc.example.ir admin@example.ir`
- به‌روزرسانی سرور: `sudo bash deploy/update.sh` (پوشه‌های `data` و `Archive` حفظ می‌شوند)

راهنمای کامل کاربری فارسی: [README-FA.txt](README-FA.txt)

## ساختار

```
server/server.js     HTTP server, auth, sessions, portal API, permissions, file store, SMTP notifications
server/mailer.js     dependency-free SMTP client
app/                 staff web app (index.html + js/*)
portal/              customer portal + shared login page
app/js/ts-data.js    GENERATED test-sheet library (tools/build_ts.py)
deploy/              Ubuntu installer, nginx, systemd, backup, update
tools/               generator for ts-data.js + its source documents
tests/e2e/           Playwright end-to-end tests
```

داده‌ها در `data/` (پایگاه داده JSON، کاربران، نشست‌ها، تنظیمات) و فایل‌ها در `Archive/` ذخیره می‌شوند؛ هر دو در git نیستند.

## تست

```bash
pip install playwright openpyxl   # Chromium must be available to Playwright
bash tests/e2e/run.sh             # or: bash tests/e2e/run.sh pricing_models
```

## مجوز

[Apache License 2.0](LICENSE) — حق نشر © شرکت توسعه انرژی پایدار یاران کهربا (TAPIK). اعلان کتابخانه‌های سوم‌شخص در [NOTICE](NOTICE) آمده است.
