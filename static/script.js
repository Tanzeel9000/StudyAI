// ==================== 1. SELECT DOM ELEMENTS ====================
const sidebar = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebar-overlay");
const menuToggle = document.getElementById("menu-toggle");

// Upload & sidebar PDF info
const pdfInput = document.getElementById("pdf-input");
const dropzone = document.getElementById("dropzone");
const uploadBtn = document.getElementById("upload-btn");
const removeBtn = document.getElementById("remove-btn");
const uploadMessage = document.getElementById("upload-message");
const sidebarPdfEmpty = document.getElementById("sidebar-pdf-empty");
const sidebarPdfDetails = document.getElementById("sidebar-pdf-details");
const sidebarPdfName = document.getElementById("sidebar-pdf-name");
const sidebarPdfMeta = document.getElementById("sidebar-pdf-meta");

// Workspace header & tabs
const docTitleEl = document.getElementById("doc-title");
const docPageCountEl = document.getElementById("doc-page-count");
const tabButtons = document.querySelectorAll(".tab-btn");
const tabPanels = document.querySelectorAll(".tab-panel");

// Summary elements
const summaryToolbar = document.getElementById("summary-toolbar");
const summaryEmpty = document.getElementById("summary-empty");
const summaryEmptyTitle = document.getElementById("summary-empty-title");
const summaryEmptyDesc = document.getElementById("summary-empty-desc");
const generateSummaryBtn = document.getElementById("generate-summary-btn");
const regenerateSummaryBtn = document.getElementById("regenerate-summary-btn");
const summaryLoading = document.getElementById("summary-loading");
const summaryError = document.getElementById("summary-error");
const summaryErrorText = document.getElementById("summary-error-text");
const summaryRetryBtn = document.getElementById("summary-retry-btn");
const summaryContent = document.getElementById("summary-content");
const summaryOverviewEl = document.getElementById("summary-overview");
const summaryDefinitionsEl = document.getElementById("summary-definitions");
const summaryConceptsEl = document.getElementById("summary-concepts");
const summaryExamPointsEl = document.getElementById("summary-exam-points");
const summaryRevisionNotesEl = document.getElementById("summary-revision-notes");
const summaryNoteEl = document.getElementById("summary-note");

// Quiz elements
const quizToolbar = document.getElementById("quiz-toolbar");
const quizProgressText = document.getElementById("quiz-progress-text");
const quizScoreLive = document.getElementById("quiz-score-live");
const quizNewBtn = document.getElementById("quiz-new-btn");
const quizEmpty = document.getElementById("quiz-empty");
const quizEmptyTitle = document.getElementById("quiz-empty-title");
const quizEmptyDesc = document.getElementById("quiz-empty-desc");
const generateQuizBtn = document.getElementById("generate-quiz-btn");
const quizLoading = document.getElementById("quiz-loading");
const quizError = document.getElementById("quiz-error");
const quizErrorText = document.getElementById("quiz-error-text");
const quizErrorRetryBtn = document.getElementById("quiz-error-retry-btn");
const quizView = document.getElementById("quiz-view");
const quizProgressFill = document.getElementById("quiz-progress-fill");
const quizQuestionEl = document.getElementById("quiz-question");
const quizOptionsEl = document.getElementById("quiz-options");
const quizFeedback = document.getElementById("quiz-feedback");
const quizFeedbackTitle = document.getElementById("quiz-feedback-title");
const quizFeedbackExplanation = document.getElementById("quiz-feedback-explanation");
const quizNextBtn = document.getElementById("quiz-next-btn");
const quizResults = document.getElementById("quiz-results");
const quizFinalScore = document.getElementById("quiz-final-score");
const quizFinalPercent = document.getElementById("quiz-final-percent");
const quizFinalMessage = document.getElementById("quiz-final-message");
const quizRetryBtn = document.getElementById("quiz-retry-btn");
const quizRegenerateBtn = document.getElementById("quiz-regenerate-btn");
const quizNoteEl = document.getElementById("quiz-note");

