import json
import os
from pathlib import Path
import uuid

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from google import genai
from google.genai import errors as genai_errors
from pydantic import BaseModel, Field
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from werkzeug.utils import secure_filename

# ==================== APP CONFIGURATION ====================
app = Flask(__name__)

# Base folder of the project (studyAI/)
BASE_DIR = Path(__file__).resolve().parent

# Load environment variables from studyAI/.env (keeps the API key out of code)
load_dotenv(BASE_DIR / ".env")

# Folder where uploaded PDFs are stored (already ignored in .gitignore)
UPLOAD_FOLDER = BASE_DIR / "uploads"
UPLOAD_FOLDER.mkdir(parents=True, exist_ok=True)

# Limit upload size to 10 MB
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

ALLOWED_EXTENSIONS = {".pdf"}
ALLOWED_MIME_TYPES = {"application/pdf", "application/octet-stream", ""}

# Gemini settings
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
MAX_SUMMARY_CHARS = 40000  # Limits prompt size for very large PDFs
MCQ_COUNT = 10
MAX_CHAT_CHARS = 30000  # Keeps chat API usage efficient for long PDFs
MAX_CHAT_HISTORY = 6  # Send only recent turns to save tokens
MAX_QUESTION_LENGTH = 1000

STOP_WORDS = {
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
    "to", "of", "in", "on", "at", "for", "with", "by", "from", "about",
    "as", "into", "and", "or", "but", "if", "then", "that", "this", "these",
    "those", "it", "its", "me", "my", "you", "your", "we", "our", "they",
    "what", "which", "who", "whom", "where", "when", "why", "how", "can",
    "could", "should", "would", "do", "does", "did", "give", "tell", "show",
    "please", "explain", "notes", "pdf", "document", "topic",
}


# ==================== STRUCTURED SUMMARY SCHEMA ====================
class DefinitionItem(BaseModel):
    term: str = Field(description="Important term from the study notes.")
    definition: str = Field(description="Clear, beginner-friendly definition.")


class StudySummary(BaseModel):
    chapter_overview: str = Field(
        description="A concise overview of the main topic covered in the document."
    )
    important_definitions: list[DefinitionItem] = Field(
        description="Important terms and definitions found in the notes."
    )
    key_concepts: list[str] = Field(
        description="Core concepts explained as clear bullet points."
    )
    important_exam_points: list[str] = Field(
        description="High-priority facts, formulas, or ideas likely to appear in exams."
    )
    quick_revision_notes: list[str] = Field(
        description="Short, memorable bullet points for quick last-minute revision."
    )


# ==================== STRUCTURED MCQ SCHEMA ====================
class MCQItem(BaseModel):
    question: str = Field(description="A clear, exam-oriented multiple-choice question.")
    options: list[str] = Field(
        description="Exactly 4 distinct answer options without A/B/C/D prefixes."
    )
    correct_answer: str = Field(
        description="The exact text of the single correct option from the options list."
    )
    explanation: str = Field(
        description="A brief explanation of why the correct answer is right."
    )


class MCQQuiz(BaseModel):
    questions: list[MCQItem] = Field(
        description="Exactly 10 exam-oriented multiple-choice questions."
    )


# ==================== HELPER FUNCTIONS ====================
def has_pdf_extension(filename):
    """Return True if the filename ends with .pdf (case-insensitive)."""
    return Path(filename).suffix.lower() in ALLOWED_EXTENSIONS


def has_pdf_signature(file_stream):
    """
    Check the first 5 bytes of the uploaded file.
    Real PDF files start with '%PDF-'.
    """
    header = file_stream.read(5)
    file_stream.seek(0)  # Reset stream so Flask can save the full file afterward
    return header == b"%PDF-"


