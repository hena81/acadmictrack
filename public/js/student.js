let currentStudent = null;

document.addEventListener("DOMContentLoaded", async () => {
  window.lucide?.createIcons();
  await loadSchoolBrand().catch(() => {});

  const civilIdInput = $("#civilIdInput");
  const clearBtn = $("#clearCivilIdButton");

  $("#searchForm").addEventListener("submit", handleSearch);
  $("#selectionForm").addEventListener("submit", handleSave);

  civilIdInput?.addEventListener("input", () => {
    const hasValue = civilIdInput.value.trim().length > 0;
    clearBtn?.classList.toggle("hidden", !hasValue);
    clearBtn?.classList.toggle("inline-flex", hasValue);
  });

  clearBtn?.addEventListener("click", () => {
    civilIdInput.value = "";
    clearBtn.classList.add("hidden");
    clearBtn.classList.remove("inline-flex");
    clearAlert($("#studentAlert"));
    $("#studentPanel").classList.add("hidden");
    currentStudent = null;
    civilIdInput.focus();
  });

  $$(".track-card").forEach((card) => {
    card.addEventListener("click", () => {
      setSelectedTrack(card.dataset.track);
    });
  });

  $("#selectedTrack").addEventListener("change", (event) => {
    syncTrackCards(event.target.value);
  });
});

function setSelectedTrack(track) {
  const select = $("#selectedTrack");
  if (!select) return;
  select.value = track || "";
  syncTrackCards(select.value);
}

function syncTrackCards(track) {
  $$(".track-card").forEach((card) => {
    const selected = card.dataset.track === track;
    card.setAttribute("aria-pressed", selected ? "true" : "false");
  });

  const unsavedHint = $("#unsavedTrackHint");
  if (unsavedHint && currentStudent) {
    const saved = currentStudent.selectedTrack || "";
    const changed = Boolean(track) && track !== saved;
    unsavedHint.classList.toggle("hidden", !changed);
  }
}

function updateCurrentTrackPill(track) {
  const pill = $("#currentTrackPill");
  if (!pill) return;
  pill.classList.remove("hidden");
  if (track === "علمي") {
    pill.textContent = "اختيارك المسجل: علمي";
    pill.className = "rounded-full border border-[#b6dbd6] bg-[#e6f3f1] px-3 py-0.5 text-xs font-semibold text-[#0d6b62]";
  } else if (track === "أدبي") {
    pill.textContent = "اختيارك المسجل: أدبي";
    pill.className = "rounded-full border border-[#ebd1ab] bg-[#fcf3e6] px-3 py-0.5 text-xs font-semibold text-[#834b09]";
  } else {
    pill.textContent = "لم يتم تحديد مسار بعد";
    pill.className = "rounded-full border border-[#d5dedb] bg-[#f4f6f5] px-3 py-0.5 text-xs font-semibold text-[#526563]";
  }
}

async function handleSearch(event) {
  event.preventDefault();
  const alertBox = $("#studentAlert");
  const civilIdInput = $("#civilIdInput");
  clearAlert(alertBox);
  $("#studentPanel").classList.add("hidden");
  $("#unsavedTrackHint")?.classList.add("hidden");
  currentStudent = null;

  const civilId = normalizeDigits(civilIdInput.value);
  if (!civilId) {
    showAlert(alertBox, "warning", "يرجى إدخال الرقم المدني للمتابعة.");
    civilIdInput.focus();
    return;
  }

  const button = $("#searchButton");
  setButtonLoading(button, true, "جارٍ البحث…");
  try {
    const data = await requestJson(`/api/students/search?civilId=${encodeURIComponent(civilId)}`);
    currentStudent = data.student;
    $("#studentName").textContent = data.student.name;
    $("#studentGrade").textContent = data.student.grade;
    $("#studentSection").textContent = data.student.section;
    setSelectedTrack(data.student.selectedTrack || "");
    updateCurrentTrackPill(data.student.selectedTrack);
    const panel = $("#studentPanel");
    panel.classList.remove("hidden");
    showAlert(alertBox, "success", "تم العثور على بيانات الطالب.");
    panel.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "nearest"
    });
  } catch (error) {
    showAlert(alertBox, "error", error.message, error.details);
    civilIdInput.focus();
  } finally {
    setButtonLoading(button, false);
    window.lucide?.createIcons();
  }
}

async function handleSave(event) {
  event.preventDefault();
  const alertBox = $("#studentAlert");
  clearAlert(alertBox);
  if (!currentStudent) {
    showAlert(alertBox, "warning", "ابحث عن الطالب أولًا قبل الحفظ.");
    $("#civilIdInput")?.focus();
    return;
  }
  const selectedTrack = $("#selectedTrack").value;
  if (!selectedTrack) {
    showAlert(alertBox, "warning", "يرجى اختيار الشعبة العلمية أو الأدبية قبل الحفظ.");
    $(".track-card")?.focus();
    return;
  }

  const button = $("#saveButton");
  setButtonLoading(button, true, "جارٍ الحفظ…");
  try {
    const data = await requestJson("/api/selections", {
      method: "POST",
      body: {
        civilId: currentStudent.civilId,
        selectedTrack
      }
    });
    currentStudent.selectedTrack = selectedTrack;
    updateCurrentTrackPill(selectedTrack);
    $("#unsavedTrackHint")?.classList.add("hidden");
    showAlert(alertBox, "success", data.message || "تم حفظ الاختيار بنجاح.");
  } catch (error) {
    showAlert(alertBox, "error", error.message, error.details);
  } finally {
    setButtonLoading(button, false);
    window.lucide?.createIcons();
  }
}
