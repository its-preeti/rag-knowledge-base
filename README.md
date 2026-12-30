# AI Knowledge Base – RAG Document Assistant

An AI-powered document assistant that enables users to upload documents and ask questions about their content using Retrieval-Augmented Generation (RAG). It retrieves relevant information from uploaded documents and generates context-aware answers using AI.

## 🚀 Live Demo

- **Frontend:** https://rag-knowledge-base-indol.vercel.app
- **Backend:** https://rag-knowledge-base-8p3i.onrender.com
- **API Docs:** https://rag-knowledge-base-8p3i.onrender.com/docs

## ✨ Features

- JWT-based user authentication
- Workspace creation and management
- Upload and process PDF, DOCX, TXT and ZIP files
- Document text extraction and chunking
- Semantic search using vector embeddings
- AI-powered document question answering
- Chat conversation management
- Role-based admin dashboard
- Document-grounded responses with fallback handling

## 🛠️ Tech Stack

- **Frontend:** React.js, TypeScript, Vite
- **Backend:** Node.js, NestJS
- **Database:** PostgreSQL, Prisma
- **Vector Database:** Zilliz Cloud (Milvus)
- **AI & Embeddings:** Groq / OpenAI, Transformers.js
- **Background Jobs:** Bull, Redis
- **Authentication:** JWT
- **Deployment:** Vercel, Render

## ⚙️ Local Setup

```bash
# Clone repository
git clone https://github.com/its-preeti/rag-knowledge-base.git

cd rag-knowledge-base

# Backend setup
cd backend
npm install
npm run start:dev

# Frontend setup (new terminal)
cd frontend
npm install
npm run dev
```

Configure the required environment variables for PostgreSQL, JWT, Redis, Zilliz Cloud and AI providers before running the application.

## 🧠 How It Works

1. Upload documents to a workspace.
2. Extract text and split it into chunks.
3. Generate and store vector embeddings.
4. Retrieve relevant chunks using semantic search.
5. Generate answers using the retrieved document context.

## 👩‍💻 Author

**Priti Desale**

B.Tech – Computer Science Engineering

[GitHub](https://github.com/its-preeti)