def extract_text_from_pdf(file_path):
    """
    Read a PDF file using pypdf and return (page_count, extracted_text).
    Raises ValueError with a user-friendly message if the PDF is invalid or empty.
    """
    if file_path.stat().st_size == 0:
        raise ValueError("The uploaded PDF file is empty.")

    try:
        reader = PdfReader(str(file_path))
    except (PdfReadError, OSError, ValueError) as exc:
        raise ValueError("This file could not be read as a valid PDF.") from exc

    if reader.is_encrypted:
        raise ValueError(
            "This PDF is password-protected. Please upload an unlocked PDF."
        )

    page_count = len(reader.pages)
    if page_count == 0:
        raise ValueError("This PDF contains no pages.")

    text_parts = []
    for page in reader.pages:
        try:
            page_text = page.extract_text() or ""
        except Exception:
            page_text = ""
        text_parts.append(page_text)

    extracted_text = "\n\n".join(text_parts).strip()

    if not extracted_text:
        raise ValueError(
            "No readable text was found in this PDF. "
            "It may be empty or contain only scanned images."
        )

    return page_count, extracted_text


def resolve_uploaded_file(stored_filename):
    """Return a safe Path inside uploads/ if the file exists, otherwise None."""
    if not stored_filename or not isinstance(stored_filename, str):
        return None

    # Keep only the filename part (strips any folder paths like ../)
    safe_name = Path(stored_filename).name
    target_path = (UPLOAD_FOLDER / safe_name).resolve()

    if target_path.parent == UPLOAD_FOLDER.resolve() and target_path.is_file():
        return target_path

    return None


def delete_uploaded_file(stored_filename):
    """Safely delete a file inside uploads/, preventing path traversal."""
    target_path = resolve_uploaded_file(stored_filename)
    if target_path:
        target_path.unlink()
        return True
    return False