// Chat elements
const chatMessagesEl = document.getElementById("chat-messages");
const chatToolbar = document.getElementById("chat-toolbar");
const clearChatBtn = document.getElementById("clear-chat-btn");
const chatEmpty = document.getElementById("chat-empty");
const chatEmptyTitle = document.getElementById("chat-empty-title");
const chatEmptyDesc = document.getElementById("chat-empty-desc");
const chatMessageList = document.getElementById("chat-message-list");
const chatLoading = document.getElementById("chat-loading");
const chatError = document.getElementById("chat-error");
const chatErrorText = document.getElementById("chat-error-text");
const chatCoverageNote = document.getElementById("chat-coverage-note");
const suggestedQuestionsEl = document.getElementById("suggested-questions");
const suggestionChips = document.querySelectorAll(".suggestion-chip");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const chatSendBtn = document.getElementById("chat-send-btn");

// ==================== 2. APP STATE ====================
let currentPdf = null;

let isGeneratingSummary = false;

let isGeneratingQuiz = false;
let quizQuestions = [];
let currentQuestionIndex = 0;
let quizScore = 0;
let hasAnsweredCurrent = false;

let chatHistory = [];
let isSendingChat = false;

// ==================== 3. SHARED HELPERS ====================

function isValidPdf(file) {
  const hasPdfExtension = file.name.toLowerCase().endsWith(".pdf");
  const hasPdfMimeType = file.type === "application/pdf" || file.type === "";
  return hasPdfExtension && hasPdfMimeType;
}

function formatFileSize(bytes) {
  if (bytes < 1024) {
    return bytes + " B";
  }
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return kilobytes.toFixed(1) + " KB";
  }
  return (kilobytes / 1024).toFixed(2) + " MB";
}

function formatPageCount(count) {
  return count === 1 ? "1 page" : count + " pages";
}

function showInlineMessage(element, text, type) {
  element.textContent = text;
  element.className = "state-inline-message " + type;
}

function hideInlineMessage(element) {
  element.textContent = "";
  element.className = "state-inline-message hidden";
}

function toggleSidebar(isOpen) {
  sidebar.classList.toggle("open", isOpen);
  sidebarOverlay.classList.toggle("show", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
}

/**
 * Switches between Summary, Quiz, and Chat tabs.
 */
function switchTab(tabName) {
  tabButtons.forEach(function (btn) {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
    btn.tabIndex = isActive ? 0 : -1;
  });

  tabPanels.forEach(function (panel) {
    const isActive = panel.id === "panel-" + tabName;
    panel.classList.toggle("active", isActive);
    panel.hidden = !isActive;
  });

  if (tabName === "chat" && currentPdf) {
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }
}

/**
 * Updates the sidebar PDF box and main workspace document header.
 */
function updateDocumentHeader(fileSize) {
  if (currentPdf) {
    const pageText = formatPageCount(currentPdf.pageCount);
    sidebarPdfEmpty.classList.add("hidden");
    sidebarPdfDetails.classList.remove("hidden");
    sidebarPdfName.textContent = currentPdf.filename;
    sidebarPdfMeta.textContent = fileSize
      ? pageText + " • " + formatFileSize(fileSize)
      : pageText;

    docTitleEl.textContent = currentPdf.filename;
    docPageCountEl.textContent = pageText;
  } else {
    sidebarPdfEmpty.classList.remove("hidden");
    sidebarPdfDetails.classList.add("hidden");
    sidebarPdfName.textContent = "";
    sidebarPdfMeta.textContent = "";

    docTitleEl.textContent = "No document selected";
    docPageCountEl.textContent = "";
  }
}

// ==================== 4. PDF UPLOAD & REMOVAL ====================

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
    // Ignore cleanup errors so the UI still resets cleanly
  }
}

