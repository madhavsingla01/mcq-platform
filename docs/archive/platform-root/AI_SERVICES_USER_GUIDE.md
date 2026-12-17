# QuizFocus AI Services — User & Developer Guide

Welcome to **QuizFocus AI Services**. This guide explains how creators, developers, and AI agents can create, validate, and manage quizzes and challenges using our AI Integration microservice, Model Context Protocol (MCP) server, TypeScript SDK, and REST API.

---

## Table of Contents

1. [Overview & Core Principles](#1-overview--core-principles)
2. [Authentication & Environment](#2-authentication--environment)
3. [Connecting AI Clients via MCP](#3-connecting-ai-clients-via-mcp)
   - [Cursor](#cursor-setup)
   - [Claude Desktop](#claude-desktop-setup)
   - [ChatGPT & Remote OAuth](#chatgpt--remote-oauth)
4. [Using the TypeScript SDK (`@quizfocus/sdk`)](#4-using-the-typescript-sdk-quizfocussdk)
5. [Using the REST Integration API](#5-using-the-rest-integration-api)
6. [AI Question Generation & Document Imports](#6-ai-question-generation--document-imports)
7. [Setting Up Webhooks](#7-setting-up-webhooks)
8. [Available MCP Tools Reference](#8-available-mcp-tools-reference)
9. [Error Handling & Best Practices](#9-error-handling--best-practices)

---

## 1. Overview & Core Principles

QuizFocus provides an enterprise-grade AI Integration Service built on Clean Architecture. It connects AI models to QuizFocus core authoring engines while maintaining strict safety boundaries:

- **Private Drafts by Default**: All content created by AI or API integrations is stored as a **private, unpublished draft**. Nothing is ever published to the public catalog without explicit creator review.
- **Human-in-the-Loop Review**: Creators can inspect, edit, and fine-tune questions in the QuizFocus Studio or Manual Builder before publishing.
- **Idempotency & Replay Safety**: Write requests require an `Idempotency-Key` header (retained for 24 hours in MongoDB) to protect against duplicate question generation during network drops or retries.
- **Rate-Limiting & Quotas**: Accounts have isolated budgets for reads and writes, plus daily AI generation quotas, ensuring equitable resource allocation.

---

## 2. Authentication & Environment

All AI services route through the **QuizFocus API Gateway**.

- **Local Gateway URL**: `http://127.0.0.1:5000`
- **Production Gateway URL**: `https://your-domain.com` (HTTPS required for external AI connectors)

### Obtaining an Access Token

To authenticate requests, obtain a QuizFocus JWT access token:

1. Sign in to your account via the QuizFocus web application or API:
   ```bash
   curl -X POST http://127.0.0.1:5000/api/v1/auth/login \
     -H "Content-Type: application/json" \
     -d '{"email": "creator@example.com", "password": "your-password"}'
   ```
2. Extract the `accessToken` from the JSON response.
3. Pass it in your requests as a Bearer token:
   ```http
   Authorization: Bearer <YOUR_ACCESS_TOKEN>
   ```

---

## 3. Connecting AI Clients via MCP

The QuizFocus MCP server exposes high-level authoring tools over **Streamable HTTP** at `/api/v1/ai/mcp`.

### Cursor Setup

Add QuizFocus to your Cursor configuration (`~/.cursor/mcp.json` or project `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "quizfocus": {
      "url": "http://127.0.0.1:5000/api/v1/ai/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_QUIZFOCUS_ACCESS_TOKEN"
      }
    }
  }
}
```

### Claude Desktop Setup

Edit your Claude Desktop configuration file (`claude_desktop_config.json`):

- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "quizfocus": {
      "url": "http://127.0.0.1:5000/api/v1/ai/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_QUIZFOCUS_ACCESS_TOKEN"
      }
    }
  }
}
```

### ChatGPT & Remote OAuth

For ChatGPT or hosted cloud environments requiring OAuth 2.0:
1. Ensure the Gateway is exposed over HTTPS (e.g., `https://api.quizfocus.example.com`).
2. Point your MCP client to: `https://api.quizfocus.example.com/api/v1/ai/mcp`.
3. The server automatically advertises RFC 9728 protected resource discovery at:
   `https://api.quizfocus.example.com/.well-known/oauth-protected-resource/api/v1/ai/mcp`
4. Supports PKCE S256 with granular scopes:
   - `quizfocus:read`: Allows reading drafts, quizzes, and running validation checks.
   - `quizfocus:write`: Allows creating drafts and appending questions.

---

## 4. Using the TypeScript SDK (`@quizfocus/sdk`)

The `@quizfocus/sdk` is a lightweight, typed ESM package for Node.js (20+) and modern browser environments.

### Installation

```bash
npm install @quizfocus/sdk
```

### Quickstart

```typescript
import { randomUUID } from 'node:crypto';
import { QuizFocusClient } from '@quizfocus/sdk';

const client = new QuizFocusClient({
  baseUrl: 'http://127.0.0.1:5000',
  accessToken: () => process.env.QUIZFOCUS_ACCESS_TOKEN!,
  timeoutMs: 15000,
});

async function main() {
  // 1. Create a private quiz draft
  const idempotencyKey = randomUUID();
  const draft = await client.quizzes.createDraft(
    {
      title: 'Operating Systems & Concurrency',
      description: 'Practice questions on race conditions, locks, and deadlocks.',
      category: 'Computer Science',
      difficulty: 'intermediate',
    },
    { idempotencyKey }
  );

  console.log(`Created private draft with ID: ${draft.id}`);

  // 2. Fetch the draft details
  const details = await client.drafts.get(draft.id);
  console.log(`Draft title: ${details.title}, Questions count: ${details.questions.length}`);

  // 3. Paginate through all owned quiz drafts
  for await (const page of client.drafts.pages({ kind: 'quiz', limit: 10 })) {
    for (const item of page.drafts) {
      console.log(`- [${item.id}] ${item.title} (${item.visibility})`);
    }
  }
}

main().catch(console.error);
```

---

## 5. Using the REST Integration API

You can call the versioned REST API directly with any HTTP client.

### Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/ai/drafts` | List owned drafts with optional pagination and filters (`kind`, `search`, `page`, `limit`). |
| `GET` | `/api/v1/ai/drafts/:id` | Fetch full draft details including authored questions and answer keys. |
| `POST` | `/api/v1/ai/drafts` | Create a new private quiz or challenge draft. Requires `Idempotency-Key`. |
| `PATCH` | `/api/v1/ai/drafts/:id` | Update draft metadata or replace question set. Requires `Idempotency-Key`. |
| `POST` | `/api/v1/ai/generation` | Request AI question generation for a topic. Requires `Idempotency-Key`. |
| `POST` | `/api/v1/ai/imports` | Import canonical JSON, CSV/Excel, or PDF extracted content. Requires `Idempotency-Key`. |
| `GET` | `/api/v1/ai/status` | Check AI integration capabilities and system readiness. |

### Creating a Draft with cURL

```bash
curl -X POST http://127.0.0.1:5000/api/v1/ai/drafts \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: a1b2c3d4-e5f6-7890-abcd-1234567890ab" \
  -d '{
    "kind": "quiz",
    "title": "Data Structures Quick Quiz",
    "description": "5 questions on Arrays and Binary Trees",
    "category": "Computer Science",
    "difficulty": "beginner",
    "questions": [
      {
        "questionText": "What is the average time complexity of searching a Hash Map?",
        "questionType": "multiple_choice",
        "options": [
          { "text": "O(1)" },
          { "text": "O(n)" },
          { "text": "O(log n)" },
          { "text": "O(n^2)" }
        ],
        "correctAnswer": "A",
        "explanation": "Hash tables provide average constant time complexity O(1) for search lookups."
      }
    ]
  }'
```

---

## 6. AI Question Generation & Document Imports

### 1. Generating Questions by Topic

Send a prompt to the generation endpoint. The service calls the underlying provider, validates output against schema `quizfocus.mcq-generation.v1`, detects duplicate questions, and saves the output directly as a private draft:

```bash
curl -X POST http://127.0.0.1:5000/api/v1/ai/generation \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{
    "title": "Quantum Physics Basics",
    "topic": "Superposition and Entanglement",
    "count": 5
  }'
```

### 2. Importing from Documents (CSV, Excel, PDF)

- **Canonical JSON (`quizfocus.quiz.v1`)**:
  ```json
  {
    "format": "quizfocus.quiz.v1",
    "draft": {
      "kind": "quiz",
      "title": "Imported Quiz",
      "questions": [...]
    }
  }
  ```
- **CSV & Excel**: Upload your spreadsheet via the upload endpoint, map columns in the UI, and submit the `uploadId`:
  ```json
  {
    "format": "mapped-upload",
    "uploadId": "upload_uuid_here",
    "title": "Exam Questions Batch"
  }
  ```
- **PDF Extraction**: Open the desktop app's PDF import screen, review extracted questions, click **Copy import JSON**, and post the payload to `/api/v1/ai/imports`.

---

## 7. Setting Up Webhooks

Subscribe to real-time events triggered by AI authoring and integration updates.

### Creating a Webhook Subscription

```bash
curl -X POST http://127.0.0.1:5000/api/v1/ai/webhooks \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://your-webhook-receiver.com/quizfocus",
    "events": [
      "draft.created",
      "draft.updated",
      "import.completed",
      "import.failed"
    ]
  }'
```

### Verifying Webhook Signatures

Every webhook delivery includes signature headers to guarantee authenticity:
- `Webhook-Id`: Unique event delivery identifier.
- `Webhook-Timestamp`: Unix timestamp in seconds.
- `Webhook-Signature`: `v1=<hex_hmac>`

**Verification Algorithm (Node.js example):**

```typescript
import { createHmac, timingSafeEqual } from 'node:crypto';

function verifyWebhook(rawBody: string, headers: Record<string, string>, secret: string): boolean {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signature = headers['webhook-signature'];

  if (!id || !timestamp || !signature) return false;

  // 1. Reject deliveries older than 5 minutes
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestamp, 10)) > 300) return false;

  // 2. Compute HMAC-SHA256 over: id.timestamp.rawBody
  const signedPayload = `${id}.${timestamp}.${rawBody}`;
  const expectedSig = 'v1=' + createHmac('sha256', secret).update(signedPayload).digest('hex');

  // 3. Constant-time comparison
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig));
}
```

---

## 8. Available MCP Tools Reference

When interacting with an AI assistant in Cursor or Claude, the assistant can execute these tools on your behalf:

| Tool Name | Parameters | Purpose |
|---|---|---|
| `create_quiz_draft` | `title`, `description`, `category`, `difficulty`, `tags`, `questions`, `idempotencyKey` | Creates a private quiz draft. |
| `create_challenge_draft` | `title`, `description`, `category`, `startTime`, `endTime`, `durationMinutes`, `idempotencyKey` | Creates a private competition/challenge draft. |
| `list_drafts` | `kind`, `page`, `limit`, `search` | Lists your own private drafts with pagination. |
| `get_draft` | `id` | Retrieves complete draft details including questions and answer keys. |
| `add_questions` | `draftId`, `questions`, `idempotencyKey` | Appends 1–10 questions to an owned draft without overwriting existing questions. |
| `validate_draft` | `id` | Runs Quiz/Challenge Core publication rules and reports readiness or missing requirements without publishing. |
| `list_quizzes` | `page`, `limit`, `search` | Lists metadata for published standard quizzes owned by the caller. (Excludes questions/answers). |
| `get_quiz` | `id` | Retrieves public metadata for an owned quiz. |

### Example Prompts for Claude or Cursor:

> *"QuizFocus: Create a private 5-question intermediate quiz draft titled 'Docker & Containers' with multiple-choice questions explaining Dockerfile instructions, volumes, and networking."*

> *"QuizFocus: List my current quiz drafts and validate draft ID '...' to tell me if it meets all publication requirements."*

---

## 9. Error Handling & Best Practices

1. **Always Supply an Idempotency Key**: For every write (`POST` or `PATCH`), provide a unique key (`UUIDv4`). If network interruption occurs, replaying the same request with the same key returns the previously created resource safely.
2. **Handling `409 IDEMPOTENCY_PENDING`**: If an upstream write is currently being processed or was interrupted before completion, wait 2–3 seconds and query `GET /api/v1/ai/drafts/:id` or retry with the original key.
3. **Respect Rate Limits**:
   - Write operations: 30 requests / minute per account.
   - Read operations: 120 requests / minute per account.
   - Headers return `Retry-After` if the quota is reached.
4. **Draft Validation**: Always run `validate_draft` or check validation status before directing users to the QuizFocus Studio to publish.

For additional architectural details, see [services/ai-integration-service/README.md](file:///c:/Users/asus/Desktop/mcq/mcq-platform/services/ai-integration-service/README.md) and [remote-integrations.md](file:///c:/Users/asus/Desktop/mcq/mcq-platform/services/ai-integration-service/remote-integrations.md).