def generate_study_summary(pdf_text):
    """
    Send extracted PDF text to the Gemini API and return a structured summary dict.
    Raises RuntimeError with a (message, http_status) tuple on known failures.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise RuntimeError(
            (
                "Gemini API key is not configured. Add GEMINI_API_KEY to your .env file.",
                500,
            )
        )

    was_truncated = len(pdf_text) > MAX_SUMMARY_CHARS
    text_for_prompt = pdf_text[:MAX_SUMMARY_CHARS]

    prompt = (
        "You are a helpful study assistant for students.\n"
        "Using ONLY the study notes below, generate clear, accurate, beginner-friendly "
        "study summary notes with these sections:\n"
        "1. chapter_overview: a short paragraph summarizing the document.\n"
        "2. important_definitions: key terms and their definitions.\n"
        "3. key_concepts: bullet points explaining core ideas.\n"
        "4. important_exam_points: high-priority exam takeaways.\n"
        "5. quick_revision_notes: brief bullet points for fast revision.\n\n"
        "If a section has few details in the text, provide only what is supported by the text "
        "without inventing facts.\n\n"
        "STUDY NOTES:\n"
        f"{text_for_prompt}"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "response_schema": StudySummary,
            },
        )
    except genai_errors.APIError as err:
        code = getattr(err, "code", None)
        error_text = str(err)

        if code == 429:
            if "PerDay" in error_text:
                message = (
                    "Your daily Gemini API quota has been reached. "
                    "Please try again tomorrow or check your API billing plan."
                )
            else:
                message = (
                    "Gemini API rate limit reached. Please wait a minute and try again."
                )
            raise RuntimeError((message, 429)) from err

        if code in (401, 403):
            raise RuntimeError(
                (
                    "Invalid or unauthorized Gemini API key. "
                    "Please check GEMINI_API_KEY in your .env file.",
                    401,
                )
            ) from err

        if code == 404:
            raise RuntimeError(
                (
                    f"The Gemini model '{GEMINI_MODEL}' was not found. "
                    "Check GEMINI_MODEL in your .env file.",
                    404,
                )
            ) from err

        if code in (500, 503, 504):
            raise RuntimeError(
                (
                    "The Gemini service is temporarily unavailable. "
                    "Please try again in a moment.",
                    503,
                )
            ) from err

        raise RuntimeError(
            ("A Gemini API error occurred while generating the summary.", 502)
        ) from err
    except Exception as err:
        raise RuntimeError(
            ("Could not connect to the Gemini API. Please try again later.", 500)
        ) from err

    # Parse structured JSON returned by Gemini
    if response.parsed is not None:
        summary_data = response.parsed.model_dump()
    elif response.text:
        try:
            summary_data = json.loads(response.text)
        except json.JSONDecodeError as err:
            raise RuntimeError(
                ("Gemini returned an unexpected response format. Please try again.", 502)
            ) from err
    else:
        raise RuntimeError(
            ("Gemini returned an empty summary. Please try again.", 502)
        )

    return summary_data, was_truncated


def validate_mcq_questions(raw_questions):
    """
    Validate AI-generated MCQs before sending them to the frontend.
    Each valid question must have non-empty text, an explanation,
    exactly 4 distinct options, and a correct_answer matching one option.
    """
    if not isinstance(raw_questions, list):
        raise RuntimeError(
            ("Gemini returned an invalid MCQ format. Please try again.", 502)
        )

    valid_questions = []

    for item in raw_questions:
        if not isinstance(item, dict):
            continue

        question_text = str(item.get("question", "")).strip()
        explanation_text = str(item.get("explanation", "")).strip()
        raw_options = item.get("options")
        correct_answer = str(item.get("correct_answer", "")).strip()

        if not question_text or not explanation_text or not correct_answer:
            continue

        if not isinstance(raw_options, list) or len(raw_options) != 4:
            continue

        cleaned_options = [str(opt).strip() for opt in raw_options]

        # Reject empty options or duplicate options
        if any(not opt for opt in cleaned_options):
            continue
        if len({opt.lower() for opt in cleaned_options}) != 4:
            continue

        # Find which option matches correct_answer (exact first, then case-insensitive)
        correct_index = -1
        for idx, opt in enumerate(cleaned_options):
            if opt == correct_answer:
                correct_index = idx
                break

        if correct_index == -1:
            for idx, opt in enumerate(cleaned_options):
                if opt.lower() == correct_answer.lower():
                    correct_index = idx
                    break

        if correct_index == -1:
            continue

        valid_questions.append(
            {
                "question": question_text,
                "options": cleaned_options,
                "correct_index": correct_index,
                "correct_answer": cleaned_options[correct_index],
                "explanation": explanation_text,
            }
        )

    if len(valid_questions) < MCQ_COUNT:
        raise RuntimeError(
            (
                f"Gemini returned only {len(valid_questions)} valid MCQs instead of "
                f"{MCQ_COUNT}. Please try generating again.",
                502,
            )
        )

    return valid_questions[:MCQ_COUNT]


def generate_mcqs(pdf_text):
    """
    Send extracted PDF text to the Gemini API and return 10 validated MCQs.
    Raises RuntimeError with a (message, http_status) tuple on known failures.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise RuntimeError(
            (
                "Gemini API key is not configured. Add GEMINI_API_KEY to your .env file.",
                500,
            )
        )

    was_truncated = len(pdf_text) > MAX_SUMMARY_CHARS
    text_for_prompt = pdf_text[:MAX_SUMMARY_CHARS]

    prompt = (
        f"You are an experienced exam tutor.\n"
        f"Using ONLY the study notes below, generate exactly {MCQ_COUNT} exam-oriented "
        "multiple-choice questions (MCQs) to test a student's understanding.\n\n"
        "Strict rules:\n"
        f"- Generate exactly {MCQ_COUNT} questions.\n"
        "- Each question must have exactly 4 distinct answer options.\n"
        "- Do NOT include prefixes like 'A)', 'B.', or '1.' inside the option text.\n"
        "- correct_answer must match the EXACT text of one of the 4 options.\n"
        "- Provide a clear, concise explanation for why the correct answer is right.\n"
        "- Base all questions strictly on the provided study notes without inventing facts.\n\n"
        "STUDY NOTES:\n"
        f"{text_for_prompt}"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "response_schema": MCQQuiz,
            },
        )
    except genai_errors.APIError as err:
        code = getattr(err, "code", None)
        error_text = str(err)

        if code == 429:
            if "PerDay" in error_text:
                message = (
                    "Your daily Gemini API quota has been reached. "
                    "Please try again tomorrow or check your API billing plan."
                )
            else:
                message = (
                    "Gemini API rate limit reached. Please wait a minute and try again."
                )
            raise RuntimeError((message, 429)) from err

        if code in (401, 403):
            raise RuntimeError(
                (
                    "Invalid or unauthorized Gemini API key. "
                    "Please check GEMINI_API_KEY in your .env file.",
                    401,
                )
            ) from err

        if code == 404:
            raise RuntimeError(
                (
                    f"The Gemini model '{GEMINI_MODEL}' was not found. "
                    "Check GEMINI_MODEL in your .env file.",
                    404,
                )
            ) from err

        if code in (500, 503, 504):
            raise RuntimeError(
                (
                    "The Gemini service is temporarily unavailable. "
                    "Please try again in a moment.",
                    503,
                )
            ) from err

        raise RuntimeError(
            ("A Gemini API error occurred while generating MCQs.", 502)
        ) from err
    except Exception as err:
        raise RuntimeError(
            ("Could not connect to the Gemini API. Please try again later.", 500)
        ) from err

    # Parse structured JSON returned by Gemini
    if response.parsed is not None:
        quiz_data = response.parsed.model_dump()
    elif response.text:
        try:
            quiz_data = json.loads(response.text)
        except json.JSONDecodeError as err:
            raise RuntimeError(
                ("Gemini returned an unexpected MCQ response format. Please try again.", 502)
            ) from err
    else:
        raise RuntimeError(
            ("Gemini returned an empty MCQ response. Please try again.", 502)
        )

    validated_questions = validate_mcq_questions(quiz_data.get("questions"))
    return validated_questions, was_truncated


