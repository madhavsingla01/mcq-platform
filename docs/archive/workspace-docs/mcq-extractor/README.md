# Enterprise MCQ Scraper & Subject-wise Data Pipeline

An advanced, resilient, and extensible multi-platform MCQ extraction engine designed to crawl, parse, normalize, and store Multiple Choice Questions (MCQs) subject-wise with complete provenance and rich metadata.

---

## 🎯 Key Features

1. **Subject-Wise Storage**: Automatically organizes data into dedicated directories:
   - `data/<Subject>/mcqs_<Subject>.csv`
   - `data/<Subject>/mcqs_<Subject>.jsonl`
   - `data/master_mcqs.db` (SQLite master database with deduplication indexes)
2. **Complete Column Preservation**: Retains all 23 metadata and question columns for future refining:
   - `id`, `subject`, `topic`, `subtopic`, `difficulty_level`, `exam_tags`
   - `question_number`, `question_text`, `question_image_url`
   - `option_a`, `option_b`, `option_c`, `option_d`, `option_e`, `options_json`
   - `correct_option`, `correct_answer_text`, `explanation`, `explanation_image_url`
   - `source_platform`, `source_url`, `raw_html`, `extracted_at`
3. **Multi-Platform Extractors Built-in**:
   - **MCQsLearn**: Physics, Chemistry, Biology, Mathematics, Computer Science, Business & Management, Economics, Environmental Science.
   - **GKToday**: 67+ comprehensive categories across History, Geography, Polity, Science, Economy, Environment, Current Affairs, State PCS.
   - **ToppersPortal**: Science, CBSE, NCERT, History, and Competitive Exam quizzes with detailed explanations.
   - **PYQArena**: Previous Year Exam Papers for Mathematics, Quantitative Aptitude, Reasoning, and General Studies.
   - **Universal Extractor**: Intelligent heuristic parser that extracts MCQs from arbitrary quiz blogs, test pages, or custom URLs.
4. **Resilient Architecture**:
   - Automatic rate limiting & jitter to avoid bans.
   - Exponential retry backoff on 429 / 503 errors.
   - Custom SSL context handling (accommodating system clock differences).
   - Rotating desktop and mobile browser User-Agents.
   - Checkpointing & deduplication using SHA-256 fingerprinting on question text and options.
5. **Continuous Mode ("Do until all data is scraped")**:
   - Automatically loops through all categories and platforms with configurable cooldown periods, checkpointing progress, and resuming without duplicating.

---

## 🚀 Quick Start

### 1. Run All Extractors in Standard Mode
```bash
python extract_all.py
```

### 2. Run in Continuous Mode ("Do until all data is scraped")
```bash
python extract_all.py --continuous --interval 300
```
Runs indefinitely in a background loop, repeatedly discovering new quizzes, updating data, and writing subject files.

### 3. Run a Specific Platform (e.g. GKToday or MCQsLearn)
```bash
python extract_all.py --platform gktoday
python extract_all.py --platform mcqslearn
python extract_all.py --platform toppersportal
python extract_all.py --platform pyqarena
```

### 4. Run with Question Limits (for fast testing)
```bash
python extract_all.py --limit 25
```

### 5. Check Live Database Statistics & Inspect Data
```bash
python extract_all.py --stats
python scripts/inspect_data.py
```

### 6. Re-export All Subject Files
```bash
python scripts/export_data.py
```

---

## 📂 Output Folder Structure

```
data/
├── master_mcqs.db                         # Unified SQLite database with full index
├── extractor.log                          # Execution and audit logs
├── Physics/
│   ├── mcqs_Physics.csv
│   └── mcqs_Physics.jsonl
├── Chemistry/
│   ├── mcqs_Chemistry.csv
│   └── mcqs_Chemistry.jsonl
├── Biology/
│   ├── mcqs_Biology.csv
│   └── mcqs_Biology.jsonl
├── Mathematics/
│   ├── mcqs_Mathematics.csv
│   └── mcqs_Mathematics.jsonl
├── History/
│   ├── mcqs_History.csv
│   └── mcqs_History.jsonl
├── Geography/
│   ├── mcqs_Geography.csv
│   └── mcqs_Geography.jsonl
├── Polity_and_Constitution/
│   ├── mcqs_Polity_and_Constitution.csv
│   └── mcqs_Polity_and_Constitution.jsonl
├── Economics/
│   ├── mcqs_Economics.csv
│   └── mcqs_Economics.jsonl
├── Computer_Science/
│   ├── mcqs_Computer_Science.csv
│   └── mcqs_Computer_Science.jsonl
├── Business_and_Management/
│   ├── mcqs_Business_and_Management.csv
│   └── mcqs_Business_and_Management.jsonl
├── Reasoning_and_Aptitude/
│   ├── mcqs_Reasoning_and_Aptitude.csv
│   └── mcqs_Reasoning_and_Aptitude.jsonl
└── General_Knowledge/
    ├── mcqs_General_Knowledge.csv
    └── mcqs_General_Knowledge.jsonl
```
