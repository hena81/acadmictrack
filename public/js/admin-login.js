document.addEventListener("DOMContentLoaded", async () => {
  window.lucide?.createIcons();
  await loadSchoolBrand().catch(() => {});
  $("#loginForm").addEventListener("submit", handleLogin);

  const togglePasswordButton = $("#togglePasswordButton");
  const passwordInput = $("#passwordInput");
  togglePasswordButton?.addEventListener("click", () => {
    const showing = passwordInput.type === "text";
    passwordInput.type = showing ? "password" : "text";
    togglePasswordButton.setAttribute("aria-pressed", showing ? "false" : "true");
    togglePasswordButton.setAttribute("aria-label", showing ? "إظهار كلمة المرور" : "إخفاء كلمة المرور");
    togglePasswordButton.innerHTML = `<i data-lucide="${showing ? "eye" : "eye-off"}" class="h-4 w-4" aria-hidden="true"></i>`;
    window.lucide?.createIcons();
  });
});

async function handleLogin(event) {
  event.preventDefault();
  const alertBox = $("#loginAlert");
  clearAlert(alertBox);
  const form = event.currentTarget;
  const payload = formToObject(form);

  if (!payload.username?.trim() || !payload.password) {
    showAlert(alertBox, "warning", "يرجى إدخال اسم المستخدم وكلمة المرور.");
    if (!payload.username?.trim()) $("#usernameInput")?.focus();
    else $("#passwordInput")?.focus();
    return;
  }

  const button = $("#loginButton");
  setButtonLoading(button, true, "جارٍ الدخول…");
  try {
    const data = await requestJson("/api/login", {
      method: "POST",
      body: payload
    });
    setToken(data.token);
    location.href = "dashboard.html";
  } catch (error) {
    showAlert(alertBox, "error", error.message);
    $("#passwordInput")?.focus();
  } finally {
    setButtonLoading(button, false);
    window.lucide?.createIcons();
  }
}
