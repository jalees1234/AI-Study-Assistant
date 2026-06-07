import os
import sqlite3
import datetime
import re
import time
from functools import wraps

# FORCE PROTOBUF TO COMPLY WITH PYTHON 3.14 (MUST BE FIRST)
os.environ["PROTOCOL_BUFFERS_PYTHON_IMPLEMENTATION"] = "python"

from flask import Flask, request, jsonify
from flask_cors import CORS
from PyPDF2 import PdfReader
from dotenv import load_dotenv
from werkzeug.security import generate_password_hash, check_password_hash
import jwt

from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_core.prompts import PromptTemplate

from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

load_dotenv()

app = Flask(__name__)
CORS(app)

SECRET_KEY = os.getenv("JWT_SECRET_KEY", "super-secret-learning-key-12345")
DB_FILE = "study_assistant.db"

# Initialize Google Gemini Model
llm = ChatGoogleGenerativeAI(model="gemini-2.5-flash", temperature=0.3)

# -------------------------------------------------------------------------
# DATABASE INITIALIZATION
# -------------------------------------------------------------------------
def init_db():
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    # Users Table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL
        )
    ''')
    # History Table (Saves generated output linked to user)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            file_name TEXT NOT NULL,
            notes TEXT NOT NULL,
            quiz TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )
    ''')
    conn.commit()
    conn.close()

init_db()

# -------------------------------------------------------------------------
# AUTHENTICATION DECORATOR (JWT Validator)
# -------------------------------------------------------------------------
def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if 'Authorization' in request.headers:
            auth_header = request.headers['Authorization']
            if auth_header.startswith("Bearer "):
                token = auth_header.split(" ")[1]
        
        if not token:
            return jsonify({"error": "Access token is missing!"}), 401
        
        try:
            data = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
            current_user_id = data["user_id"]
        except Exception:
            return jsonify({"error": "Token is invalid or expired!"}), 401
        
        return f(current_user_id, *args, **kwargs)
    return decorated

# -------------------------------------------------------------------------
# PDF HELPER
# -------------------------------------------------------------------------
def extract_text_from_pdf(pdf_file):
    reader = PdfReader(pdf_file)
    text = ""
    for page in reader.pages:
        extracted = page.extract_text()
        if extracted:
            text += extracted
    return text

# -------------------------------------------------------------------------
# ROUTES
# -------------------------------------------------------------------------

@app.route('/api/signup', methods=['POST'])
def signup():
    data = request.get_json()
    email = data.get('email')
    password = data.get('password')
    
    if not email or not password:
        return jsonify({"error": "Email and password are required"}), 400
        
    hashed_password = generate_password_hash(password, method='pbkdf2:sha256')
    
    try:
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        cursor.execute("INSERT INTO users (email, password) VALUES (?, ?)", (email, hashed_password))
        conn.commit()
        conn.close()
        return jsonify({"message": "User registered successfully!"}), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "Email already exists!"}), 400

@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json()
    email = data.get('email')
    password = data.get('password')
    
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute("SELECT id, password FROM users WHERE email = ?", (email,))
    user = cursor.fetchone()
    conn.close()
    
    if user and check_password_hash(user[1], password):
        # Generate token valid for 24 hours
        token = jwt.encode({
            'user_id': user[0],
            'exp': datetime.datetime.utcnow() + datetime.timedelta(hours=24)
        }, SECRET_KEY, algorithm="HS256")
        
        return jsonify({"token": token, "email": email}), 200
    
    return jsonify({"error": "Invalid email or password!"}), 401

@app.route('/api/google-login', methods=['POST'])
def google_login():
    data = request.get_json()
    token = data.get('token')
    
    try:
        # 1. Verify the token with Google
        client_id = os.getenv("GOOGLE_CLIENT_ID", "29381793604-r7vvhhpdd2i8pr3bkkoo05ff3lclg180.apps.googleusercontent.com")
        idinfo = id_token.verify_oauth2_token(token, google_requests.Request(), client_id)
        email = idinfo['email']
        
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        
        # 2. Check if this Google user is already in our SQLite Database
        cursor.execute("SELECT id FROM users WHERE email = ?", (email,))
        user = cursor.fetchone()
        
        if not user:
            # 3. If they are new, create an account for them automatically!
            dummy_password = generate_password_hash(os.urandom(24).hex(), method='pbkdf2:sha256')
            cursor.execute("INSERT INTO users (email, password) VALUES (?, ?)", (email, dummy_password))
            conn.commit()
            user_id = cursor.lastrowid
        else:
            user_id = user[0]
            
        conn.close()
        
        # 4. Generate our standard JWT token
        app_token = jwt.encode({
            'user_id': user_id,
            'exp': datetime.datetime.utcnow() + datetime.timedelta(hours=24)
        }, SECRET_KEY, algorithm="HS256")
        
        return jsonify({"token": app_token, "email": email}), 200
        
    except ValueError as e:
        print(f"GOOGLE AUTH ERROR: {e}")
        return jsonify({"error": "Invalid Google token authentication."}), 401

