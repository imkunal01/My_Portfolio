---
title: Projects Deep Dive
category: projects
tags: projects, hirecompass, kripaconnect, sweety, rag, groq, pinecone, fastapi, nextjs, ecommerce, ai
---

# Flagship Engineering Projects

## HireCompass — AI-Powered Career Orchestration & Job Tracking Platform (Jun 2026 – Present)
HireCompass is my flagship AI-native product built to orchestrate the entire job-search lifecycle.
- Built "Sweety", an AI career copilot using LLM tool calling (powered by Groq gpt-oss-120b) equipped with 15+ executable tools so users can manage job applications, interviews, reminders, and outreach directly through natural-language chat.
- Engineered a resilient LLM gateway supporting both structured-JSON and streaming modes, exponential-backoff retries, per-user AI usage quotas, and Bring-Your-Own-Key (BYOK) support where user API keys are encrypted at rest with AES-256-GCM.
- Built practical AI workflows: personalized cold-outreach email drafting grounded in CV and company context, an intelligent AI day planner with mid-day schedule reshuffling, and rejection analysis that turns rejections into targeted learning plans.
- Built a multi-source ATS job importer supporting Greenhouse, Lever, and Ashby APIs alongside JSON-LD extraction and LLM fallback parsing, paired with a drag-and-drop Kanban pipeline protected by JWT auth and role-based access control (RBAC).
- Stack: Next.js 14, TypeScript, MongoDB, Tailwind CSS, Groq LLM, LLM Tool Calling, JWT.

## KripaConnect — Full-Stack E-Commerce Ecosystem + AI RAG Microservice (Nov 2025)
KripaConnect is a production-grade e-commerce ecosystem serving customers, B2B retailers, and admins across Web, PWA, and a native Android TWA app (live at https://kripa-connect-app.vercel.app, repo at https://github.com/imkunal01/KripaConnect-App).
- Built a dedicated AI product-recommendation microservice in Python and FastAPI powered by RAG: natural-language query parsing, sentence-transformer embeddings, Pinecone vector search, and a hybrid semantic-lexical-intent reranker.
- Enforced strict grounding so Gemini responses are anchored strictly in retrieved products with prompt guardrails and deterministic fallback logic; built Pinecone full-reindex and incremental-sync pipelines exposed via admin endpoints.
- Architected secure multi-role auth (Customer, Retailer, Admin) with JWT access + rotating refresh tokens (httpOnly cookies), Google OAuth 2.0, passwordless Email OTP, and strict RBAC middleware.
- Optimized throughput to handle 1k+ concurrent requests using MongoDB indexing and Redis caching; implemented idempotent Razorpay payment verification with raw-body HMAC webhooks, database transactions, Recharts admin analytics, and server-side PDFKit invoice generation.
- Stack: React.js, Node.js, Express.js, MongoDB, Redis, Python, FastAPI, Pinecone, Gemini API, Razorpay, JWT.

## Additional Portfolio Exploration Projects
- Cross-Platform Finance Companion (React Native, TypeScript, Redux, Socket.IO): Offline-first architecture with local sync conflict resolution and real-time financial analytics.
- Scalable Web Commerce Platform (Next.js, PostgreSQL, Redis, Docker, AWS): Full-text faceted search under 100ms and containerized CI/CD deployments.
- Web3 dApp Explorer (React, Node.js, GraphQL, TypeScript): Smart contract interactions, multi-wallet support, and on-chain data indexing.