async function handleFiles(fileList) {
  if (!fileList || fileList.length === 0) {
    return;
  }

  if (fileList.length > 1) {
    showInlineMessage(uploadMessage, "Please select one PDF at a time.", "error");
    pdfInput.value = "";
    return;
  }

  const file = fileList[0];

  if (!isValidPdf(file)) {
    showInlineMessage(uploadMessage, "Only PDF (.pdf) files are allowed.", "error");
    pdfInput.value = "";
    return;
  }

  const formData = new FormData();
  formData.append("file", file);

  showInlineMessage(uploadMessage, "Uploading PDF...", "info");
  uploadBtn.disabled = true;

  try {
    const response = await fetch("/upload", {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      showInlineMessage(
        uploadMessage,
        data.error || "Could not process this PDF.",
        "error"
      );
      return;
    }

    if (currentPdf && currentPdf.storedFilename) {
      deleteFromServer(currentPdf.storedFilename);
    }

    currentPdf = {
      filename: data.filename,
      storedFilename: data.stored_filename,
      pageCount: data.page_count,
    };

    updateDocumentHeader(file.size);
    resetAllTabStates();
    showInlineMessage(uploadMessage, "PDF ready.", "success");
    toggleSidebar(false);
  } catch (_err) {
    showInlineMessage(
      uploadMessage,
      "Unable to reach the server. Is Flask running?",
      "error"
    );
  } finally {
    uploadBtn.disabled = false;
    pdfInput.value = "";
  }
}

async function removeSelectedFile() {
  if (currentPdf && currentPdf.storedFilename) {
    await deleteFromServer(currentPdf.storedFilename);
  }

  currentPdf = null;
  pdfInput.value = "";
  updateDocumentHeader();
  resetAllTabStates();
  hideInlineMessage(uploadMessage);
}

/**
 * Resets Summary, Quiz, and Chat tabs to consistent empty states
 * matching whether a PDF is currently loaded.
 */
function resetAllTabStates() {
  resetSummaryState();
  resetQuizState();
  resetChatState();
}

// ==================== 5. SUMMARY TAB ====================

function resetSummaryState() {
  summaryToolbar.classList.add("hidden");
  summaryLoading.classList.add("hidden");
  summaryError.classList.add("hidden");
  summaryContent.classList.add("hidden");
  summaryNoteEl.classList.add("hidden");
  summaryNoteEl.textContent = "";
  summaryOverviewEl.textContent = "";
  summaryDefinitionsEl.textContent = "";
  summaryConceptsEl.textContent = "";
  summaryExamPointsEl.textContent = "";
  summaryRevisionNotesEl.textContent = "";

  summaryEmpty.classList.remove("hidden");
  if (currentPdf) {
    summaryEmptyTitle.textContent = "No summary yet";
    summaryEmptyDesc.textContent =
      "Generate a structured note from " + currentPdf.filename + ".";
    generateSummaryBtn.classList.remove("hidden");
  } else {
    summaryEmptyTitle.textContent = "No PDF uploaded";
    summaryEmptyDesc.textContent =
      "Upload a PDF from the sidebar to generate a structured summary.";
    generateSummaryBtn.classList.add("hidden");
  }
}

function renderBulletList(listElement, items, emptyText) {
  listElement.textContent = "";

  if (!Array.isArray(items) || items.length === 0) {
    const li = document.createElement("li");
    li.className = "doc-empty-note";
    li.textContent = emptyText;
    listElement.appendChild(li);
    return;
  }

  items.forEach(function (item) {
    const li = document.createElement("li");
    li.textContent = String(item);
    listElement.appendChild(li);
  });
}

function renderDefinitions(listElement, definitions) {
  listElement.textContent = "";

  if (!Array.isArray(definitions) || definitions.length === 0) {
    const emptyNote = document.createElement("p");
    emptyNote.className = "doc-empty-note";
    emptyNote.textContent = "No specific definitions were found in this document.";
    listElement.appendChild(emptyNote);
    return;
  }

  definitions.forEach(function (entry) {
    const wrapper = document.createElement("div");
    wrapper.className = "definition-item";

    const dt = document.createElement("dt");
    dt.textContent = entry.term || "";

    const dd = document.createElement("dd");
    dd.textContent = entry.definition || "";

    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    listElement.appendChild(wrapper);
  });
}

async function generateSummary() {
  if (isGeneratingSummary || !currentPdf) {
    return;
  }

  isGeneratingSummary = true;
  generateSummaryBtn.disabled = true;
  regenerateSummaryBtn.disabled = true;
  summaryRetryBtn.disabled = true;

  summaryEmpty.classList.add("hidden");
  summaryError.classList.add("hidden");
  summaryContent.classList.add("hidden");
  summaryToolbar.classList.add("hidden");
  summaryNoteEl.classList.add("hidden");
  summaryLoading.classList.remove("hidden");

  try {
    const response = await fetch("/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stored_filename: currentPdf.storedFilename }),
    });

    const data = await response.json();

    if (!response.ok) {
      summaryErrorText.textContent =
        data.error || "Could not generate a summary. Please try again.";
      summaryError.classList.remove("hidden");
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
        "Note: This PDF is very long, so the summary covers the first portion of text.";
      summaryNoteEl.classList.remove("hidden");
    }

    summaryToolbar.classList.remove("hidden");
    summaryContent.classList.remove("hidden");
  } catch (_err) {
    summaryErrorText.textContent =
      "Unable to reach the server. Please make sure Flask is running.";
    summaryError.classList.remove("hidden");
  } finally {
    isGeneratingSummary = false;
    summaryLoading.classList.add("hidden");
    generateSummaryBtn.disabled = false;
    regenerateSummaryBtn.disabled = false;
    summaryRetryBtn.disabled = false;
  }
}