@app.route('/api/history', methods=['GET'])
@token_required
def get_history(current_user_id):
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute(
        "SELECT id, file_name, notes, quiz, timestamp FROM history WHERE user_id = ? ORDER BY timestamp DESC", 
        (current_user_id,)
    )
    rows = cursor.fetchall()
    conn.close()
    
    history_list = []
    for row in rows:
        history_list.append({
            "id": row[0],
            "file_name": row[1],
            "notes": row[2],
            "quiz": row[3],
            "timestamp": row[4]
        })
    return jsonify(history_list), 200

@app.route('/api/process-pdf', methods=['POST'])
@token_required
def process_pdf(current_user_id):
    if 'file' not in request.files:
        return jsonify({"error": "No file uploaded"}), 400
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({"error": "No selected file"}), 400

    num_questions = request.form.get('num_questions', default=5)

    try:
        raw_text = extract_text_from_pdf(file)
        text_to_process = raw_text[:15000] 

        # AI Summarization (Notes)
        summary_prompt = PromptTemplate.from_template(
            "You are an expert AI study assistant. Summarize the following text into clear, structured study notes with bullet points:\n\n{text}"
        )
        summary_chain = summary_prompt | llm
        notes = summary_chain.invoke({"text": text_to_process}).content

        print("Notes generated. Pausing for 10 seconds to bypass Google's API burst limits...")
        time.sleep(10)

        # AI Quiz Generation (UPDATED STRICT TEMPLATE)
        quiz_prompt = PromptTemplate.from_template(
            "Based on the following text, generate a multiple-choice quiz with exactly {num_questions} questions.\n\n"
            "CRITICAL FORMATTING TEMPLATE - YOU MUST FOLLOW THIS EXACT STRUCTURE:\n"
            "**1. What is the question text here?**\n\n"
            "A) First option\n\n"
            "B) Second option\n\n"
            "C) Third option\n\n"
            "D) Fourth option\n\n"
            "---\n"
            "RULES:\n"
            "1. The question number and text MUST be on the exact same line, wrapped in **bold**.\n"
            "2. Option A MUST be on a brand new line below the question. Never put it on the same line.\n"
            "3. Put a blank line between EVERY option.\n\n"
            "Provide the questions, then list the answers clearly at the very end.\n\n"
            "Text to analyze:\n{text}"
        )
        quiz_chain = quiz_prompt | llm
        quiz = quiz_chain.invoke({"text": text_to_process, "num_questions": num_questions}).content

        # BULLETPROOF FORMATTING: Use Regex to forcefully snap options to new lines 
        # This finds any A), B), C), D) or A., B., C., D. and forces two line breaks before them.
        formatted_quiz = re.sub(r'(?<!\n)\s*([A-D][\.\)])', r'\n\n\1', quiz)
        
        # Clean up any excessive blank lines created by the regex
        formatted_quiz = re.sub(r'\n{3,}', '\n\n', formatted_quiz)

        # --- SMART OVERWRITE DATABASE LOGIC ---
        conn = sqlite3.connect(DB_FILE)
        cursor = conn.cursor()
        
        cursor.execute("SELECT id FROM history WHERE user_id = ? AND file_name = ?", (current_user_id, file.filename))
        existing_record = cursor.fetchone()

        if existing_record:
            cursor.execute(
                "UPDATE history SET notes = ?, quiz = ?, timestamp = CURRENT_TIMESTAMP WHERE id = ?",
                (notes, formatted_quiz, existing_record[0])
            )
        else:
            cursor.execute(
                "INSERT INTO history (user_id, file_name, notes, quiz) VALUES (?, ?, ?, ?)",
                (current_user_id, file.filename, notes, formatted_quiz)
            )
            
        conn.commit()
        conn.close()

        return jsonify({
            "notes": notes,
            "quiz": formatted_quiz,
            "file_name": file.filename
        })

    except Exception as e:
        print(f"CRITICAL ERROR: {e}") 
        return jsonify({"error": str(e)}), 500
    
@app.route('/api/history/<int:item_id>', methods=['DELETE'])
def delete_history_item(item_id):
    # Verify the user token
    auth_header = request.headers.get('Authorization')
    if not auth_header or not auth_header.startswith("Bearer "):
        return jsonify({"error": "Missing valid Authorization header"}), 401
    
    token = auth_header.split(" ")[1]
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
        user_id = payload['user_id']
    except jwt.ExpiredSignatureError:
        return jsonify({"error": "Token expired"}), 401
    except jwt.InvalidTokenError:
        return jsonify({"error": "Invalid token"}), 401

    # Delete only if it belongs to the logged-in user
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM history WHERE id = ? AND user_id = ?", (item_id, user_id))
    conn.commit()
    conn.close()

    return jsonify({"message": "Log cleared successfully"}), 200

if __name__ == '__main__':
    app.run(port=5000, debug=True)