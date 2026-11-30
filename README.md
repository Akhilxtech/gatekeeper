
# Gatekeeper
 
**An AI code reviewer that lives in your GitHub pull requests.**
 
Install the GitHub App, open a PR, and get a structured review posted as a comment, grounded in the diff *and* the rest of your codebase.
 
[Live Demo](https://gatekeeper-icdr.vercel.app) ·
---
 
## What is Gatekeeper?
 
Gatekeeper is a CodeRabbit-style PR review tool built as a full-stack SaaS. A developer signs in with GitHub, installs the Gatekeeper GitHub App on their repositories, and from then on every new or updated pull request is reviewed automatically by an LLM. The review is posted back on the PR as a comment and also saved to a dashboard.
 
What makes the reviews more than a raw "diff → LLM" call is retrieval: PR diffs are chunked and embedded into Pinecone, and repositories can optionally be indexed in full, so the model sees related code, not just the changed lines.
 
## Features
 
- **Automatic PR reviews** on `opened`, `synchronize` and `reopened` events.
- **Structured review output**: one-line summary, what looks good, suggestions, and issues, covering correctness, security, performance, reliability, readability and maintainability.
- **Context-aware reviews** using Pinecone vector search over the PR's own chunks and an optional full-codebase index.
- **On-demand repo sync**: index a repository's codebase from the dashboard to give reviews architecture-level context.
- **Durable background jobs** with Inngest: every step (fetch, chunk, embed, review, post) is retried and observable independently.
- **GitHub sign-in** with `better-auth`, plus GitHub App installation flow.
- **Dashboard** with overview, repositories, pull requests (with the saved AI review), GitHub App status and settings.
- **Billing**: Free and Pro plans with Razorpay subscriptions and verified webhooks.
- **Signed webhooks**: GitHub (HMAC via Octokit) and Razorpay (HMAC-SHA256 with timing-safe compare) payloads are verified before anything runs.
## Plans
 
| Plan | Price | Reviews |
| ---- | ----- | ------- |
| Free | ₹0 / month | Up to 5 AI reviews per month |
| Pro  | ₹500 / month | Unlimited AI reviews |
 
When a free user crosses the monthly limit, the PR is saved with status `rate_limited` and no review job is queued.
 
## How it works
 
```mermaid
flowchart TD
    A[Pull request opened / updated] --> B[GitHub webhook<br/>POST /api/github/webhook]
    B --> C{Signature valid?}
    C -- No --> X[401 Rejected]
    C -- Yes --> D[Save PullRequest in Postgres]
    D --> E{Within plan limit?}
    E -- No --> R[Mark rate_limited]
    E -- Yes --> F[Send Inngest event<br/>github/pr.received]
    F --> G[Mark processing]
    G --> H[Fetch PR files via Octokit<br/>and chunk diffs, 80 lines each]
    H --> I[Upsert chunks to Pinecone<br/>PR namespace]
    I --> J[Wait 10s for indexing]
    J --> K[Search PR namespace and,<br/>if synced, repo namespace]
    K --> L[Generate review<br/>OpenRouter via Vercel AI SDK]
    L --> M[Post comment on the PR]
    M --> N[Save review, mark reviewed]
```
 
### Pipeline details
 
1. **Webhook**: GitHub sends a `pull_request` event. The signature is verified; only `opened`, `synchronize` and `reopened` actions continue.
2. **Persist + gate**: the PR is upserted (unique on `repoFullName + prNumber`), the owning user is resolved from the installation id, and the plan limit is checked.
3. **Inngest function `review-pull-request`** runs these steps:
   - `mark-processing`
   - `breakdown-code`: fetches changed files and splits each patch into 80-line chunks
   - `save-vectors-to-pinecone`: stores chunks in a per-PR namespace
   - `wait-for-vectors-to-index`: short sleep so vectors become searchable
   - `search-repo-context`: if the repo has been synced, retrieves related code from the codebase namespace
   - `generate-ai-review`: builds the prompt from the diff, PR-level context and repo-level context
   - `post-pr-comment`: posts the review through the GitHub App installation
   - `mark-reviewed`: stores the markdown review and timestamp
4. **Repo sync** (`repo/sync.requested`): reads the repo tree through the GitHub API, keeps code and docs files (skipping `node_modules`, `dist`, `build`, `.next`, `generated`, `vendor`), applies size and file-count caps, chunks them and upserts to a `<owner>--<repo>--codebase` namespace. Status moves through `pending → syncing → synced / failed`.
## Tech stack
 
| Area | Tools |
| ---- | ----- |
| Framework | Next.js 16 (App Router, Server Actions), React 19, TypeScript |
| UI | Tailwind CSS 4, shadcn/ui, Base UI, Recharts, Sonner |
| Data fetching | TanStack Query |
| Auth | better-auth (GitHub OAuth) with Prisma adapter |
| Database | PostgreSQL 17 via Prisma 7 (`@prisma/adapter-pg`) |
| Background jobs | Inngest |
| Vector search | Pinecone (records with integrated embeddings) |
| LLM | OpenRouter through the Vercel AI SDK (`ai`) |
| GitHub | GitHub App + Octokit |
| Payments | Razorpay Subscriptions |
| Hosting | Vercel (app), Docker Compose for local Postgres |
 
## Project structure
 
```
.
├── app/
│   ├── (auth)/sign-in/              # GitHub sign-in page
│   ├── (protected)/dashboard/       # overview, repos, pull-request, github, settings
│   └── api/
│       ├── auth/[...all]/           # better-auth handler
│       ├── github/{webhook,callback,repo}/
│       ├── inngest/                 # Inngest serve endpoint
│       ├── razorpay/webhook/
│       └── billing/subscription-status/
├── features/                        # feature-based modules (server, actions, components)
│   ├── auth/  github/  reviews/  repo-sync/  pull-requests/
│   ├── billing/  settings/  dashboard/  pinecone/  inngest/  ai/
├── components/ui/                   # shadcn/ui components
├── lib/                             # auth, db, billing actions, utils
├── prisma/                          # schema.prisma + migrations
├── proxy.ts                         # route protection for /sign-in and /dashboard
└── docker-compose.yml               # local PostgreSQL 17
```
 
## Data model
 
Core Prisma models: `User`, `Session`, `Account`, `Verification` (auth), `GithubInstallation` (one per user), `PullRequest` (status: `pending | processing | reviewed | rate_limited`, stores the AI review markdown) and `RepoSync` (status: `pending | syncing | synced | failed`, stores chunk count).
 
## Getting started
 
### Prerequisites
 
- Node.js 20+ (or Bun)
- Docker (for local PostgreSQL)
- Accounts and keys for: GitHub (OAuth App + GitHub App), Pinecone, OpenRouter, Inngest (local dev server is enough), Razorpay (test mode)
- [ngrok](https://ngrok.com) or similar, so GitHub can reach your local webhook
### 1. Clone and install
 
```bash
git clone https://github.com/Akhilxtech/gatekeeper.git
cd gatekeeper
npm install        # also runs `prisma generate`
```
 
### 2. Start PostgreSQL
 
```bash
docker compose up -d
```
 
This starts Postgres 17 on port `5432` with user `postgres`, password `postgres` and database `myApp`.
 
### 3. Configure environment
 
Create a `.env` file in the project root:
 
```env
# Database
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/myApp"
 
# GitHub OAuth App (sign-in)
GITHUB_CLIENT_ID=""
GITHUB_CLIENT_SECRET=""
 
# GitHub App (PR access + webhooks)
GITHUB_APP_ID=""
GITHUB_APP_PRIVATE_KEY=""        # paste the PEM with \n for newlines
GITHUB_WEBHOOK_SECRET=""
 
# AI + vector search
OPENROUTER_API_KEY=""
PINECONE_API_KEY=""
PINECONE_INDEX=""
 
# Razorpay
RAZORPAY_KEY_ID=""
RAZORPAY_KEY_SECRET=""
RAZORPAY_PLAN_ID=""
RAZORPAY_WEBHOOK_SECRET=""
```
 
> **Pinecone:** create the index with an integrated embedding model so records can be upserted and searched by text (the code uses `upsertRecords` and `searchRecords`).
 
### 4. Run migrations
 
```bash
npx prisma migrate dev
```
 
### 5. Run the app and Inngest
 
```bash
npm run dev                          # http://localhost:3000
npx inngest-cli@latest dev           # Inngest dev server (new terminal)
ngrok http 3000                      # public URL for webhooks (new terminal)
```
 
### 6. Configure the GitHub App
 
In your GitHub App settings, point these to your public URL:
 
| Setting | Value |
| ------- | ----- |
| Webhook URL | `https://<your-url>/api/github/webhook` |
| Webhook secret | same as `GITHUB_WEBHOOK_SECRET` |
| Setup / callback URL | `https://<your-url>/api/github/callback` |
| Subscribe to events | Pull request |
| Permissions | Pull requests: read & write, Contents: read, Issues: write (for PR comments) |
 
For Razorpay, add a webhook to `https://<your-url>/api/razorpay/webhook` with the `subscription.*` events (authenticated, activated, charged, cancelled, halted, completed).
 
### 7. Try it
 
Sign in, connect the GitHub App from **Dashboard → GitHub App**, optionally sync a repo from **Dashboard → Repositories**, then open a pull request on a connected repo. The review shows up as a PR comment and under **Dashboard → Pull Requests**.
 
## Scripts
 
| Command | What it does |
| ------- | ------------ |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | `prisma generate` + production build |
| `npm run start` | Start the production server |
| `npm run lint` | Run ESLint |
 
## Current limitations
 
- The review is posted as a single PR comment rather than inline line-by-line comments.
- Repo sync indexes up to 200 files (each under 100 KB) per repository.
- Context retrieval currently queries Pinecone using the PR title and returns the top 10 matches.
- Reviews use an OpenRouter free-tier model, so quality and rate limits depend on that model.
## Roadmap
 
- [ ] Inline review comments on specific lines
- [ ] Incremental repo sync instead of full re-index
- [ ] Per-repo review rules and configuration
- [ ] Better retrieval queries (per-file, not just PR title)
## Author
 
**Akhil**: [@Akhilxtech](https://github.com/Akhilxtech)
 
Built as a full-stack, backend-heavy project to explore GitHub Apps, webhook-driven architectures, background job orchestration, RAG pipelines and subscription billing.
