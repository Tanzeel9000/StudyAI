// ==================== 1. SELECT DOM ELEMENTS ====================
const sidebar = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebar-overlay");
const menuToggle = document.getElementById("menu-toggle");

const pdfInput = document.getElementById("pdf-input");
const dropzone = document.getElementById("dropzone");
const browseBtn = document.getElementById("browse-btn");

const selectedFileBox = document.getElementById("selected-file");
const fileNameEl = document.getElementById("file-name");
const fileMetaEl = document.getElementById("file-meta");
const removeBtn = document.getElementById("remove-btn");

const fileStatusBadge = document.getElementById("file-status-badge");
const fileStatusText = document.getElementById("file-status-text");

const uploadMessage = document.getElementById("upload-message");
const toolMessage = document.getElementById("tool-message");

const navItems = document.querySelectorAll(".nav-item");
const featureCards = document.querySelectorAll(".feature-card");
const featureButtons = document.querySelectorAll(".feature-btn");

const generateSummaryBtn = document.getElementById("generate-summary-btn");
const summarySection = document.getElementById("summary-section");
const summaryMetaEl = document.getElementById("summary-meta");
const summaryLoading = document.getElementById("summary-loading");
const summaryError = document.getElementById("summary-error");
const summaryContent = document.getElementById("summary-content");
const summaryOverviewEl = document.getElementById("summary-overview");
const summaryDefinitionsEl = document.getElementById("summary-definitions");
const summaryConceptsEl = document.getElementById("summary-concepts");
const summaryExamPointsEl = document.getElementById("summary-exam-points");
const summaryRevisionNotesEl = document.getElementById("summary-revision-notes");
const summaryNoteEl = document.getElementById("summary-note");

// Stores details of the currently uploaded PDF (null when no file is uploaded)
let currentPdf = null;
let isGeneratingSummary = false;

// ==================== 2. HELPER FUNCTIONS ====================

/**
 * Checks whether a chosen file is a valid PDF.
 * We check the file extension AND the MIME type (when the browser provides one).
 */
function isValidPdf(file) {
  const hasPdfExtension = file.name.toLowerCase().endsWith(".pdf");
  const hasPdfMimeType = file.type === "application/pdf" || file.type === "";
  return hasPdfExtension && hasPdfMimeType;
}

/**
 * Converts a raw byte count into a readable string like "420 KB" or "2.4 MB".
 */
function formatFileSize(bytes) {
  if (bytes < 1024) {
    return bytes + " B";
  }
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return kilobytes.toFixed(1) + " KB";
  }
  const megabytes = kilobytes / 1024;
  return megabytes.toFixed(2) + " MB";
}

/**
 * Displays a styled feedback message inside a given message element.
 * type can be "error", "success", or "info".
 */
function showMessage(element, text, type) {
  element.textContent = text;
  element.className = "feedback-message " + type;
}

/**
 * Hides a feedback message element and clears its text.
 */
function hideMessage(element) {
  element.textContent = "";
  element.className = "feedback-message hidden";
}

/**
 * Updates the top-right status badge to reflect whether a PDF is uploaded.
 */
function updateStatusBadge() {
  if (currentPdf) {
    fileStatusBadge.classList.add("ready");
    fileStatusText.textContent = "PDF ready";
  } else {
    fileStatusBadge.classList.remove("ready");
    fileStatusText.textContent = "No PDF selected";
  }
}

/**
 * Formats a page count with proper singular/plural wording.
 */
function formatPageCount(count) {
  return count === 1 ? "1 page" : count + " pages";
}

/**
 * Asks the Flask backend to delete a previously uploaded PDF.
 */
async function deleteFromServer(storedFilename) {
  if (!storedFilename) {
    return;
  }

  try {
    await fetch("/remove", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stored_filename: storedFilename }),
    });
  } catch (_err) {
    // Ignore network errors during cleanup so the UI can still reset
  }
}

/**
 * Validates the file on the frontend, then uploads it to the Flask /upload route.
 */