// ==================== 6. QUIZ TAB ====================

function resetQuizState() {
  quizQuestions = [];
  currentQuestionIndex = 0;
  quizScore = 0;
  hasAnsweredCurrent = false;

  quizToolbar.classList.add("hidden");
  quizLoading.classList.add("hidden");
  quizError.classList.add("hidden");
  quizView.classList.add("hidden");
  quizResults.classList.add("hidden");
  quizFeedback.className = "quiz-feedback hidden";
  quizNextBtn.classList.add("hidden");
  quizNoteEl.classList.add("hidden");
  quizNoteEl.textContent = "";
  quizQuestionEl.textContent = "";
  quizOptionsEl.textContent = "";

  quizEmpty.classList.remove("hidden");
  if (currentPdf) {
    quizEmptyTitle.textContent = "No quiz yet";
    quizEmptyDesc.textContent =
      "Generate 10 multiple-choice questions from " + currentPdf.filename + ".";
    generateQuizBtn.classList.remove("hidden");
  } else {
    quizEmptyTitle.textContent = "No PDF uploaded";
    quizEmptyDesc.textContent =
      "Upload a PDF from the sidebar to generate a 10-question quiz.";
    generateQuizBtn.classList.add("hidden");
  }
}

function validateMcqQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return false;
  }

  return questions.every(function (item) {
    const hasQuestion =
      typeof item.question === "string" && item.question.trim().length > 0;
    const hasExplanation =
      typeof item.explanation === "string" && item.explanation.trim().length > 0;
    const hasFourOptions =
      Array.isArray(item.options) &&
      item.options.length === 4 &&
      item.options.every(function (opt) {
        return typeof opt === "string" && opt.trim().length > 0;
      });
    const hasValidIndex =
      Number.isInteger(item.correct_index) &&
      item.correct_index >= 0 &&
      item.correct_index < 4;

    return hasQuestion && hasExplanation && hasFourOptions && hasValidIndex;
  });
}

