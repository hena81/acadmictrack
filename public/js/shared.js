const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

const state = {
  token: sessionStorage.getItem("adminToken") || ""
};

function normalizeDigits(value = "") {
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  const eastern = "۰۱۲۳۴۵۶۷۸۹";
  return String(value)
    .trim()
    .replace(/[٠-٩]/g, (digit) => arabic.indexOf(digit))
    .replace(/[۰-۹]/g, (digit) => eastern.indexOf(digit));
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

async function requestJson(url, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };
  if (options.auth && state.token) headers.Authorization = `Bearer ${state.token}`;

  const response = await fetch(url, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const contentType = response.headers.get("content-type") || "";
  let data;
  if (contentType.includes("application/json")) {
    data = await response.json();
  } else {
    const text = await response.text().catch(() => "");
    const looksLikeHtml = text.trim().startsWith("<!doctype") || text.trim().startsWith("<html");
    data = {
      ok: false,
      message: looksLikeHtml
        ? "الاستضافة لا تشغّل مسارات API الخاصة بالمشروع. تأكد أن الموقع منشور كتطبيق Node.js وليس كملفات HTML ثابتة فقط."
        : "تعذر قراءة استجابة الخادم لأن الاستجابة ليست JSON.",
      details: [`المسار: ${url}`, `رمز الحالة: ${response.status || "غير معروف"}`]
    };
  }

  if (!response.ok || data.ok === false) {
    const error = new Error(data.message || "حدث خطأ غير متوقع.");
    error.details = data.details;
    error.status = response.status;
    throw error;
  }
  return data;
}

function setToken(token) {
  state.token = token || "";
  if (token) sessionStorage.setItem("adminToken", token);
  else sessionStorage.removeItem("adminToken");
}

function showAlert(target, type, message, details = []) {
  if (!target) return;
  const palette = {
    success: "border-[#b6dbd6] bg-[#e6f3f1] text-[#09554e]",
    error: "border-[#fecdca] bg-[#fef3f2] text-[#b42318]",
    info: "border-[#d5dedb] bg-[#f8faf9] text-[#3b4f4d]",
    warning: "border-[#ebd1ab] bg-[#fcf3e6] text-[#834b09]"
  };
  const icons = {
    success: "check-circle-2",
    error: "alert-circle",
    info: "info",
    warning: "alert-triangle"
  };
  const role = type === "error" || type === "warning" ? "alert" : "status";
  const detailList = Array.isArray(details) && details.length
    ? `<ul class="mt-2 list-disc space-y-1 pr-5 text-xs sm:text-sm">${details.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : "";

  target.innerHTML = `
    <div role="${role}" class="alert-enter flex items-start gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${palette[type] || palette.info}">
      <i data-lucide="${icons[type] || icons.info}" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"></i>
      <div class="min-w-0 flex-1 break-words">
        <p>${escapeHtml(message)}</p>
        ${detailList}
      </div>
      <button type="button" data-dismiss-alert class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg opacity-70 transition hover:bg-black/5 hover:opacity-100" aria-label="إغلاق التنبيه">
        <i data-lucide="x" class="h-4 w-4" aria-hidden="true"></i>
      </button>
    </div>
  `;
  const dismissButton = target.querySelector("[data-dismiss-alert]");
  if (dismissButton) {
    dismissButton.addEventListener("click", () => clearAlert(target));
  }
  window.lucide?.createIcons();
}

function clearAlert(target) {
  if (target) target.innerHTML = "";
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("ar-KW", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function formToObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function loadSchoolBrand() {
  const data = await requestJson("/api/school");
  $$(".school-name").forEach((item) => {
    item.textContent = data.settings.schoolName;
  });
  $$(".school-logo").forEach((item) => {
    item.src = data.settings.logo;
    item.alt = data.settings.schoolName;
  });
  return data.settings;
}

function setButtonLoading(button, loading, loadingText = "جارٍ المعالجة…") {
  if (!button) return;
  if (loading) {
    if (!button.dataset.originalText) {
      button.dataset.originalText = button.innerHTML;
    }
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.innerHTML = `<span class="ui-spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
  } else {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (button.dataset.originalText) {
      button.innerHTML = button.dataset.originalText;
      delete button.dataset.originalText;
    }
  }
}

function requireAdminSession() {
  if (!state.token) {
    location.href = "admin-login.html";
    return Promise.reject(new Error("no_session"));
  }
  return requestJson("/api/session", { auth: true }).catch(() => {
    setToken("");
    location.href = "admin-login.html";
  });
}