async function handleFiles(fileList) {
  if (!fileList || fileList.length === 0) {
    return;
  }

  // Only allow one PDF at a time for this version
  if (fileList.length > 1) {
    showMessage(uploadMessage, "Please select only one PDF file at a time.", "error");
    pdfInput.value = "";
    return;
  }

  const file = fileList[0];

  if (!isValidPdf(file)) {
    showMessage(
      uploadMessage,
      "Invalid file type. Only PDF (.pdf) files are allowed.",
      "error"
    );
    pdfInput.value = "";
    return;
  }

  const formData = new FormData();
  formData.append("file", file);

  showMessage(uploadMessage, "Uploading and reading PDF...", "info");
  browseBtn.disabled = true;

  try {
    const response = await fetch("/upload", {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      showMessage(
        uploadMessage,
        data.error || "Could not process the uploaded PDF.",
        "error"
      );
      pdfInput.value = "";
      return;
    }

    // If a different PDF was uploaded earlier, remove the old one from uploads/
    if (currentPdf && currentPdf.storedFilename) {
      deleteFromServer(currentPdf.storedFilename);
    }

    // Save the uploaded file info returned by Flask
    currentPdf = {
      filename: data.filename,
      storedFilename: data.stored_filename,
      pageCount: data.page_count,
    };

    fileNameEl.textContent = data.filename;
    fileMetaEl.textContent =
      formatPageCount(data.page_count) + " • " + formatFileSize(file.size);
    selectedFileBox.classList.remove("hidden");

    // Clear any previous summary when a new PDF is uploaded
    resetSummarySection();

    showMessage(uploadMessage, data.message, "success");
    hideMessage(toolMessage);
    updateStatusBadge();
  } catch (_error) {
    showMessage(
      uploadMessage,
      "Unable to reach the server. Please make sure Flask is running.",
      "error"
    );
  } finally {
    browseBtn.disabled = false;
    pdfInput.value = "";
  }
}

/**
 * Removes the uploaded PDF from the backend and resets the upload area.
 */
async function removeSelectedFile() {
  if (currentPdf && currentPdf.storedFilename) {
    await deleteFromServer(currentPdf.storedFilename);
  }

  currentPdf = null;
  pdfInput.value = "";
  fileNameEl.textContent = "";
  fileMetaEl.textContent = "";
  selectedFileBox.classList.add("hidden");

  // Clear any selected highlight on feature cards
  featureCards.forEach(function (card) {
    card.classList.remove("selected");
  });

  hideMessage(uploadMessage);
  hideMessage(toolMessage);
  resetSummarySection();
  updateStatusBadge();
}

/**
 * Hides and clears the AI Summary panel.
 */
function resetSummarySection() {
  summarySection.classList.add("hidden");
  summaryLoading.classList.add("hidden");
  summaryContent.classList.add("hidden");
  hideMessage(summaryError);
  summaryMetaEl.textContent = "";
  summaryOverviewEl.textContent = "";
  summaryDefinitionsEl.textContent = "";
  summaryConceptsEl.textContent = "";
  summaryExamPointsEl.textContent = "";
  summaryRevisionNotesEl.textContent = "";
  summaryNoteEl.textContent = "";
  summaryNoteEl.classList.add("hidden");
}

/**
 * Safely fills a <ul> element with text bullet items using textContent.
 */
function renderBulletList(listElement, items, emptyText) {
  listElement.textContent = "";

  if (!Array.isArray(items) || items.length === 0) {
    const emptyItem = document.createElement("li");
    emptyItem.className = "summary-empty";
    emptyItem.textContent = emptyText;
    listElement.appendChild(emptyItem);
    return;
  }

  items.forEach(function (item) {
    const li = document.createElement("li");
    li.textContent = String(item);
    listElement.appendChild(li);
  });
}

/**
 * Safely renders term/definition pairs inside a <dl> element.
 */
function renderDefinitions(listElement, definitions) {
  listElement.textContent = "";

  if (!Array.isArray(definitions) || definitions.length === 0) {
    const emptyNote = document.createElement("p");
    emptyNote.className = "summary-empty";
    emptyNote.textContent = "No specific definitions were found in this document.";
    listElement.appendChild(emptyNote);
    return;
  }

  definitions.forEach(function (entry) {
    const wrapper = document.createElement("div");
    wrapper.className = "definition-item";

    const termEl = document.createElement("dt");
    termEl.textContent = entry.term || "";

    const defEl = document.createElement("dd");
    defEl.textContent = entry.definition || "";

    wrapper.appendChild(termEl);
    wrapper.appendChild(defEl);
    listElement.appendChild(wrapper);
  });
}

/**
 * Calls the Flask /summarize endpoint (which uses the Gemini API safely on the server)
 * and renders the structured summary on the dashboard.
 */
async function generateSummary() {
  if (isGeneratingSummary) {
    return;
  }

  if (!currentPdf) {
    showMessage(
      toolMessage,
      "Please upload a PDF file first to generate an AI summary.",
      "error"
    );
    return;
  }

  isGeneratingSummary = true;
  generateSummaryBtn.disabled = true;
  generateSummaryBtn.textContent = "Generating...";
  hideMessage(toolMessage);

  // Show the summary card and loading spinner
  summarySection.classList.remove("hidden");
  summaryMetaEl.textContent =
    currentPdf.filename + " • " + formatPageCount(currentPdf.pageCount);
  summaryLoading.classList.remove("hidden");
  summaryContent.classList.add("hidden");
  hideMessage(summaryError);
  summaryNoteEl.classList.add("hidden");

  summarySection.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const response = await fetch("/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stored_filename: currentPdf.storedFilename }),
    });

    const data = await response.json();

    if (!response.ok) {
      showMessage(
        summaryError,
        data.error || "Could not generate a summary. Please try again.",
        "error"
      );
      return;
    }

    const summary = data.summary || {};
    summaryOverviewEl.textContent =
      summary.chapter_overview || "No overview was returned for this document.";

    renderDefinitions(summaryDefinitionsEl, summary.important_definitions);
    renderBulletList(
      summaryConceptsEl,
      summary.key_concepts,
      "No key concepts were listed."
    );
    renderBulletList(
      summaryExamPointsEl,
      summary.important_exam_points,
      "No exam points were listed."
    );
    renderBulletList(
      summaryRevisionNotesEl,
      summary.quick_revision_notes,
      "No quick revision notes were listed."
    );

    if (data.truncated) {
      summaryNoteEl.textContent =
        "Note: This PDF is very long, so only the first portion of text was summarized to stay within API limits.";
      summaryNoteEl.classList.remove("hidden");
    }

    summaryContent.classList.remove("hidden");
  } catch (_error) {
    showMessage(
      summaryError,
      "Unable to reach the server. Please make sure Flask is running.",
      "error"
    );
  } finally {
    isGeneratingSummary = false;
    summaryLoading.classList.add("hidden");
    generateSummaryBtn.disabled = false;
    generateSummaryBtn.textContent = "Generate Summary";
  }
}