function renderCurrentQuestion() {
  const total = quizQuestions.length;
  const current = quizQuestions[currentQuestionIndex];
  const letters = ["A", "B", "C", "D"];

  hasAnsweredCurrent = false;

  quizProgressText.textContent =
    "Question " + (currentQuestionIndex + 1) + " of " + total;
  quizScoreLive.textContent = "Score: " + quizScore;
  quizProgressFill.style.width =
    (((currentQuestionIndex + 1) / total) * 100).toFixed(1) + "%";

  quizQuestionEl.textContent = current.question;
  quizOptionsEl.textContent = "";

  current.options.forEach(function (optionText, index) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quiz-option";

    const letterEl = document.createElement("span");
    letterEl.className = "quiz-option-letter";
    letterEl.textContent = letters[index];

    const textEl = document.createElement("span");
    textEl.textContent = optionText;

    btn.appendChild(letterEl);
    btn.appendChild(textEl);

    btn.addEventListener("click", function () {
      handleOptionSelect(index);
    });

    quizOptionsEl.appendChild(btn);
  });

  quizFeedback.className = "quiz-feedback hidden";
  quizFeedbackTitle.textContent = "";
  quizFeedbackExplanation.textContent = "";

  quizNextBtn.classList.add("hidden");
  quizNextBtn.textContent =
    currentQuestionIndex === total - 1 ? "View Results" : "Next Question";
}

function handleOptionSelect(selectedIndex) {
  if (hasAnsweredCurrent) {
    return;
  }

  hasAnsweredCurrent = true;
  const current = quizQuestions[currentQuestionIndex];
  const isCorrect = selectedIndex === current.correct_index;
  const optionButtons = quizOptionsEl.querySelectorAll(".quiz-option");

  optionButtons.forEach(function (btn, index) {
    btn.disabled = true;
    if (index === current.correct_index) {
      btn.classList.add("correct");
    } else if (index === selectedIndex && !isCorrect) {
      btn.classList.add("incorrect");
    }
  });

  if (isCorrect) {
    quizScore += 1;
    quizFeedback.className = "quiz-feedback correct";
    quizFeedbackTitle.textContent = "Correct";
  } else {
    quizFeedback.className = "quiz-feedback incorrect";
    quizFeedbackTitle.textContent =
      "Incorrect — Correct answer: " + current.options[current.correct_index];
  }

  quizScoreLive.textContent = "Score: " + quizScore;
  quizFeedbackExplanation.textContent = current.explanation;
  quizNextBtn.classList.remove("hidden");
}

function showQuizResults() {
  const total = quizQuestions.length;
  const percentage = Math.round((quizScore / total) * 100);

  quizToolbar.classList.add("hidden");
  quizView.classList.add("hidden");
  quizResults.classList.remove("hidden");
  quizFinalScore.textContent = quizScore + " / " + total;
  quizFinalPercent.textContent = percentage + "%";

  if (percentage >= 80) {
    quizFinalMessage.textContent =
      "Strong understanding of the material.";
  } else if (percentage >= 50) {
    quizFinalMessage.textContent =
      "Solid start. Review any missed explanations and try again.";
  } else {
    quizFinalMessage.textContent =
      "Revisit your notes and retry the quiz when ready.";
  }
}

function handleNextQuestion() {
  if (currentQuestionIndex < quizQuestions.length - 1) {
    currentQuestionIndex += 1;
    renderCurrentQuestion();
  } else {
    showQuizResults();
  }
}

function retryQuiz() {
  if (quizQuestions.length === 0) {
    return;
  }

  currentQuestionIndex = 0;
  quizScore = 0;
  hasAnsweredCurrent = false;

  quizResults.classList.add("hidden");
  quizToolbar.classList.remove("hidden");
  quizView.classList.remove("hidden");
  renderCurrentQuestion();
}

