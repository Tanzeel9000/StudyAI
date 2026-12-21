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


@app.route("/remove", methods=["POST"])
def remove_pdf():
    """Remove a previously uploaded PDF from the uploads/ folder."""
    data = request.get_json(silent=True) or {}
    stored_filename = data.get("stored_filename", "")

    delete_uploaded_file(stored_filename)
    return jsonify({"message": "PDF removed successfully."}), 200


if __name__ == "__main__":
    app.run(debug=True)