# ==================== CHAT WITH NOTES HELPERS ====================
def extract_pages_from_pdf(file_path):
    """
    Read a PDF page by page and return a list of dicts:
    [{"page_number": 1, "text": "..."}, ...]
    Raises ValueError with a user-friendly message if invalid or empty.
    """
    if file_path.stat().st_size == 0:
        raise ValueError("The uploaded PDF file is empty.")

    try:
        reader = PdfReader(str(file_path))
    except (PdfReadError, OSError, ValueError) as exc:
        raise ValueError("This file could not be read as a valid PDF.") from exc

    if reader.is_encrypted:
        raise ValueError(
            "This PDF is password-protected. Please upload an unlocked PDF."
        )

    total_pages = len(reader.pages)
    if total_pages == 0:
        raise ValueError("This PDF contains no pages.")

    pages = []
    for index, page in enumerate(reader.pages, start=1):
        try:
            page_text = (page.extract_text() or "").strip()
        except Exception:
            page_text = ""
        if page_text:
            pages.append({"page_number": index, "text": page_text})

    if not pages:
        raise ValueError(
            "No readable text was found in this PDF. "
            "It may be empty or contain only scanned images."
        )

    return total_pages, pages


def extract_keywords(text):
    """Pull simple lowercase keywords from a question for page ranking."""
    cleaned = "".join(ch.lower() if ch.isalnum() else " " for ch in text)
    return {
        word for word in cleaned.split() if len(word) > 2 and word not in STOP_WORDS
    }


