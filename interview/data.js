/**
 * Curated GenAI / RAG technical interview bank (28 questions across 7 topics)
 * and pre-seeded STAR story templates grounded in Dong's real background.
 */
(function (root) {
  "use strict";

  var TOPICS = [
    "Retrieval",
    "Chunking",
    "Reranking",
    "Evals",
    "Agents",
    "System Design",
    "AWS & Cloud",
  ];

  var DEFAULT_STORY_UPDATED_AT = "2026-01-01T00:00:00+00:00";

  var QUESTIONS = [
    // --- Retrieval (4) ---
    {
      id: "ret-01",
      topic: "Retrieval",
      difficulty: "Senior",
      prompt:
        "Your dense-vector RAG misses exact error codes, SKU IDs, and domain acronyms. How do you design a hybrid retrieval pipeline and combine rankings without brittle manual weights?",
      keyPoints: [
        "Pair lexical retrieval (BM25 / inverted index) with dense semantic embeddings so exact tokens and conceptual matches complement each other.",
        "Use Reciprocal Rank Fusion (RRF, 1 / (k + rank)) as a scale-invariant default instead of raw score normalization across incompatible distributions.",
        "Tune tokenization and analyzers for identifiers (preserve hyphens, case/code tokens, disable aggressive stemming on error-code fields).",
        "Measure Recall@K separately for lexical-only, dense-only, and hybrid on stratified queries (navigational vs conceptual) before adding learned fusion.",
      ],
      followUp:
        "When does RRF break down compared to a learned weighted combination or a cross-encoder reranker on top of the union?",
    },
    {
      id: "ret-02",
      topic: "Retrieval",
      difficulty: "Senior",
      prompt:
        "You need to migrate 20M indexed chunks to a new embedding model with zero downtime and provable quality gains. Walk through your rollout and rollback plan.",
      keyPoints: [
        "Treat embedding spaces as incompatible: dual-write new chunks into a versioned shadow index/collection tagged with model ID and preprocessing version.",
        "Run offline retrieval evals (Recall@K, MRR, nDCG) on a golden query set plus latency/memory benchmarks (dimension & quantization impact) before full backfill.",
        "Backfill asynchronously with rate-limited batch jobs and checkpointing so live ingestion throughput isn't starved.",
        "Use shadow traffic or dark-launch queries to compare online overlap/latency, then flip read alias atomically while keeping the old index warm for instant rollback.",
      ],
      followUp:
        "How would Matryoshka embeddings or binary/scalar quantization change your storage cost and recall verification?",
    },
    {
      id: "ret-03",
      topic: "Retrieval",
      difficulty: "Mid-Senior",
      prompt:
        "Users ask multi-part comparison questions whose evidence lives across three documents. How do you handle query transformation and multi-hop retrieval without blowing up tail latency?",
      keyPoints: [
        "Classify query complexity upfront with a fast router/small model so simple lookups bypass query expansion and stay on the fast path.",
        "Decompose comparison queries into parallel sub-queries and fan out retrieval concurrently so latency tracks the slowest sub-query, not the sum.",
        "Use HyDE or query rewriting selectively when user queries are underspecified or conversational (resolving coreferences from chat history first).",
        "Cap fan-out budget, deduplicate retrieved chunks by document/parent ID, and merge per-sub-query top-K so one sub-topic cannot crowd out the others.",
      ],
      followUp:
        "How do you prevent query rewriting from drifting away from the user's original intent or hallucinating constraints?",
    },
    {
      id: "ret-04",
      topic: "Retrieval",
      difficulty: "Staff",
      prompt:
        "In a multi-tenant enterprise RAG system, how do you enforce document-level ACLs (RBAC/ABAC) during retrieval so unauthorized snippets can never enter the prompt?",
      keyPoints: [
        "Never rely on prompt instructions or post-generation filtering; enforce authorization pre-retrieval or via strict pre-filtering inside the vector/search query.",
        "Store normalized security principals (tenant_id, allowed_groups, owner_id) as indexed metadata and resolve the caller's live group memberships at query time.",
        "Watch out for post-filtering traps in HNSW/ANN indexes (filtering after top-K can return zero or sparse hits); use filter-aware ANN search or partitioned tenant indexes.",
        "Handle permission drift with event-driven ACL sync from the identity/document source and fail closed if ACL metadata is stale or missing.",
      ],
      followUp:
        "What happens when a single user belongs to 500 nested groups or a folder permission changes for 100k documents at once?",
    },

    // --- Chunking (4) ---
    {
      id: "chk-01",
      topic: "Chunking",
      difficulty: "Mid-Senior",
      prompt:
        "How do you choose chunk size and overlap for a mixed corpus of API docs, PDFs, and Markdown specs, and how do you verify your choice actually helped?",
      keyPoints: [
        "Align chunking with document structure first (headings, Markdown sections, API endpoint blocks) rather than blindly slicing at a fixed character count.",
        "Match chunk size to query granularity: factoid lookups favor tighter chunks (200–400 tokens), while synthesis/procedural answers need fuller context (500–1000 tokens).",
        "Keep overlap modest (10–15% or sentence-boundary anchored) to preserve boundary continuity without inflating index size and creating duplicate top-K noise.",
        "Run a grid experiment over chunking strategies using retrieval Recall@K and end-to-end faithfulness on real user queries—not intuition.",
      ],
      followUp:
        "How do you debug whether a bad answer came from chunks being too small versus too noisy?",
    },
    {
      id: "chk-02",
      topic: "Chunking",
      difficulty: "Senior",
      prompt:
        "Small chunks boost embedding precision but miss surrounding context; large chunks dilute semantic similarity. Explain parent-child (small-to-big) retrieval and its trade-offs.",
      keyPoints: [
        "Index fine-grained child chunks (e.g. paragraphs or sentences) for sharp vector matching, each storing a foreign key to its larger parent section or window.",
        "At query time, retrieve top child hits, resolve and deduplicate their parent blocks from a fast document store, and pass the coherent parents to the generator.",
        "Deduplication is critical: multiple child hits from the same section should collapse into one parent while aggregating/preserving the best relevance score.",
        "Trade-offs include extra indirection/storage, tighter prompt token budgets (parents consume more context), and careful citation mapping back to exact child spans.",
      ],
      followUp:
        "When would sentence-window expansion beat hierarchical parent-child chunking?",
    },
    {
      id: "chk-03",
      topic: "Chunking",
      difficulty: "Senior",
      prompt:
        "Fixed-token splitting destroys financial tables, multi-column PDFs, and code blocks. How do you parse and represent structured elements so retrieval and synthesis stay accurate?",
      keyPoints: [
        "Use layout-aware parsing (reading order detection, bounding boxes, Markdown/HTML table extraction, or vision-LLM parsing for complex pages) instead of raw text dumps.",
        "Keep tables and code blocks atomic where possible; for wide/long tables, repeat column headers on every split and index a concise natural-language summary alongside the raw table.",
        "Store both the searchable representation (summary + key entity terms) and the exact structured payload (Markdown/JSON table) so retrieval matches intent and generation reads exact cells.",
        "Validate ingestion quality with automated checks (empty-page rate, broken table counts, character-garble heuristics) on a representative document sample.",
      ],
      followUp:
        "If users frequently ask aggregations like sums or averages across a 2,000-row table, should that even go through RAG?",
    },
    {
      id: "chk-04",
      topic: "Chunking",
      difficulty: "Senior",
      prompt:
        "Isolated chunks lose document titles and section hierarchy, and source docs change hourly. How do you preserve context and handle incremental re-indexing cleanly?",
      keyPoints: [
        "Prepend structural breadcrumbs (document title, section path, effective date) or short LLM-generated contextual prefixes before embedding so pronouns and references resolve.",
        "Hash normalized document and chunk contents deterministically (content-addressable IDs) so incremental sync only re-embeds changed chunks instead of whole documents.",
        "Perform atomic tombstone/delete of removed chunk IDs alongside upserts so stale versions never coexist as ghost citations in the index.",
        "Store ingestion metadata (source URI, revision hash, updated_at, pipeline_version) to support targeted backfills and freshness SLAs.",
      ],
      followUp:
        "How do you control the ingestion cost if you use an LLM to generate contextual prefixes for millions of chunks?",
    },

    // --- Reranking (4) ---
    {
      id: "rnk-01",
      topic: "Reranking",
      difficulty: "Mid-Senior",
      prompt:
        "Explain the precision-latency trade-off between first-stage bi-encoder retrieval and second-stage cross-encoder reranking, and how you tune top-K₁ and top-K₂.",
      keyPoints: [
        "Bi-encoders embed query and documents independently for millisecond ANN search at scale, but miss fine-grained cross-attention interactions between query and passage tokens.",
        "Cross-encoders jointly attend over (query, chunk) pairs for much higher precision, at linear cost in the number of candidate pairs K₁.",
        "Pick K₁ by plotting first-stage Recall@K until it plateaus (e.g. K₁ = 30–100); pick K₂ by measuring generator answer quality vs token cost and noise (often K₂ = 5–10).",
        "Apply a calibrated relevance score threshold after reranking so low-relevance garbage is dropped instead of forced into the prompt.",
      ],
      followUp:
        "How does late-interaction retrieval like ColBERT sit between bi-encoders and cross-encoders?",
    },
    {
      id: "rnk-02",
      topic: "Reranking",
      difficulty: "Senior",
      prompt:
        "When is Reciprocal Rank Fusion (RRF) sufficient on its own versus investing in a neural cross-encoder or LLM listwise reranker?",
      keyPoints: [
        "RRF is zero-latency, training-free, and robust when combining 2–3 strong rankers (e.g. BM25 + dense) on well-structured queries where top-K recall is already clean.",
        "RRF ignores absolute semantic relevance—if both rankers return weak noise, RRF still ranks noise at #1—and it cannot reason about subtle negation or multi-constraint intent.",
        "Add a neural cross-encoder when precision@5 directly drives faithfulness, query nuance matters, and you have a 50–150ms latency budget.",
        "Reserve LLM listwise rerankers for high-value, low-QPS flows (deep research, compliance) where cross-document diversity and reasoning justify higher latency and cost.",
      ],
      followUp:
        "How would you run an A/B or offline ablation to justify the extra compute cost of adding a cross-encoder?",
    },
    {
      id: "rnk-03",
      topic: "Reranking",
      difficulty: "Senior",
      prompt:
        "Your retriever surfaces the gold chunk at rank 7, yet the LLM overlooks it or hallucinates. How do you fix context packing, deduplication, and token budgeting?",
      keyPoints: [
        "Account for lost-in-the-middle degradation: place highest-signal chunks at the start/end of the context window and prune redundant near-duplicates via MMR or cosine similarity.",
        "Enforce a strict token budget split across system prompt, conversation state, retrieved evidence, and reserved output tokens—never truncate mid-chunk blindly.",
        "Format each packed chunk with clear structural delimiters, source IDs, titles, and timestamps so the model resolves contradictions (e.g. newer policy overrides older one).",
        "Distinguish 'retrieved but ignored' from 'never retrieved' by logging rank-of-gold-chunk alongside attribution checks.",
      ],
      followUp:
        "What if two retrieved chunks directly contradict each other because one is a deprecated spec?",
    },
    {
      id: "rnk-04",
      topic: "Reranking",
      difficulty: "Senior",
      prompt:
        "Your cross-encoder reranker adds 350ms at p95 and occasionally times out during traffic spikes. How do you architect batching, caching, and graceful degradation?",
      keyPoints: [
        "Right-size candidate count K₁ and truncate overly long passages before scoring—cross-encoder latency scales quadratically with token length and linearly with K₁.",
        "Batch candidate pairs in a single forward pass, run quantized/ONNX/TensorRT weights on right-sized GPU or fast hosted endpoints, and cache normalized (query, doc_hash) scores.",
        "Set tight per-stage timeouts with a circuit breaker that degrades cleanly to RRF / hybrid scores rather than failing the whole user request.",
        "Track degradation rate and p95/p99 per stage as SLO metrics so fallback stays visible rather than silently eroding answer quality.",
      ],
      followUp:
        "How do you decide whether to spend your latency budget on a larger reranker vs a stronger generator model?",
    },

    // --- Evals (4) ---
    {
      id: "evl-01",
      topic: "Evals",
      difficulty: "Mid-Senior",
      prompt:
        "End-to-end RAG accuracy dropped 8% after a release. How do you isolate whether the regression came from retrieval or generation, and what metrics do you track for each?",
      keyPoints: [
        "Decompose the pipeline: evaluate retrieval independently (Recall@K, MRR, nDCG, context precision) against ground-truth relevant doc/chunk IDs.",
        "Evaluate generation with oracle context (pass known gold chunks) to measure faithfulness/groundedness, answer completeness, and citation accuracy independent of retrieval.",
        "Compare retrieved chunk diffs between baseline and candidate builds on the exact failing examples—often an ingestion, prompt template, or metadata filter change is obvious immediately.",
        "Track abstention quality (precision/recall on unanswerable queries) separately so you catch models that game accuracy by guessing.",
      ],
      followUp:
        "What if Recall@5 stayed flat at 92% but faithfulness still dropped—what are your top three hypotheses?",
    },
    {
      id: "evl-02",
      topic: "Evals",
      difficulty: "Senior",
      prompt:
        "You have zero labeled data on day one for a new GenAI feature. Walk through how you build a high-signal eval dataset using error analysis instead of generic benchmarks.",
      keyPoints: [
        "Start small and real: sample 50–100 realistic queries (seed from SMEs, support logs, or synthetic personas constrained to real docs) and inspect outputs manually first.",
        "Do open-ended error analysis: read traces, cluster actual failure modes (missed table, wrong tenant filter, verbose tone, unsupported claim) into a concrete failure taxonomy.",
        "Turn each recurring failure mode into targeted binary pass/fail assertions rather than vague 1–5 Likert rubrics.",
        "Treat the eval set as a living asset: continuously promote production failures and edge cases into regression suites, balanced with unanswerable and adversarial queries.",
      ],
      followUp:
        "How do you avoid overfitting your prompts and retriever to a small golden set of 100 examples?",
    },
    {
      id: "evl-03",
      topic: "Evals",
      difficulty: "Senior",
      prompt:
        "Your team uses LLM-as-a-judge for faithfulness and relevance, but engineers distrust the scores. How do you calibrate the judge and guard against judge failure modes?",
      keyPoints: [
        "Prefer binary pass/fail criteria with explicit decision rules and few-shot boundary examples over coarse 1–5 scales, and require brief reasoning before the verdict.",
        "Measure judge alignment against a human-labeled validation set (TPR/TNR, precision/recall, Cohen's kappa) on each failure mode rather than assuming accuracy.",
        "Mitigate known biases: position bias (swap order in pairwise evals), verbosity bias, and self-preference (avoid judging a model exclusively with itself).",
        "Use deterministic checks wherever possible (JSON schema validity, regex/citation ID existence, tool-call invariants) and reserve LLM judges strictly for semantic properties.",
      ],
      followUp:
        "How often do you re-verify judge alignment when either the product prompt or the judge model updates?",
    },
    {
      id: "evl-04",
      topic: "Evals",
      difficulty: "Senior",
      prompt:
        "How do you wire offline evals into CI/CD without slowing engineers down, and what online signals catch silent quality regressions in production?",
      keyPoints: [
        "Tier evals by speed: run fast deterministic unit assertions + a small smoke eval slice on every PR; run the full dataset + statistical confidence checks nightly or pre-release.",
        "Pin model snapshots, temperature=0 (or multiple trials for stochastic variance), and snapshot retrieval corpora so CI diffs reflect real code/prompt changes, not drift.",
        "Monitor online leading indicators: citation click-through, reformulation/re-ask rate, explicit thumbs up/down, escalation to human, abstention rate shifts, and empty-retrieval spikes.",
        "Sample production traces into periodic human review and automated shadow-judge pipelines so silent distribution shifts trigger alerts before users churn.",
      ],
      followUp:
        "What statistical check stops you from shipping a noisy +1.5% eval blip that isn't actually an improvement?",
    },

    // --- Agents (4) ---
    {
      id: "agt-01",
      topic: "Agents",
      difficulty: "Senior",
      prompt:
        "A stakeholder asks for an autonomous multi-agent system for customer support. How do you decide between a deterministic workflow, a single tool-using agent, or multi-agent delegation?",
      keyPoints: [
        "Start with the simplest architecture that meets reliability requirements: fixed workflows (routing, chaining, parallel steps) beat autonomous loops whenever control flow is predictable.",
        "Upgrade to a single tool-using agent only when the sequence of steps depends dynamically on intermediate tool outputs that cannot be enumerated upfront.",
        "Introduce multi-agent delegation only when distinct context isolation, specialized tool permissions, or parallel independent sub-tasks genuinely outperform one agent with clean tools.",
        "Evaluate complexity cost explicitly: every extra agent hop multiplies latency, token spend, state-handoff bugs, and non-deterministic failure modes.",
      ],
      followUp:
        "Give a concrete example where a multi-agent split actually improved reliability over a single prompt with 20 tools.",
    },
    {
      id: "agt-02",
      topic: "Agents",
      difficulty: "Senior",
      prompt:
        "An agent repeatedly sends malformed JSON to a database tool or gets stuck in a retry loop. How do you design tool contracts, idempotency, and bounded execution?",
      keyPoints: [
        "Enforce strict JSON schemas / constrained decoding with concise, unambiguous parameter descriptions, enums, and realistic examples—keep tool surfaces narrow and composable.",
        "Return actionable, structured error messages (what failed, valid options, whether to retry) instead of raw stack traces so the model can self-correct in one turn.",
        "Make write/side-effect tools idempotent via idempotency keys and validate preconditions server-side rather than trusting model state.",
        "Enforce hard runtime budgets: max tool calls, max wall-clock time, token ceiling, duplicate-call loop detection, and clean graceful fallback/escalation.",
      ],
      followUp:
        "How do you design tool outputs when an API returns 50KB of raw JSON that would blow up the agent's context window?",
    },
    {
      id: "agt-03",
      topic: "Agents",
      difficulty: "Staff",
      prompt:
        "When coordinating specialized agents (researcher, planner, verifier), how do you manage shared state handoffs and debug root causes when the final output is wrong?",
      keyPoints: [
        "Pass typed, compact state artifacts (structured JSON contracts, source IDs, explicit assumptions) across handoffs instead of dumping full raw chat transcripts.",
        "Maintain an immutable run ledger / trace tree with correlation IDs logging every prompt, tool call, latency, token count, and intermediate schema validation.",
        "Design deterministic checkpoints so failed runs can replay or resume from a specific node without re-executing expensive upstream steps.",
        "Separate verification criteria cleanly: the verifier checks factual grounding and schema invariants against retrieved evidence rather than rubber-stamping the planner's narrative.",
      ],
      followUp:
        "How do you prevent context rot or 'telephone game' distortion across three sequential agent handoffs?",
    },
    {
      id: "agt-04",
      topic: "Agents",
      difficulty: "Staff",
      prompt:
        "Your agent reads untrusted external web pages and has tools to send emails and file tickets. How do you defend against indirect prompt injection and enforce least privilege?",
      keyPoints: [
        "Treat all retrieved/external text as untrusted data, never executable instructions; separate system/developer instructions from clearly delimited external content.",
        "Apply least privilege at the tool layer: scope read-only browsing sessions separately from mutating tools, restrict outbound domains/recipients via allowlists, and never pass raw secrets into context.",
        "Require explicit human-in-the-loop confirmation (previewing exact parameters) for irreversible or high-impact actions like sending external emails or modifying billing.",
        "Layer deterministic policy checks (parameter validators, egress filters, anomaly limits) and red-team the agent with prompt-injection eval suites in CI.",
      ],
      followUp:
        "Why is an input-classifier guardrail alone never sufficient to stop indirect prompt injection?",
    },

    // --- System Design (4) ---
    {
      id: "sys-01",
      topic: "System Design",
      difficulty: "Staff",
      prompt:
        "Design a multi-tenant internal knowledge assistant for 5,000 engineers with <2s time-to-first-token, grounded citations, and continuous document sync.",
      keyPoints: [
        "Split into two decoupled planes: an asynchronous ingestion pipeline (connectors → parser/chunker → embedder → hybrid index + doc store) and a low-latency online query path.",
        "Optimize TTFT (<2s): stream tokens over SSE, run parallel BM25+vector retrieval with tight timeouts (~150ms), compact reranking (~100ms), and fast first-token model routing.",
        "Attach deterministic chunk/source IDs in the packed prompt and render inline verified citations linked directly to the exact source revision and anchor.",
        "Design for multi-tenancy and freshness: tenant/ACL pre-filtering, webhook/CDC incremental sync with idempotent upserts, and full trace telemetry per request.",
      ],
      followUp:
        "Where will the first bottleneck appear if usage jumps 10× during an incident or company-wide launch?",
    },
    {
      id: "sys-02",
      topic: "System Design",
      difficulty: "Senior",
      prompt:
        "Your GenAI feature's token bill tripled after launch. Walk through concrete engineering levers to cut inference cost 60% without hurting answer quality.",
      keyPoints: [
        "Profile spend first by endpoint, prompt section, and input-vs-output token ratio—often bloated system prompts, oversized context windows, or chat history replay dominate.",
        "Enable prompt/KV prefix caching by keeping static instructions and tool definitions byte-identical at the start of prompts and placing dynamic content at the end.",
        "Introduce tiered model routing: handle classification, extraction, and straightforward RAG lookups with small/fast models and escalate only complex reasoning to frontier models.",
        "Trim retrieved chunks via reranking + score thresholds, cap output verbosity, and add exact/semantic caching (scoped by tenant & corpus version) for frequent queries.",
      ],
      followUp:
        "What subtle bugs can semantic caching introduce in an ACL-protected or rapidly changing knowledge base?",
    },
    {
      id: "sys-03",
      topic: "System Design",
      difficulty: "Senior",
      prompt:
        "Users in a compliance workflow must verify every claim in generated summaries. How do you design inline citations, abstention ('I don't know'), and post-generation verification?",
      keyPoints: [
        "Assign short, stable source handles ([S1], [S2]) to retrieved chunks and constrain generation to cite at the claim/sentence level—never ask the model to invent raw URLs.",
        "Build explicit abstention paths: if reranker scores fall below a calibrated threshold or evidence is contradictory, refuse cleanly and surface the closest candidate documents.",
        "Verify generated citations post-hoc: deterministically validate handle IDs exist, and for high-stakes tiers run an entailment/NLI or fast verifier check per claim before display.",
        "Give users one-click evidence inspection (highlighting the exact source excerpt) so human review is fast and builds calibrated trust.",
      ],
      followUp:
        "How do you handle a valid synthesis claim that legitimately combines facts from two separate chunks?",
    },
    {
      id: "sys-04",
      topic: "System Design",
      difficulty: "Senior",
      prompt:
        "Your primary LLM provider hits rate limits and intermittent 5xx errors at peak load. How do you architect resilient queuing, circuit breakers, and cross-provider failover?",
      keyPoints: [
        "Separate interactive traffic (strict latency budget, fast failover) from batch/background jobs (SQS queue, backpressure, exponential backoff with jitter).",
        "Track token-per-minute (TPM) and request-per-minute (RPM) budgets client-side with token-bucket admission control so you shed or queue gracefully before hitting hard 429s.",
        "Implement health-checked circuit breakers across regions/endpoints first (same model behavior), then cross-provider fallback with provider-specific prompt adapters and parity evals.",
        "Preserve idempotency and streaming recovery: emit clear partial-failure states to the UI and avoid blindly retrying mid-stream side effects.",
      ],
      followUp:
        "Why can blindly falling back from Model A to Model B break downstream JSON parsers or safety invariants?",
    },

    // --- AWS & Cloud (4) ---
    {
      id: "aws-01",
      topic: "AWS & Cloud",
      difficulty: "Senior",
      prompt:
        "Compare building RAG with Amazon Bedrock Knowledge Bases versus a custom ECS/Lambda pipeline on OpenSearch Serverless or pgvector. When do you outgrow the managed abstraction?",
      keyPoints: [
        "Bedrock Knowledge Bases accelerates MVP delivery: managed S3 sync, built-in chunking options, embeddings, vector store integration, and Retrieve/RetrieveAndGenerate APIs.",
        "Outgrow managed KB when you need custom layout/table parsing, complex parent-child/contextual chunking, fine-grained live RBAC/ABAC pre-filtering, or multi-stage hybrid + custom reranker tuning.",
        "OpenSearch Serverless shines for native BM25 + k-NN hybrid search at scale (mind OCU baseline cost); Aurora/RDS pgvector excels when relational metadata joins, ACID transactions, and moderate scale dominate.",
        "A pragmatic hybrid pattern uses Bedrock for governed model inference/guardrails while owning your custom ingestion, retrieval, and eval harness in ECS/Lambda.",
      ],
      followUp:
        "How does OpenSearch Serverless OCU pricing affect architecture choices for low-traffic or dev environments?",
    },
    {
      id: "aws-02",
      topic: "AWS & Cloud",
      difficulty: "Senior",
      prompt:
        "Design an event-driven document ingestion pipeline on AWS (S3, SQS/EventBridge, Lambda/Step Functions) that safely handles 100k PDF updates and partial failures.",
      keyPoints: [
        "Emit S3 object events via EventBridge into SQS so ingestion bursts buffer smoothly without overwhelming downstream parsers, embedding quotas, or vector indexes.",
        "Use Step Functions (with Distributed Map or staged Lambdas/ECS Fargate tasks for heavy PDF OCR beyond Lambda's 15-min/memory limits) to orchestrate parse → chunk → embed → upsert.",
        "Guarantee idempotency with document version/ETag keys, partial batch item failure responses on SQS, and Dead-Letter Queues (DLQs) with CloudWatch alarms and replay runbooks.",
        "Throttle embedding/index writes via reserved concurrency or SQS visibility timeouts to respect Bedrock/OpenSearch quotas without cascading retries.",
      ],
      followUp:
        "How do you handle an S3 object deletion so its chunks are reliably purged from the vector store?",
    },
    {
      id: "aws-03",
      topic: "AWS & Cloud",
      difficulty: "Staff",
      prompt:
        "Security mandates zero public internet egress for inference and strict customer-data isolation on AWS. How do you configure VPC networking, IAM, KMS, and Bedrock Guardrails?",
      keyPoints: [
        "Keep compute in private subnets and route Bedrock, S3, OpenSearch, and Secrets Manager over AWS PrivateLink Interface VPC Endpoints / S3 Gateway Endpoints—no NAT internet egress.",
        "Apply least-privilege IAM execution roles scoped to exact model ARNs, S3 prefixes, and KMS key policies, paired with VPC endpoint policies to block cross-account data exfiltration.",
        "Encrypt S3 corpora, vector indexes, SQS queues, and CloudWatch logs with customer-managed KMS keys (CMKs) and disable model prompt logging or route logs to locked-down encrypted buckets.",
        "Enforce Bedrock Guardrails (PII redaction, topic/content filters, contextual grounding checks) as a shared policy layer across services.",
      ],
      followUp:
        "How do you protect tenant isolation when multiple enterprise customers share one inference service in ECS?",
    },
    {
      id: "aws-04",
      topic: "AWS & Cloud",
      difficulty: "Senior",
      prompt:
        "How do you instrument latency, token spend, retrieval quality, and cost per tenant across Lambda/ECS and Bedrock using CloudWatch, OpenTelemetry/X-Ray, and FinOps tags?",
      keyPoints: [
        "Propagate a single trace/correlation ID through API Gateway → Lambda/ECS → retrieval → Bedrock via OpenTelemetry/X-Ray so TTFT, retrieval, rerank, and generation spans are visible together.",
        "Emit structured EMF (Embedded Metric Format) logs containing tenant_id, model_id, prompt_version, input/output/cached tokens, top-1 score, and fallback flags without high-cardinality CloudWatch cost blowups.",
        "Use Bedrock Inference Profiles with AWS Cost Allocation Tags (plus per-tenant token metering in structured logs) to attribute exact unit economics per customer and feature.",
        "Alert on both infra SLOs (p95 TTFT, 429 throttle rate, DLQ depth) and GenAI health metrics (cost-per-query anomalies, empty-retrieval spikes, abstention shifts).",
      ],
      followUp:
        "Why can logging full raw user prompts directly into CloudWatch Logs become a compliance and cost liability?",
    },
  ];

  var DEFAULT_STORIES = [
    {
      id: "str_megsi1",
      title: "MEGSI Master's Thesis — Shipping Applied GenAI Systems Under Ambiguity",
      hook:
        "Turned an open-ended MEGSI master's thesis problem into a concrete, evaluable software system by scoping milestones tightly and validating decisions with real data.",
      situation:
        "During my MEGSI Master's Thesis, the initial research scope was intentionally broad across [fill in exact thesis domain / architecture] with evolving constraints, competing technical directions, and a fixed academic deadline of [fill in exact timeframe].",
      task:
        "I owned defining the concrete engineering problem, designing the system architecture, implementing the working prototype, and producing reproducible evaluation evidence on my own while balancing coursework and job prep.",
      action:
        "I broke the ambiguity into weekly deliverable slices: wrote a crisp problem spec and evaluation rubric first, prototyped the narrowest end-to-end vertical slice to surface bottlenecks early, iterated on [fill in exact key technical trade-off or component], and tracked progress with structured experiments and documentation.",
      result:
        "Delivered a working end-to-end system and defensible thesis findings covering [fill in exact metric / evaluation result / milestone reached], while building repeatable engineering habits for scoping uncertain GenAI work.",
      tags: ["Ambiguity", "Ownership", "System trade-off", "Execution"],
      updatedAt: DEFAULT_STORY_UPDATED_AT,
    },
    {
      id: "str_fitapp",
      title: "FitnessAPP — End-to-End Product Engineering & Iteration",
      hook:
        "Built and iterated on FitnessAPP from scratch by keeping the data model simple, shipping real usable flows early, and letting daily usage drive the next refinement.",
      situation:
        "Building FitnessAPP required turning everyday workout and progress tracking into a fast, low-friction mobile-friendly application without over-engineering infrastructure before proving core workflows.",
      task:
        "I was responsible for the full stack—data modeling, UI/UX flows, state persistence, and iterative improvements—so users could log sessions reliably and see meaningful progress trends.",
      action:
        "I started from the highest-frequency user loop (logging a session in seconds), designed clean modular boundaries between core logic and UI, fixed real usability friction around [fill in exact bug or UX bottleneck discovered], and shipped incremental updates backed by [fill in exact testing / validation method].",
      result:
        "Shipped a cohesive, reliable fitness app used across [fill in exact metric: sessions logged / active weeks / performance win], demonstrating pragmatic product trade-offs and end-to-end ownership.",
      tags: ["Ownership", "Tough bug", "Product craft", "Execution"],
      updatedAt: DEFAULT_STORY_UPDATED_AT,
    },
    {
      id: "str_ragcrw",
      title: "RAG & Multi-Agent Crew Pipeline — Structured Contracts & Orchestration",
      hook:
        "Replaced ad-hoc prompt scripts with a structured RAG and multi-agent Crew pipeline featuring explicit handoff schemas, deterministic sync contracts, and repeatable automation.",
      situation:
        "As my personal knowledge, notes, and automation workflows grew across multiple sources, naive one-shot LLM prompts produced inconsistent formats, missed relevant context, and broke downstream consumers.",
      task:
        "I needed to architect a dependable retrieval and multi-agent pipeline that grounded outputs in my actual files, enforced strict output contracts, and stayed debuggable when an intermediate step failed.",
      action:
        "I separated retrieval/context assembly from agent execution, defined explicit JSON/Markdown schemas for handoffs between specialized steps, added deterministic validation and conflict-safe state syncing for [fill in exact pipeline stage or tool], and instrumented failure cases around [fill in exact tough bug or edge case].",
      result:
        "Automated [fill in exact workflow / cadence] with predictable structured outputs, cutting manual cleanup by [fill in exact metric / time saved] and catching schema or retrieval regressions before they reached downstream apps.",
      tags: ["System trade-off", "Tough bug", "Ownership", "Ambiguity"],
      updatedAt: DEFAULT_STORY_UPDATED_AT,
    },
    {
      id: "str_refere",
      title: "AF Braga Football Refereeing — High-Pressure Decisions & De-escalation",
      hook:
        "Made split-second, irreversible calls in heated competitive matches while keeping players and coaches calm through transparent communication and composure.",
      situation:
        "Officiating competitive matches for AF Braga regularly puts you in charge of 22 players, coaches, and vocal sidelines where a single contested decision in [fill in exact match moment] can escalate emotions rapidly.",
      task:
        "I had to enforce the laws of the game fairly in real time with incomplete viewing angles, maintain match control without over-carding, and own every call decisively.",
      action:
        "Before high-stakes moments, I anticipated play transitions for better positioning; when a contentious call sparked protest, I paused to project calm body language, acknowledged the captain briefly with clear factual reasoning, set firm boundaries consistently, and reviewed tricky incidents afterward to sharpen judgment.",
      result:
        "Maintained match control across [fill in exact metric: matches officiated / seasons with AF Braga] without losing composure, translating directly into staying calm during production incidents and tough engineering disagreements.",
      tags: ["Conflict", "Under pressure", "Ownership", "Communication"],
      updatedAt: DEFAULT_STORY_UPDATED_AT,
    },
    {
      id: "str_zaraop",
      title: "Zara Retail Operations — Fast-Paced Execution & Cross-Team Coordination",
      hook:
        "Thrived in peak-volume Zara retail shifts by spotting floor-to-stockroom bottlenecks early, coordinating tightly with teammates, and keeping customers informed under rush pressure.",
      situation:
        "During high-traffic peak shifts at Zara ([fill in exact season / peak period]), replenishment queues, fitting-room pressure, and customer requests all spiked simultaneously.",
      task:
        "I needed to keep stock accurate, assist customers quickly in a stressful environment, and coordinate seamlessly with floor and back-of-house teammates so service standards did not slip.",
      action:
        "I proactively communicated stock bottlenecks over the team flow, prioritized high-demand replenishment runs first, stepped in to cover teammates during sudden rushes, and handled frustrated customers around [fill in exact customer scenario] with empathy and clear next steps.",
      result:
        "Kept floor execution smooth through [fill in exact metric: shift volume / timeframe / team recognition], sharpening habits of clear communication, empathy, and zero-ego teamwork under pressure.",
      tags: ["Teamwork", "Customer focus", "Under pressure", "Execution"],
      updatedAt: DEFAULT_STORY_UPDATED_AT,
    },
  ];

  var SUGGESTED_STORY_TAGS = [
    "Ownership",
    "System trade-off",
    "Tough bug",
    "Ambiguity",
    "Conflict",
    "Under pressure",
    "Execution",
    "Teamwork",
    "Communication",
    "Customer focus",
    "Product craft",
  ];

  var api = {
    TOPICS: TOPICS,
    QUESTIONS: QUESTIONS,
    DEFAULT_STORIES: DEFAULT_STORIES,
    SUGGESTED_STORY_TAGS: SUGGESTED_STORY_TAGS,
    DEFAULT_STORY_UPDATED_AT: DEFAULT_STORY_UPDATED_AT,
  };

  root.InterviewData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