/**
 * Handles selecting one of the five study tools.
 * Only AI Summary is connected to Gemini; the other tools remain placeholders.
 */
function selectTool(toolName) {
  // Highlight the matching card
  featureCards.forEach(function (card) {
    const isMatch = card.dataset.toolCard === toolName;
    card.classList.toggle("selected", isMatch);
  });

  if (toolName === "AI Summary") {
    generateSummary();
    return;
  }

  if (!currentPdf) {
    showMessage(
      toolMessage,
      "Please upload a PDF file first to use " + toolName + ".",
      "error"
    );
  } else {
    showMessage(
      toolMessage,
      toolName +
        ' is selected for "' +
        currentPdf.filename +
        '" (' +
        formatPageCount(currentPdf.pageCount) +
        "). This tool will be implemented in a later step.",
      "info"
    );
  }
}

/**
 * Opens or closes the mobile sidebar drawer.
 */
function toggleSidebar(isOpen) {
  sidebar.classList.toggle("open", isOpen);
  sidebarOverlay.classList.toggle("show", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
}

// ==================== 3. EVENT LISTENERS ====================

// Clicking "Browse PDF" opens the hidden file input
browseBtn.addEventListener("click", function (event) {
  event.stopPropagation(); // Prevents triggering the dropzone click twice
  pdfInput.click();
});

// Clicking anywhere on the dropzone also opens the file input
dropzone.addEventListener("click", function () {
  pdfInput.click();
});

// Keyboard support (Enter or Space) for the dropzone
dropzone.addEventListener("keydown", function (event) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    pdfInput.click();
  }
});

// When a user picks a file using the file browser dialog
pdfInput.addEventListener("change", function () {
  handleFiles(pdfInput.files);
});

// Drag-and-drop events on the dropzone
dropzone.addEventListener("dragover", function (event) {
  event.preventDefault(); // Required so the browser allows dropping
  dropzone.classList.add("drag-over");
});

dropzone.addEventListener("dragleave", function () {
  dropzone.classList.remove("drag-over");
});

dropzone.addEventListener("drop", function (event) {
  event.preventDefault(); // Prevents the browser from opening the PDF tab
  dropzone.classList.remove("drag-over");
  handleFiles(event.dataTransfer.files);
});

// Remove button clears the selected PDF
removeBtn.addEventListener("click", removeSelectedFile);

// Feature card button clicks
featureButtons.forEach(function (button) {
  button.addEventListener("click", function () {
    selectTool(button.dataset.tool);
  });
});

// Sidebar navigation links
navItems.forEach(function (item) {
  item.addEventListener("click", function () {
    navItems.forEach(function (link) {
      link.classList.remove("active");
    });
    item.classList.add("active");

    if (item.dataset.tool) {
      selectTool(item.dataset.tool);
    }

    // Close the sidebar drawer automatically on mobile
    toggleSidebar(false);
  });
});

// Mobile menu toggle and overlay click
menuToggle.addEventListener("click", function () {
  const isCurrentlyOpen = sidebar.classList.contains("open");
  toggleSidebar(!isCurrentlyOpen);
});

sidebarOverlay.addEventListener("click", function () {
  toggleSidebar(false);
});
