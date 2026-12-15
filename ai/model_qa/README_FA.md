# ARMCO — کنترل کیفیت مدل ONNX رادیاتورها

این ابزارها پیش از اتصال مدل به برنامه موبایل، ساختار دیتاست و اجرای مدل را بررسی می‌کنند.

## نصب
`pip install -r ai/model_qa/requirements.txt`

## بررسی قرارداد استقرار ONNX
پس از export مدل، این کنترل را اجرا کنید:
```bash
python ai/model_qa/check_onnx_contract.py ai/artifacts/radiator_detector.onnx --imgsz 640
```
این ابزار metadata و امضای مدل را بررسی می‌کند: یک ورودی ثابت `images` با شکل `[1,3,640,640]` و نوع float32، یک خروجی تشخیص با شکل `[1,max_det,6]`، وظیفه detect و تنها کلاس `radiator` که در این پروژه منحصراً به رادیاتور خنک‌کننده موتور خودرو اشاره دارد، نه رادیاتور شوفاژ. کد خروج غیرصفر می‌دهد اگر قرارداد با decoder فعلی وب‌اپ سازگار نباشد. این بررسی ساختاری است و دقت تشخیص را ارزیابی نمی‌کند.

## بررسی مدل و خروجی خام
```bash
python ai/model_qa/inspect_model.py path/to/best.onnx
python ai/model_qa/benchmark_model.py path/to/best.onnx --runs 100
python ai/model_qa/validate_predictions.py path/to/best.onnx path/to/images
```
ابزار `validate_predictions.py` فقط شکل و دامنه tensor را گزارش می‌کند؛ mAP یا precision/recall محاسبه نمی‌کند.

## ممیزی ماشینی دیتاست
ابتدا دیتاست YOLO را بررسی کنید:
```bash
python ai/model_qa/audit_dataset.py ./dataset --classes 1
```
این ابزار سلامت تصویر، فایل برچسب، قالب، کلاس، مختصات، کادرهای خارج از تصویر و تکرار دقیق بین train و val را بررسی می‌کند. همچنین وجود دست‌کم یک تصویر مثبت دارای کادر معتبر را در هر دو split آموزش و اعتبارسنجی الزامی می‌کند؛ split صرفاً منفی برای آموزش detector پذیرفته نمی‌شود. گزارش JSON شامل تعداد تصاویر مثبت/منفی، تعداد کادرهای معتبر و میانگین کادر در هر تصویر مثبت است.

## بازبینی بصری کادرها
برای دیدن کادرهای برچسب‌گذاری‌شده روی تصاویر و ساخت گالری HTML:
```bash
python ai/model_qa/visualize_dataset.py ./dataset --output ./dataset_visual_review
```
سپس فایل `dataset_visual_review/index.html` را در مرورگر باز کنید. کادرهای سبز باید هر رادیاتور قابل مشاهده را به‌صورت مستقل پوشش دهند. تصاویر بدون کادر، برچسب‌های مفقود و کادرهای ناقص یا گروهی را بررسی کنید. این ابزار فقط پیش‌نمایش می‌سازد و برچسب‌ها را خودکار اصلاح نمی‌کند.

## آزمون‌های خودکار
```bash
python -m pip install Pillow
python -m compileall -q ai
python -m unittest ai.model_qa.test_audit_dataset -v
python -m unittest ai.model_qa.test_visualize_dataset -v
python -m unittest ai.model_qa.test_check_onnx_contract -v
```
همین آزمون‌ها در GitHub Actions اجرا می‌شوند.

## معیار پذیرش مدل
1. مدل باید با ONNX checker و ONNX Runtime بارگذاری شود.
2. قرارداد ورودی/خروجی و metadata با `check_onnx_contract.py` تأیید شود.
3. ورودی باید با preprocessing برنامه منطبق باشد (RGB، float32، NCHW و بازه 0..1؛ اندازه واقعی از metadata بررسی شود).
4. خروجی‌ها باید finite و با decoder برنامه سازگار باشند.
5. دقت باید با دیتاست دارای bounding box معتبر و معیارهایی مانند precision، recall و mAP ارزیابی شود.
6. latency و پایداری باید روی Redmi Note 13 نیز اندازه‌گیری شود.

**محدودیت:** این ابزارها مدل آموزش نمی‌دهند و گزارش tensor یا benchmark مصنوعی، دقت تشخیص را ثابت نمی‌کند. ممیزی ماشینی و گالری بصری نیز جایگزین بررسی صحت واقعی تمام برچسب‌ها نیستند.
