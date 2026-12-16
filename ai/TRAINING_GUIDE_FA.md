# ARMCO — راهنمای آموزش و ارزیابی مدل رادیاتورها

این بخش، ابزار اجرای آموزش را فراهم می‌کند؛ **وجود این کد به معنی آموزش‌شدن مدل نیست**. تا وقتی دیتاست کامل و معتبر آماده و آموزش اجرا نشده باشد، فایل `best.pt` یا مدل ONNX اختصاصی رادیاتور نداریم.

## ۱. آماده‌سازی دیتاست

ساختار مورد انتظار:

```text
dataset/
  images/
    train/
    val/
  labels/
    train/
    val/
```

برای هر تصویر، فایل برچسب هم‌نام لازم است. تصویر بدون رادیاتور باید فایل label خالی داشته باشد. هر رادیاتور قابل مشاهده یک bounding box مستقل با کلاس صفر دارد. دستورالعمل کامل در [DATASET_GUIDE_FA.md](DATASET_GUIDE_FA.md) است.

ابتدا کنترل ساختاری را اجرا کنید:

```bash
python ai/model_qa/audit_dataset.py ./dataset --classes 1
```

سپس گالری کادرها را بسازید و تصاویر را بررسی کنید:

```bash
python ai/model_qa/visualize_dataset.py ./dataset --output ./dataset_visual_review
```

فایل `dataset_visual_review/index.html` را باز کنید. در تصاویر چندرادیاتوری باید هر رادیاتور یک کادر مستقل داشته باشد؛ هیچ رادیاتور قابل تشخیصی نباید جا افتاده باشد و نباید یک کادر دور کل گروه کشیده شود. تصاویر منفی باید بدون کادر باشند. گالری فقط نمایش می‌دهد و برچسب‌ها را اصلاح نمی‌کند.

گزارش ممیزی ساختاری است و جای بازبینی چشمی صحت کادرها را نمی‌گیرد. مجموعه اعتبارسنجی باید از نظر صحنه/ویدئو مستقل از train باشد.

## اجرای خودکار در GitHub

workflow با نام `Train Radiator Detector` در GitHub Actions آماده شده است. این workflow از پوشهٔ `dataset/` یا آرشیو `ai/dataset.zip` استفاده می‌کند. آرشیو باید مستقیماً شامل `images/train`، `images/val`، `labels/train` و `labels/val` باشد؛ پوشهٔ اضافیِ والد داخل ZIP قرار ندهید. پس از افزودن دیتاست معتبر به مخزن، ممیزی، آموزش، ارزیابی، export و ذخیرهٔ artifact در همان اجرای workflow انجام می‌شود.

پیش از شروع آموزش، علاوه بر ممیزی ساختاری، workflow نیازمند فایل `dataset/ANNOTATIONS_REVIEWED` با محتوای دقیق `APPROVED_FOR_TRAINING` است. این نشانگر فقط پس از بازبینی انسانی همهٔ کادرها و جداسازی مستقل train/validation اضافه شود؛ کنترل ماشینی به‌تنهایی مجوز آموزش نیست. سپس قفل آمادگی `ai/model_qa/check_training_readiness.py` اجرا می‌شود. حداقل پیش‌فرض آن ۱۰ تصویر مثبت آموزش، ۴ تصویر مثبت اعتبارسنجی، ۳۰ کادر آموزش، ۸ کادر اعتبارسنجی و ۱۶ تصویر در مجموع است. این حداقل‌ها فقط مانع آموزش روی نمونهٔ بسیار کم می‌شوند و جای بازبینی انسانی کادرها یا ارزیابی دقت را نمی‌گیرند.

**هشدار:** بستهٔ فعلی `radiator_dataset_v5_review.zip` هنوز تأییدشده نیست؛ یافته‌های بازبینی در [DATASET_GUIDE_FA.md](DATASET_GUIDE_FA.md) ثبت شده‌اند. آن را بدون اصلاح کادرها به `ai/dataset.zip` تغییر نام ندهید و منتشر نکنید.

## ۲. نصب و تنظیم

Python 3.10 یا جدیدتر و محیط مجازی توصیه می‌شود:

```bash
python -m venv .venv
# Windows:
.venv\\Scripts\\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r ai/requirements-train.txt
pip install -r ai/model_qa/requirements.txt
```

فایل نمونه را کپی کنید و در صورت نیاز مسیر dataset را تنظیم کنید:

```bash
# Windows:
copy ai\\dataset.yaml.example ai\\dataset.yaml
# macOS/Linux:
cp ai/dataset.yaml.example ai/dataset.yaml
```

پیش‌فرض فایل نمونه انتظار دارد پوشه `dataset` در ریشه مخزن باشد.

## ۳. آموزش

اسکریپت آموزش پیش از شروع، فایل YAML را بررسی می‌کند و ممیزی دیتاست را به‌صورت خودکار اجرا می‌کند؛ اگر ساختار تصاویر یا برچسب‌ها مشکل داشته باشد یا کلاس دقیقاً `radiator` (با معنای رادیاتور خنک‌کننده موتور خودرو) نباشد، آموزش آغاز نمی‌شود. گزارش ممیزی در `ai/dataset_audit_pretrain.json` ذخیره می‌شود.

