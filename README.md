# BOM Quote — موجودی، قیمت دلاری و وضعیت قطعه از ۴ توزیع‌کننده

وب‌اپ سبک: فایل BOM (Excel/CSV) یا لیست پیست‌شده را می‌گیرد و برای هر خط از Mouser، DigiKey،
TME و Farnell هم‌زمان می‌پرسد: موجودی + وضعیت انبار + زمان تحویل + قیمت ردهٔ متناسب با تعداد + وضعیت چرخهٔ عمر.
همهٔ قیمت‌ها به دلار آمریکا تبدیل می‌شوند.

## فایل‌ها

```
bomquote/
├── index.html                     رابط کاربری: کلیدها، آپلود/پیست، جدول، فیلتر سالم، CSV
├── Vazirmatn-Regular.woff2        فونت فارسی لوکال
├── Vazirmatn-Bold.woff2
├── xlsx.full.min.js               SheetJS لوکال
├── api/quote.js                   تابع serverless: هم‌زمان‌سازی ۴ موتور + تبدیل ارز + جمع‌ها
├── api/lib/normalize.js           یکسان‌سازی وضعیت انبار و چرخهٔ عمر، انتخاب قیمت رده
├── api/lib/fx.js                  نرخ ارز (ECB، frankfurter) با کش ۶ ساعته؛ تبدیل به USD
├── api/providers/mouser.js        موتور Mouser
├── api/providers/digikey.js       موتور DigiKey (OAuth2)
├── api/providers/tme.js           موتور TME (توکنی)
├── api/providers/farnell.js       موتور Farnell / element14 (Newark، دلار)
├── bom-template.xlsx              قالب BOM
├── sample_bom.xlsx                نمونه
├── tests/demo.mjs                 تست حالت آزمایشی
└── README.md
```

## وضعیت انبار (نه فقط عدد)

هر موتور به یک شکل واحد برمی‌گرداند:
- `in_stock` — در انبار (سبز)
- `on_order` — سفارشی/در راه/Backorder (کهربایی)
- `out_of_stock` — ناموجود (قرمز)
- `unknown` — نامشخص (خاکستری)
به‌همراه `qty` (عدد)، `leadDays` / `leadText` (زمان تحویل)، و در صورت وجود `onOrder`.

## وضعیت چرخهٔ عمر

`active` · `nrnd` · `ltb` (خرید آخر) · `eol` (منسوخ) · `unknown`
ستون «وضعیت» بدترین حالت چهار موتور را نشان می‌دهد؛ چک‌باکس «فقط قطعات سالم» ردیف‌های NRND/LTB/EOL را پنهان می‌کند.

## ارز

همهٔ قیمت‌ها به USD تبدیل می‌شوند: Mouser و DigiKey و Farnell(Newark) خودشان دلاری‌اند؛ TME هم دلار
درخواست می‌شود و اگر پاسخ ارز دیگری داشت، با نرخ frankfurter.app (ECB، بدون کلید، کش ۶ ساعته) تبدیل می‌شود.

## استقرار

1. محتوای پوشه را در ریشهٔ ریپوی گیت بگذار و push کن.
2. Vercel → Add New → Project → Import → Framework: Other → Deploy.
3. آدرس را باز کن؛ کلیدها را در صفحه بزن (localStorage) یا برای تست دکمهٔ حالت آزمایشی را روشن کن.

## کلیدها

| توزیع‌کننده | چه چیزی لازم است | کجا |
|---|---|---|
| Mouser | API Key | mouser.com → My Account → API Keys |
| DigiKey | Client ID + Secret (OAuth2، نیاز به تأیید اپ) | developer.digikey.com |
| TME | Client ID + Secret (توکن) | developers.tme.eu |
| Farnell | API Key (شعبهٔ Newark، دلار) | partner.element14.com |

## محدودیت‌ها و آنچه تأیید نشده

- تابع Hobby حدود ۱۰ ثانیه؛ به همین دلیل دسته‌های ۸خطی.
- سقف روزانهٔ API هر توزیع‌کننده اعمال می‌شود؛ کش/ذخیرهٔ وضعیت هنوز پیاده نشده.
- **تأیید نشده:** فراخوانی واقعی هر چهار API (کلید واقعی لازم است). Mouser/DigiKey از مستندات
  رسمی نگاشت شده‌اند؛ TME و Farnell با استخراج انعطاف‌پذیر نوشته شده‌اند چون شکل دقیق پاسخشان
  با کلید واقعی باید یک بار دیده و در صورت نیاز تنظیم شود.
- تشخیص NRND/منسوخ از فیلد وضعیت توزیع‌کننده می‌آید؛ اطلاعیهٔ PCN سازنده در این APIها نیست.

## تست‌شده

- حالت آزمایشی: ۴ موتور، موجودی/وضعیت/چرخهٔ عمر، جمع‌ها (موزر ۵۴۶ / دیجیکی ۵۸۹٫۶۸ / TME ۵۲۹٫۶۲ / Farnell ۵۶۷٫۸۴).
- هشدار NRND/EOL: با PNهایی که وضعیت غیرفعال دارند (`warnings` پر شد).
- مسیر نبود کلید (۴۰۰) و متد اشتباه (۴۰۵)، و اعتبار نحوی جاوااسکریپت صفحه.
