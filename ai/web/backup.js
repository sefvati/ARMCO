const BACKUP_FORMAT = "ARMCO_BACKUP";
const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
const MAX_SAMPLES = 5000;

function toBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(value) {
  if (typeof value !== "string" || value.length > MAX_BACKUP_BYTES * 1.4) {
    throw new Error("دادهٔ تصویر در فایل پشتیبان معتبر نیست یا بیش از حد بزرگ است.");
  }
  let binary;
  try { binary = atob(value); } catch { throw new Error("رمزگذاری تصویر در فایل پشتیبان خراب است."); }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function createBackup({ storage, samples = [], createdAt = new Date().toISOString() }) {
  if (!storage || typeof storage.getItem !== "function") throw new Error("منبع ذخیره‌سازی در دسترس نیست.");
  if (!Array.isArray(samples) || samples.length > MAX_SAMPLES) throw new Error("تعداد تصاویر آرشیو از حد مجاز بیشتر است.");
  const images = [];
  let totalBytes = 0;
  for (const sample of samples) {
    if (!sample || !(sample.blob instanceof Blob)) throw new Error("یکی از تصاویر آرشیو قابل پشتیبان‌گیری نیست؛ هیچ تصویری حذف نشد.");
    totalBytes += sample.blob.size;
    if (totalBytes > MAX_BACKUP_BYTES) throw new Error("حجم تصاویر برای یک فایل پشتیبان بیش از ۱۰۰ مگابایت است.");
    const bytes = new Uint8Array(await sample.blob.arrayBuffer());
    images.push({
      label: String(sample.label || "نمونه"),
      date: String(sample.date || ""),
      type: sample.blob.type || "application/octet-stream",
      data: toBase64(bytes)
    });
  }
  const payload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    app: {
      currentCount: storage.getItem("rc_current_count") || "0",
      records: storage.getItem("rc_records") || "[]",
      lineSettings: storage.getItem("rc_ai_line_settings") || "{}"
    },
    samples: images
  };
  const json = JSON.stringify(payload);
  if (new Blob([json]).size > MAX_BACKUP_BYTES) throw new Error("حجم فایل پشتیبان از حد ۱۰۰ مگابایت بیشتر است.");
  return new Blob([json], { type: "application/json;charset=utf-8" });
}

export async function parseBackup(input) {
  if (typeof input !== "string" && (!input || typeof input.text !== "function")) throw new Error("فایل پشتیبان قابل خواندن نیست.");
  // Check File/Blob size before reading it into memory to avoid loading oversized files.
  if (typeof input !== "string" && Number.isFinite(input.size) && input.size > MAX_BACKUP_BYTES) throw new Error("فایل پشتیبان بیش از حد بزرگ است.");
  const text = typeof input === "string" ? input : await input.text();
  if (new Blob([text]).size > MAX_BACKUP_BYTES) throw new Error("فایل پشتیبان بیش از حد بزرگ است.");
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("ساختار JSON فایل پشتیبان خراب است."); }
  if (!data || data.format !== BACKUP_FORMAT || data.version !== BACKUP_VERSION) {
    throw new Error("این فایل، پشتیبان معتبر ARMCO نیست یا نسخهٔ آن پشتیبانی نمی‌شود.");
  }
  const app = data.app;
  if (!app || !/^(0|[1-9]\d*)$/.test(String(app.currentCount)) || !Number.isSafeInteger(Number(app.currentCount))) {
    throw new Error("تعداد جاری در فایل پشتیبان معتبر نیست.");
  }
  let records;
  let lineSettings;
  try {
    records = JSON.parse(app.records);
    lineSettings = JSON.parse(app.lineSettings);
  } catch { throw new Error("سوابق یا تنظیمات فایل پشتیبان قابل خواندن نیست."); }
  if (!Array.isArray(records) || records.length > 100000 || !records.every(r =>
    r && typeof r === "object" && Number.isFinite(Number(r.count)) && Number(r.count) >= 0
  )) throw new Error("ساختار سوابق تولید در فایل پشتیبان معتبر نیست.");
  if (!lineSettings || typeof lineSettings !== "object" || Array.isArray(lineSettings)) {
    throw new Error("تنظیمات خط شمارش در فایل پشتیبان معتبر نیست.");
  }
  if (!Array.isArray(data.samples) || data.samples.length > MAX_SAMPLES) throw new Error("فهرست تصاویر آرشیو معتبر نیست.");
  let totalBytes = 0;
  const samples = data.samples.map(sample => {
    if (!sample || typeof sample.label !== "string" || typeof sample.data !== "string" ||
        typeof sample.type !== "string" || typeof sample.date !== "string") {
      throw new Error("یکی از تصاویر آرشیو ساختار نامعتبر دارد.");
    }
    const bytes = fromBase64(sample.data);
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_BACKUP_BYTES) throw new Error("حجم تصاویر آرشیو از حد مجاز بیشتر است.");
    return { label: sample.label.slice(0, 200), date: sample.date, blob: new Blob([bytes], { type: sample.type.slice(0, 100) }) };
  });
  return {
    version: BACKUP_VERSION,
    app: {
      currentCount: String(Number(app.currentCount)),
      records: JSON.stringify(records),
      lineSettings: JSON.stringify(lineSettings)
    },
    samples
  };
}