نمونه برای GPU انویدیا:

```bash
python ai/train_yolo.py --data ai/dataset.yaml --model yolo26n.pt --epochs 100 --imgsz 640 --batch 8 --device 0
```

برای CPU، گزینه `--device cpu` را بدهید؛ آموزش می‌تواند بسیار کند باشد. مقدار batch را متناسب با حافظه GPU کاهش دهید. وزن پایه از پیش‌آموزش‌دیده فقط نقطه شروع است و تضمین دقت روی رادیاتورها نیست.

خروجی پیش‌فرض در `runs/radiator/train/weights/best.pt` ذخیره می‌شود.

## ۴. ارزیابی

```bash
python ai/validate_yolo.py runs/radiator/train/weights/best.pt --data ai/dataset.yaml --split val
```

Precision، Recall، mAP50 و mAP50-95 گزارش می‌شوند. در مسیر انتشار خودکار، مدل فقط وقتی از مرحلهٔ validation عبور می‌کند که mAP@0.50 حداقل 0.70 و Recall حداقل 0.80 باشد؛ نبود metrics، مقدار غیرمعتبر یا عملکرد پایین‌تر باعث توقف export و انتشار می‌شود. این آستانه‌ها حداقل دروازهٔ نرم‌افزاری‌اند، نه تضمین کیفیت صنعتی. اعداد را فقط روی داده‌های مستقل و با برچسب‌گذاری بازبینی‌شده تفسیر کنید. برای ادعای عملکرد تولید، یک test set مستقل و نمونه‌های واقعی خط تولید لازم است.

## ۵. خروجی ONNX

```bash
python ai/export_onnx.py runs/radiator/train/weights/best.pt --imgsz 640
# در صورت تأیید سازگاری runtime، می‌توان FP16 را جداگانه آزمود:
python ai/export_onnx.py runs/radiator/train/weights/best.pt --imgsz 640 --precision fp16
```

خروجی در `ai/artifacts/radiator_detector.onnx` قرار می‌گیرد. اسکریپت export بلافاصله پس از ساخت فایل، کنترل‌گر قرارداد وب را اجرا می‌کند و در صورت ناسازگاری، خروجی را برای انتشار رد می‌کند. سپس جزئیات مدل و سرعت خام را بررسی کنید:

```bash
python ai/model_qa/inspect_model.py ai/artifacts/radiator_detector.onnx
python ai/model_qa/benchmark_model.py ai/artifacts/radiator_detector.onnx --runs 100
```

`nms=False` انتخاب شده تا post-processing در برنامه کنترل شود؛ decoder فعلی وب‌اپ باید با ساختار دقیق خروجی مدل صادرشده تطبیق داده و روی نمونه‌های واقعی آزموده شود. benchmark رایانه جای تست Redmi Note 13 را نمی‌گیرد.

## ۶. اتصال مرورگر و مجوز

آداپتور inference، tracker شمارش خط و آزمون‌های آن در `ai/web/` قرار دارند. قرارداد ورودی/خروجی و نمونه استفاده در [README_FA.md](web/README_FA.md) آمده است. صفحه اصلی به‌صورت پیش‌فرض ورودی دوربین زنده را نمایش می‌دهد و در شروع برنامه، مسیر ثابت `ai/artifacts/radiator_detector.onnx` را برای مدل بررسی می‌کند. اگر فایل سازگار موجود باشد، بدون انتخاب دستی فایل بارگذاری می‌شود و با روشن‌کردن دوربین، فریم‌ها به‌صورت پیوسته پردازش می‌شوند. در زمان استفاده هیچ عکس نمونه‌ای لازم نیست. نبود مدل اختصاصی به‌درستی به‌عنوان مانع تشخیص خودکار گزارش می‌شود؛ نمایش تصویر دوربین به‌تنهایی به معنی فعال بودن تشخیص نیست.

پیش از توزیع نرم‌افزار، مجوز Ultralytics را بررسی کنید: مستندات رسمی اعلام می‌کند توزیع مدل‌های YOLO در محصول بسته/تجاری ممکن است به مجوز Enterprise نیاز داشته باشد؛ مسیر AGPL-3.0 نیز تعهدات انتشار متن‌باز دارد.

## ۷. دروازه‌های انتشار

- ممیزی دیتاست بدون خطای ساختاری؛
- بازبینی انسانی کادرها، به‌ویژه صحنه‌های چندرادیاتوری و نمای کناری؛
- ارزیابی مستقل precision/recall/mAP؛
- آزمون خطاهای شمارش مجدد، اشیای پوشیده و تراکم بالا در ویدئوی پیوسته؛
- اندازه‌گیری FPS، latency، مصرف حافظه و دمای گوشی؛
- تطبیق و آزمون decoder و preprocessing وب‌اپ با همان فایل ONNX.

**تا عبور از این مراحل، قابلیت شمارش خودکار نباید به‌عنوان آماده تولید معرفی شود.**

## منابع فنی

- [Ultralytics Python usage](https://docs.ultralytics.com/usage/python)
- [Ultralytics training](https://docs.ultralytics.com/modes/train)
- [Ultralytics ONNX export](https://docs.ultralytics.com/modes/export)