def select_pages_for_question(pages, question, history, max_chars=MAX_CHAT_CHARS):
    """
    Build the context string with [Page N] labels.
    - If the full PDF fits inside max_chars, include every page.
    - If the PDF is very long, select the most relevant pages (plus even coverage
      for broad overview questions) and report which pages were included.
    """
    formatted_all = [
        f"[Page {page['page_number']}]\n{page['text']}" for page in pages
    ]
    full_text = "\n\n".join(formatted_all)

    if len(full_text) <= max_chars:
        page_numbers = [page["page_number"] for page in pages]
        return full_text, page_numbers, False

    # Combine current question with the previous user message for follow-ups
    search_text = question
    for turn in reversed(history):
        if turn.get("role") == "user":
            search_text += " " + turn.get("text", "")
            break

    keywords = extract_keywords(search_text)

    # Score each page by keyword occurrences
    scored_pages = []
    for idx, page in enumerate(pages):
        lower_text = page["text"].lower()
        score = sum(lower_text.count(word) for word in keywords)
        scored_pages.append((score, idx, page))

    # If the question is broad (no strong keyword matches), spread picks evenly
    has_keyword_hits = any(score > 0 for score, _idx, _page in scored_pages)
    if has_keyword_hits:
        ranked = sorted(scored_pages, key=lambda item: (-item[0], item[1]))
    else:
        step = max(1, len(pages) // 10)
        even_first = [item for item in scored_pages if item[1] % step == 0]
        rest = [item for item in scored_pages if item[1] % step != 0]
        ranked = even_first + rest

    selected = []
    used_chars = 0
    for _score, _idx, page in ranked:
        page_block = f"[Page {page['page_number']}]\n{page['text']}"
        block_len = len(page_block) + 2

        if used_chars + block_len <= max_chars:
            selected.append(page)
            used_chars += block_len
        elif not selected:
            # Ensure even a single huge page provides a safe excerpt
            selected.append(
                {
                    "page_number": page["page_number"],
                    "text": page["text"][: max_chars - 50],
                }
            )
            break

    # Sort selected pages back into natural reading order
    selected.sort(key=lambda page: page["page_number"])
    page_numbers = [page["page_number"] for page in selected]
    context_text = "\n\n".join(
        f"[Page {page['page_number']}]\n{page['text']}" for page in selected
    )
    return context_text, page_numbers, True


def sanitize_chat_history(raw_history):
    """Keep only valid recent user/assistant turns from the frontend."""
    if not isinstance(raw_history, list):
        return []

    cleaned = []
    for item in raw_history[-MAX_CHAT_HISTORY:]:
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        text = str(item.get("text", "")).strip()
        if role in ("user", "assistant") and text:
            cleaned.append({"role": role, "text": text[:1500]})

    return cleaned


def generate_chat_answer(pages, total_pages, question, history):
    """
    Answer a student's question using ONLY the uploaded PDF's extracted pages.
    Returns (answer_text, pages_used, is_partial).
    Raises RuntimeError with a (message, http_status) tuple on known failures.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise RuntimeError(
            (
                "Gemini API key is not configured. Add GEMINI_API_KEY to your .env file.",
                500,
            )
        )

    context_text, pages_used, is_partial = select_pages_for_question(
        pages, question, history
    )

    history_lines = []
    for turn in history:
        label = "Student" if turn["role"] == "user" else "Tutor"
        history_lines.append(f"{label}: {turn['text']}")
    history_block = "\n".join(history_lines) if history_lines else "None yet."

    coverage_note = (
        f"COVERAGE NOTE: This PDF has {total_pages} pages total. "
        f"Only these pages are included below: {', '.join(str(p) for p in pages_used)}. "
        "If the requested information is not in these pages, say clearly that it was not "
        "found in the searched pages and may appear elsewhere in the PDF."
        if is_partial
        else f"COVERAGE NOTE: All {total_pages} pages containing readable text are included below."
    )

    prompt = (
        "You are StudyAI, a strictly grounded study tutor for students.\n"
        "Your ONLY source of truth is the STUDY NOTES section below.\n\n"
        "Strict grounding rules:\n"
        "- Answer using ONLY facts, definitions, formulas, and examples explicitly stated in the STUDY NOTES.\n"
        "- NEVER invent, assume, or add outside facts, statistics, numbers, dates, or examples.\n"
        "- NEVER invent or guess page references. Only write (Page N) when that exact fact appears directly under the [Page N] marker.\n"
        "- If the answer is completely missing from the notes, respond clearly with:\n"
        "  \"I could not find this information in your uploaded notes.\"\n"
        "- If only part of the answer is in the notes, share only what is supported and clearly state what is missing.\n"
        "- Use conversation history to understand follow-up references (such as \"that topic\"), "
        "but still verify every factual claim against the STUDY NOTES.\n\n"
        "Formatting rules:\n"
        "- Write clear, student-friendly Markdown using ### headings, **bold** key terms, "
        "bullet lists (-), numbered lists (1.), and horizontal dividers (---) between major sections when helpful.\n"
        "- Keep responses concise, structured, and easy to scan.\n\n"
        f"{coverage_note}\n\n"
        "STUDY NOTES:\n"
        f"{context_text}\n\n"
        "CONVERSATION HISTORY:\n"
        f"{history_block}\n\n"
        f"STUDENT QUESTION:\n{question}"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt,
            config={"temperature": 0.2},
        )
    except genai_errors.APIError as err:
        code = getattr(err, "code", None)
        error_text = str(err)

        if code == 429:
            if "PerDay" in error_text:
                message = (
                    "Your daily Gemini API quota has been reached. "
                    "Please try again tomorrow or check your API billing plan."
                )
            else:
                message = (
                    "Gemini API rate limit reached. Please wait a minute and try again."
                )
            raise RuntimeError((message, 429)) from err

        if code in (401, 403):
            raise RuntimeError(
                (
                    "Invalid or unauthorized Gemini API key. "
                    "Please check GEMINI_API_KEY in your .env file.",
                    401,
                )
            ) from err

        if code == 404:
            raise RuntimeError(
                (
                    f"The Gemini model '{GEMINI_MODEL}' was not found. "
                    "Check GEMINI_MODEL in your .env file.",
                    404,
                )
            ) from err

        if code in (500, 503, 504):
            raise RuntimeError(
                (
                    "The Gemini service is temporarily unavailable. "
                    "Please try again in a moment.",
                    503,
                )
            ) from err

        raise RuntimeError(
            ("A Gemini API error occurred while answering your question.", 502)
        ) from err
    except Exception as err:
        raise RuntimeError(
            ("Could not connect to the Gemini API. Please try again later.", 500)
        ) from err

    answer_text = (response.text or "").strip()
    if not answer_text:
        raise RuntimeError(
            ("Gemini returned an empty answer. Please try rephrasing your question.", 502)
        )

    return answer_text, pages_used, is_partial


# ==================== ERROR HANDLERS ====================
@app.errorhandler(413)
def file_too_large(_error):
    return (
        jsonify({"error": "File is too large. Maximum allowed size is 10 MB."}),
        413,
    )


# ==================== ROUTES ====================
@app.route("/")
def home():
    """Serve the StudyAI dashboard page."""
    return render_template("index.html")


@app.route("/upload", methods=["POST"])
def upload_pdf():
    """Validate an uploaded PDF, save it locally, and extract its text with pypdf."""
    if "file" not in request.files:
        return jsonify({"error": "No file was included in the upload request."}), 400

    uploaded_file = request.files["file"]

    if not uploaded_file or not uploaded_file.filename:
        return jsonify({"error": "Please select a PDF file to upload."}), 400

    original_filename = uploaded_file.filename

    # 1. Check file extension
    if not has_pdf_extension(original_filename):
        return (
            jsonify({"error": "Invalid file type. Only PDF (.pdf) files are allowed."}),
            400,
        )

    # 2. Check MIME type reported by the browser
    if uploaded_file.mimetype not in ALLOWED_MIME_TYPES:
        return (
            jsonify({"error": "Invalid file MIME type. Please upload a valid PDF."}),
            400,
        )

    # 3. Check actual PDF magic bytes (%PDF-)
    if not has_pdf_signature(uploaded_file.stream):
        return (
            jsonify({"error": "The selected file is not a valid PDF document."}),
            400,
        )

    # 4. Build a safe, unique filename before saving to uploads/
    safe_name = secure_filename(original_filename)
    if not safe_name or not has_pdf_extension(safe_name):
        safe_name = "document.pdf"

    stored_filename = f"{uuid.uuid4().hex}_{safe_name}"
    file_path = UPLOAD_FOLDER / stored_filename

    try:
        uploaded_file.save(str(file_path))
        page_count, extracted_text = extract_text_from_pdf(file_path)
    except ValueError as err:
        # Remove the invalid/empty file so uploads/ stays clean
        delete_uploaded_file(stored_filename)
        return jsonify({"error": str(err)}), 400
    except OSError:
        delete_uploaded_file(stored_filename)
        return (
            jsonify({"error": "Something went wrong while saving the file."}),
            500,
        )

    return (
        jsonify(
            {
                "message": "PDF uploaded and text extracted successfully.",
                "filename": original_filename,
                "stored_filename": stored_filename,
                "page_count": page_count,
                "character_count": len(extracted_text),
            }
        ),
        200,
    )


@app.route("/summarize", methods=["POST"])
def summarize_pdf():
    """Generate a structured AI summary for the currently uploaded PDF using Gemini."""
    data = request.get_json(silent=True) or {}
    stored_filename = data.get("stored_filename", "")

    file_path = resolve_uploaded_file(stored_filename)
    if not file_path:
        return jsonify({"error": "Please upload a PDF file first."}), 400

    try:
        page_count, extracted_text = extract_text_from_pdf(file_path)
    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    try:
        summary_data, was_truncated = generate_study_summary(extracted_text)
    except RuntimeError as err:
        message, status_code = err.args[0]
        return jsonify({"error": message}), status_code

    return (
        jsonify(
            {
                "summary": summary_data,
                "page_count": page_count,
                "truncated": was_truncated,
            }
        ),
        200,
    )


@app.route("/generate-mcqs", methods=["POST"])
def generate_mcq_quiz():
    """Generate 10 validated exam-oriented MCQs for the uploaded PDF using Gemini."""
    data = request.get_json(silent=True) or {}
    stored_filename = data.get("stored_filename", "")

    file_path = resolve_uploaded_file(stored_filename)
    if not file_path:
        return jsonify({"error": "Please upload a PDF file first."}), 400

    try:
        page_count, extracted_text = extract_text_from_pdf(file_path)
    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    try:
        questions, was_truncated = generate_mcqs(extracted_text)
    except RuntimeError as err:
        message, status_code = err.args[0]
        return jsonify({"error": message}), status_code

    return (
        jsonify(
            {
                "questions": questions,
                "total_questions": len(questions),
                "page_count": page_count,
                "truncated": was_truncated,
            }
        ),
        200,
    )


@app.route("/chat", methods=["POST"])
def chat_with_notes():
    """Answer a question strictly from the uploaded PDF using Gemini."""
    data = request.get_json(silent=True) or {}
    stored_filename = data.get("stored_filename", "")
    question = str(data.get("question", "")).strip()
    history = sanitize_chat_history(data.get("history"))

    file_path = resolve_uploaded_file(stored_filename)
    if not file_path:
        return jsonify({"error": "Please upload a PDF file first."}), 400

    if not question:
        return jsonify({"error": "Please type a question before sending."}), 400

    if len(question) > MAX_QUESTION_LENGTH:
        return (
            jsonify(
                {
                    "error": (
                        f"Question is too long. Please keep it under "
                        f"{MAX_QUESTION_LENGTH} characters."
                    )
                }
            ),
            400,
        )

    try:
        total_pages, pages = extract_pages_from_pdf(file_path)
    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    try:
        answer_text, pages_used, is_partial = generate_chat_answer(
            pages, total_pages, question, history
        )
    except RuntimeError as err:
        message, status_code = err.args[0]
        return jsonify({"error": message}), status_code

    return (
        jsonify(
            {
                "answer": answer_text,
                "pages_used": pages_used,
                "total_pages": total_pages,
                "partial_context": is_partial,
            }
        ),
        200,
    )


@app.route("/remove", methods=["POST"])
def remove_pdf():
    """Remove a previously uploaded PDF from the uploads/ folder."""
    data = request.get_json(silent=True) or {}
    stored_filename = data.get("stored_filename", "")

    delete_uploaded_file(stored_filename)
    return jsonify({"message": "PDF removed successfully."}), 200


if __name__ == "__main__":
    app.run(debug=False)