async function generateQuiz() {
  if (isGeneratingQuiz || !currentPdf) {
    return;
  }

  isGeneratingQuiz = true;
  generateQuizBtn.disabled = true;
  quizNewBtn.disabled = true;
  quizRegenerateBtn.disabled = true;
  quizErrorRetryBtn.disabled = true;

  quizEmpty.classList.add("hidden");
  quizError.classList.add("hidden");
  quizToolbar.classList.add("hidden");
  quizView.classList.add("hidden");
  quizResults.classList.add("hidden");
  quizNoteEl.classList.add("hidden");
  quizLoading.classList.remove("hidden");

  try {
    const response = await fetch("/generate-mcqs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stored_filename: currentPdf.storedFilename }),
    });

    const data = await response.json();

    if (!response.ok) {
      quizErrorText.textContent =
        data.error || "Could not generate quiz questions. Please try again.";
      quizError.classList.remove("hidden");
      return;
    }

    if (!validateMcqQuestions(data.questions)) {
      quizErrorText.textContent =
        "Received invalid quiz questions from the server. Please try again.";
      quizError.classList.remove("hidden");
      return;
    }

    quizQuestions = data.questions;
    currentQuestionIndex = 0;
    quizScore = 0;

    if (data.truncated) {
      quizNoteEl.textContent =
        "Note: This PDF is very long, so questions cover the first portion of text.";
      quizNoteEl.classList.remove("hidden");
    }

    quizToolbar.classList.remove("hidden");
    quizView.classList.remove("hidden");
    renderCurrentQuestion();
  } catch (_err) {
    quizErrorText.textContent =
      "Unable to reach the server. Please make sure Flask is running.";
    quizError.classList.remove("hidden");
  } finally {
    isGeneratingQuiz = false;
    quizLoading.classList.add("hidden");
    generateQuizBtn.disabled = false;
    quizNewBtn.disabled = false;
    quizRegenerateBtn.disabled = false;
    quizErrorRetryBtn.disabled = false;
  }
}

// ==================== 7. CHAT TAB (SAFE MARKDOWN RENDERING) ====================

function resetChatState() {
  chatHistory = [];
  chatMessageList.textContent = "";
  chatLoading.classList.add("hidden");
  chatError.classList.add("hidden");
  chatErrorText.textContent = "";
  chatCoverageNote.classList.add("hidden");
  chatCoverageNote.textContent = "";
  chatInput.value = "";

  chatToolbar.classList.add("hidden");
  chatEmpty.classList.remove("hidden");

  if (currentPdf) {
    chatEmptyTitle.textContent = "Ask a question about your notes";
    chatEmptyDesc.textContent =
      "Answers are grounded strictly in " + currentPdf.filename + ".";
    suggestedQuestionsEl.classList.remove("hidden");
    setChatComposerDisabled(false);
  } else {
    chatEmptyTitle.textContent = "No PDF uploaded";
    chatEmptyDesc.textContent =
      "Upload a PDF from the sidebar to ask questions about your notes.";
    suggestedQuestionsEl.classList.add("hidden");
    setChatComposerDisabled(true);
  }
}

function clearChatMessages() {
  if (!currentPdf) {
    return;
  }
  resetChatState();
  chatInput.focus();
}

function setChatComposerDisabled(isDisabled) {
  chatInput.disabled = isDisabled;
  chatSendBtn.disabled = isDisabled;
  clearChatBtn.disabled = isDisabled;
  suggestionChips.forEach(function (chip) {
    chip.disabled = isDisabled;
  });
}

function setChatBusy(isBusy) {
  isSendingChat = isBusy;
  chatSendBtn.textContent = isBusy ? "Sending..." : "Send";
  setChatComposerDisabled(isBusy || !currentPdf);
}

/**
 * Safely renders inline Markdown (**bold**, __bold__, `code`, *italic*)
 * and page references like (Page 3) or (Pages 2-4) using ONLY DOM nodes
 * and textContent — never innerHTML.
 */
