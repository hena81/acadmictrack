let currentStudent = null;

document.addEventListener("DOMContentLoaded", async () => {
  window.lucide?.createIcons();
  await loadSchoolBrand().catch(() => {});

  $("#searchForm").addEventListener("submit", handleSearch);
  $("#selectionForm").addEventListener("submit", handleSave);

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
}

function updateCurrentTrackPill(track) {
  const pill = $("#currentTrackPill");
  if (!pill) return;
  if (track === "علمي") {
    pill.textContent = "اختيارك المسجل: علمي";
    pill.className = "rounded-full border border-[#b6dbd6] bg-[#e6f3f1] px-3 py-0.5 text-xs font-semibold text-[#0d6b62]";
  } else if (track === "أدبي") {
    pill.textContent = "اختيارك المسجل: أدبي";
    pill.className = "rounded-full border border-[#ebd1ab] bg-[#fcf3e6] px-3 py-0.5 text-xs font-semibold text-[#b4690e]";
  } else {
    pill.textContent = "لم يتم تحديد مسار بعد";
    pill.className = "rounded-full border border-[#d9e1de] bg-[#f4f6f5] px-3 py-0.5 text-xs font-semibold text-[#667876]";
  }
}

async function handleSearch(event) {
  event.preventDefault();
  const alertBox = $("#studentAlert");
  clearAlert(alertBox);
  $("#studentPanel").classList.add("hidden");
  currentStudent = null;

  const civilId = normalizeDigits($("#civilIdInput").value);
  if (!civilId) {
    showAlert(alertBox, "warning", "يرجى إدخال الرقم المدني.");
    return;
  }

  const button = $("#searchButton");
  setButtonLoading(button, true, "جارٍ البحث...");
  try {
    const data = await requestJson(`/api/students/search?civilId=${encodeURIComponent(civilId)}`);
    currentStudent = data.student;
    $("#studentName").textContent = data.student.name;
    $("#studentGrade").textContent = data.student.grade;
    $("#studentSection").textContent = data.student.section;
    setSelectedTrack(data.student.selectedTrack || "");
    updateCurrentTrackPill(data.student.selectedTrack);
    $("#studentPanel").classList.remove("hidden");
    showAlert(alertBox, "success", "تم العثور على بيانات الطالب.");
  } catch (error) {
    showAlert(alertBox, "error", error.message, error.details);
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
    return;
  }
  const selectedTrack = $("#selectedTrack").value;
  if (!selectedTrack) {
    showAlert(alertBox, "warning", "يرجى اختيار الشعبة الجديدة.");
    return;
  }

  const button = $("#saveButton");
  setButtonLoading(button, true, "جارٍ الحفظ...");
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
    showAlert(alertBox, "success", data.message || "تم حفظ الاختيار بنجاح.");
  } catch (error) {
    showAlert(alertBox, "error", error.message, error.details);
  } finally {
    setButtonLoading(button, false);
    window.lucide?.createIcons();
  }
}