function appendInlineMarkdown(parent, text) {
  const tokenPattern =
    /(\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|`([^`\n]+?)`|\*([^\s*](?:[^*\n]*?[^\s*])?)\*|\((Pages?\s+\d+(?:\s*[-–,]\s*\d+)*)\))/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenPattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(
        document.createTextNode(text.slice(lastIndex, match.index))
      );
    }

    if (match[2] !== undefined || match[3] !== undefined) {
      const strong = document.createElement("strong");
      strong.textContent = match[2] !== undefined ? match[2] : match[3];
      parent.appendChild(strong);
    } else if (match[4] !== undefined) {
      const code = document.createElement("code");
      code.textContent = match[4];
      parent.appendChild(code);
    } else if (match[5] !== undefined) {
      const em = document.createElement("em");
      em.textContent = match[5];
      parent.appendChild(em);
    } else if (match[6] !== undefined) {
      const ref = document.createElement("span");
      ref.className = "source-ref";
      ref.textContent = match[6];
      parent.appendChild(ref);
    }

    lastIndex = tokenPattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

/**
 * Safely converts AI Markdown (headings, bold/italic, inline code,
 * bullet lists, numbered lists, nested sub-bullets, and horizontal dividers)
 * into sanitized DOM nodes without ever inserting unsanitized HTML.
 */
function renderSafeMarkdown(markdownText) {
  const container = document.createElement("div");
  container.className = "chat-markdown";

  const lines = String(markdownText || "").split(/\r?\n/);
  let currentList = null;
  let currentListType = null;
  let currentParagraph = null;

  function flushParagraph() {
    currentParagraph = null;
  }

  function flushList() {
    currentList = null;
    currentListType = null;
  }

  lines.forEach(function (rawLine) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      return;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph();
      flushList();
      container.appendChild(document.createElement("hr"));
      return;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      flushList();
      const headingEl = document.createElement(headingMatch[1].length <= 2 ? "h4" : "h5");
      appendInlineMarkdown(headingEl, headingMatch[2]);
      container.appendChild(headingEl);
      return;
    }

    const bulletMatch = rawLine.match(/^(\s*)[*-]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      const isNested = bulletMatch[1].length >= 2;
      const li = document.createElement("li");
      appendInlineMarkdown(li, bulletMatch[2]);

      if (isNested && currentList && currentList.lastElementChild) {
        const lastLi = currentList.lastElementChild;
        let subList = lastLi.querySelector(":scope > ul");
        if (!subList) {
          subList = document.createElement("ul");
          lastLi.appendChild(subList);
        }
        subList.appendChild(li);
      } else {
        if (currentListType !== "ul") {
          flushList();
          currentList = document.createElement("ul");
          currentListType = "ul";
          container.appendChild(currentList);
        }
        currentList.appendChild(li);
      }
      return;
    }

    const orderedMatch = rawLine.match(/^\s*\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      if (currentListType !== "ol") {
        flushList();
        currentList = document.createElement("ol");
        currentListType = "ol";
        container.appendChild(currentList);
      }
      const li = document.createElement("li");
      appendInlineMarkdown(li, orderedMatch[1]);
      currentList.appendChild(li);
      return;
    }

    flushList();
    if (!currentParagraph) {
      currentParagraph = document.createElement("p");
      container.appendChild(currentParagraph);
    } else {
      currentParagraph.appendChild(document.createElement("br"));
    }
    appendInlineMarkdown(currentParagraph, trimmed);
  });

  return container;
}

function appendChatMessage(role, text) {
  chatEmpty.classList.add("hidden");
  chatToolbar.classList.remove("hidden");

  const bubble = document.createElement("div");
  bubble.className =
    "chat-message " +
    (role === "user" ? "chat-message-user" : "chat-message-assistant");

  const label = document.createElement("span");
  label.className = "chat-message-label";
  label.textContent = role === "user" ? "You" : "StudyAI";
  bubble.appendChild(label);

  if (role === "assistant") {
    bubble.appendChild(renderSafeMarkdown(text));
  } else {
    const body = document.createElement("span");
    body.textContent = text;
    bubble.appendChild(body);
  }

  chatMessageList.appendChild(bubble);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function formatPageList(pages) {
  if (!Array.isArray(pages) || pages.length === 0) {
    return "";
  }
  if (pages.length <= 8) {
    return pages.join(", ");
  }
  return pages.slice(0, 8).join(", ") + "...";
}

async function sendChatMessage(rawQuestion) {
  if (isSendingChat || !currentPdf) {
    return;
  }

  const question = rawQuestion.trim();
  if (!question) {
    chatErrorText.textContent = "Please enter a question before sending.";
    chatError.classList.remove("hidden");
    return;
  }

  chatError.classList.add("hidden");
  const historyToSend = chatHistory.slice();

  appendChatMessage("user", question);
  chatInput.value = "";

  setChatBusy(true);
  chatLoading.classList.remove("hidden");
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;

  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stored_filename: currentPdf.storedFilename,
        question: question,
        history: historyToSend,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      chatErrorText.textContent =
        data.error || "Could not get an answer. Please try again.";
      chatError.classList.remove("hidden");
      return;
    }

    const answerText = data.answer || "";
    appendChatMessage("assistant", answerText);

    chatHistory.push({ role: "user", text: question });
    chatHistory.push({ role: "assistant", text: answerText });

    if (data.partial_context) {
      chatCoverageNote.textContent =
        "Searched pages " +
        formatPageList(data.pages_used) +
        " of " +
        data.total_pages +
        " for relevance.";
      chatCoverageNote.classList.remove("hidden");
    } else {
      chatCoverageNote.textContent = "";
      chatCoverageNote.classList.add("hidden");
    }
  } catch (_err) {
    chatErrorText.textContent =
      "Unable to reach the server. Please make sure Flask is running.";
    chatError.classList.remove("hidden");
  } finally {
    chatLoading.classList.add("hidden");
    setChatBusy(false);
    chatInput.focus();
  }
}

// ==================== 8. EVENT LISTENERS ====================

// Sidebar mobile drawer
menuToggle.addEventListener("click", function () {
  const isOpen = sidebar.classList.contains("open");
  toggleSidebar(!isOpen);
});

sidebarOverlay.addEventListener("click", function () {
  toggleSidebar(false);
});

// Upload PDF button, dropzone, and keyboard support
uploadBtn.addEventListener("click", function (event) {
  event.stopPropagation();
  pdfInput.click();
});

dropzone.addEventListener("click", function () {
  pdfInput.click();
});

dropzone.addEventListener("keydown", function (event) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    pdfInput.click();
  }
});

pdfInput.addEventListener("change", function () {
  handleFiles(pdfInput.files);
});

dropzone.addEventListener("dragover", function (event) {
  event.preventDefault();
  dropzone.classList.add("drag-over");
});

dropzone.addEventListener("dragleave", function () {
  dropzone.classList.remove("drag-over");
});

dropzone.addEventListener("drop", function (event) {
  event.preventDefault();
  dropzone.classList.remove("drag-over");
  handleFiles(event.dataTransfer.files);
});

removeBtn.addEventListener("click", removeSelectedFile);

// Tab switching (click + left/right arrow keys)
tabButtons.forEach(function (btn, index) {
  btn.addEventListener("click", function () {
    switchTab(btn.dataset.tab);
  });

  btn.addEventListener("keydown", function (event) {
    if (event.key === "ArrowRight") {
      const next = tabButtons[(index + 1) % tabButtons.length];
      switchTab(next.dataset.tab);
      next.focus();
    } else if (event.key === "ArrowLeft") {
      const prev =
        tabButtons[(index - 1 + tabButtons.length) % tabButtons.length];
      switchTab(prev.dataset.tab);
      prev.focus();
    }
  });
});

// Summary actions
generateSummaryBtn.addEventListener("click", generateSummary);
regenerateSummaryBtn.addEventListener("click", generateSummary);
summaryRetryBtn.addEventListener("click", generateSummary);

// Quiz actions
generateQuizBtn.addEventListener("click", generateQuiz);
quizNewBtn.addEventListener("click", generateQuiz);
quizErrorRetryBtn.addEventListener("click", generateQuiz);
quizNextBtn.addEventListener("click", handleNextQuestion);
quizRetryBtn.addEventListener("click", retryQuiz);
quizRegenerateBtn.addEventListener("click", generateQuiz);

// Chat actions
chatForm.addEventListener("submit", function (event) {
  event.preventDefault();
  sendChatMessage(chatInput.value);
});

clearChatBtn.addEventListener("click", clearChatMessages);

suggestionChips.forEach(function (chip) {
  chip.addEventListener("click", function () {
    sendChatMessage(chip.dataset.question);
  });
});

// Initial empty state setup
updateDocumentHeader();
resetAllTabStates();
