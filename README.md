# JARVIS – AI Personal Virtual Assistant

## Overview

**JARVIS** is an AI-powered personal virtual assistant designed to make everyday digital interactions smarter, faster, and more productive.

Inspired by intelligent virtual assistants, JARVIS combines conversational AI, voice interaction, task management, memory, automation tools, and multimodal capabilities in a single application.

Users can communicate with JARVIS through text and voice, ask questions, manage tasks, interact with documents, understand images, analyze screen content, and use camera-based visual intelligence.

The project focuses on building a modern, interactive AI assistant with a premium futuristic dashboard and a modular full-stack architecture.

## Key Features

### 1. AI-Powered Conversations
- Natural-language conversations using Google Gemini.
- Context-aware responses.
- Streaming AI responses.
- Conversation history and continuity.
- Personalized assistant interactions.

### 2. Voice Assistant
- Voice input using browser speech recognition.
- Text-to-speech responses.
- Configurable voice, speech rate, and pitch.
- Natural-sounding female voice selection with fallback support.
- Voice-controlled assistant interactions.

### 3. Personal Memory and Context
- Conversation context management.
- Personalized assistant behavior.
- Memory-aware interactions.
- Context retrieval for more relevant responses.

### 4. Task Management and Productivity
- Create, view, update, and delete tasks.
- Organize personal activities.
- Date and time utilities.
- Calculator functionality.
- Weather utility integration.
- Productivity-focused dashboard.

### 5. Autonomous Agent and Tools
- Modular assistant tools.
- Tool-based task execution.
- Permission-aware automation workflows.
- Structured execution of supported assistant actions.

### 6. Image Intelligence
- Image input and understanding.
- AI-powered visual question answering.
- Multimodal context integration.

### 7. Screen Intelligence
- Screen sharing through browser capture permissions.
- Screen-content understanding.
- AI-assisted analysis of visible content.

### 8. Document Intelligence
- Document processing and text extraction.
- OCR-based text recognition.
- Document summarization.
- Document question answering.
- Structured information extraction.

### 9. Camera Vision
- Camera-based visual understanding.
- Real-time visual interaction where supported.
- Scene analysis and question answering.
- Visual alerts and monitoring workflows.

### 10. Multimodal AI Experience
- Text-based conversations.
- Voice interactions.
- Image understanding.
- Screen intelligence.
- Document analysis.
- Camera-based visual intelligence.
- Context continuity across supported interactions.

### 11. Premium User Interface
- Futuristic AI assistant dashboard.
- Interactive AI orb.
- Responsive React interface.
- Conversation interface with automatic scrolling.
- Settings and voice customization.
- Dedicated assistant states and visual feedback.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React.js, Vite, JavaScript |
| Backend | Node.js, Express.js |
| Database | MongoDB, Mongoose |
| AI Integration | Google Gemini API |
| Voice Recognition | Web Speech API |
| Speech Output | SpeechSynthesis API |
| Authentication | JWT-based authentication |
| API Communication | REST APIs |
| Development Tools | VS Code, Git, GitHub |

## Project Architecture

JARVIS follows a modular full-stack architecture.

```text
JARVIS-AI/
│
├── client/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── config/
│   │   └── pages/
│   ├── package.json
│   └── vite.config.js
│
├── server/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── tools/
│   ├── tests/
│   ├── .env.example
│   └── package.json
│
├── .gitignore
└── README.md
```

*Note: This is a high-level representation. Your actual repository may contain additional modules and files.*

## How It Works

1. The user interacts with JARVIS through the React frontend.
2. Requests are sent to the Node.js and Express backend.
3. The backend processes requests and connects to the required services.
4. Google Gemini handles AI-powered reasoning and responses.
5. MongoDB stores application data.
6. Assistant tools handle supported operations such as calculations, date/time utilities, and task management.
7. Voice and multimodal services enable additional interaction methods.
8. Results are returned to the frontend and presented through the assistant dashboard.

## Getting Started

### Prerequisites

Install the following before running the application:

- Node.js and npm
- MongoDB (local installation or MongoDB Atlas)
- Google Gemini API key
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/satyam2024dev/JARVIS-Personal-AI.git
```

```bash
cd JARVIS-Personal-AI
```

### 2. Install Backend Dependencies

```bash
cd server
npm install
```

### 3. Configure Backend Environment Variables

Create your local `.env` file using the provided `.env.example`.

Configure the required values according to the environment variable names used by your backend.

Typical configuration includes:

```env
MONGODB_URI=your_mongodb_connection_string
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_supported_gemini_model
```

Do not commit your actual `.env` file or expose API keys.

### Production deployment settings (Render + Vercel)

Configure these in the hosting dashboards; do not put production credentials in the repository:

- **Render backend:** `MONGODB_URI` (Atlas URI), `JWT_SECRET` (strong random secret), `CORS_ORIGINS=https://jarvis-frontend-flax.vercel.app`, and `NODE_ENV=production`. Set `GEMINI_API_KEY` if Gemini features are enabled. Render supplies `PORT` automatically.
- **Vercel frontend:** `VITE_API_URL=https://jarvis-ai-backend-w6zu.onrender.com/api`, then redeploy so Vite embeds the backend URL. `client/.env.example` shows the expected format.

The frontend defaults to localhost only in Vite development mode; production builds default to the Render API URL. Production auth cookies use `SameSite=None; Secure` because the Vercel and Render hosts are cross-site.

### 4. Start the Backend

Run the development command configured in `server/package.json`.

For example:

```bash
npm run dev
```

### 5. Install Frontend Dependencies

Open another terminal:

```bash
cd client
npm install
```

### 6. Start the Frontend

```bash
npm run dev
```

Open the local URL displayed by Vite in your browser.

**Important:** Check the existing package scripts and environment configuration before running the application. Additional setup may be required for individual features.

## Security

JARVIS uses environment-based configuration for sensitive credentials.

Security considerations include:

- API keys should remain in environment variables.
- Never upload `.env` files.
- Authentication and protected routes should be configured correctly.
- Browser permissions are required for microphone, camera, and screen capture.
- Users should authorize sensitive actions before execution.

## Testing and Quality Assurance

The project includes automated checks covering several application modules.

Reported development verification includes:

- Backend API tests.
- AI engine and multimodal tests.
- Frontend linting.
- Frontend production build.
- Voice functionality tests.
- Document intelligence tests.
- Camera and screen intelligence tests.
- Multimodal integration and acceptance tests.

Some capabilities, such as physical microphone, webcam, screen-picker behavior, and audible speech, also require verification in the actual browser and hardware environment.

## Future Enhancements

Potential future improvements include:

- More advanced long-term memory.
- Improved autonomous task execution.
- Deeper operating-system integration.
- Expanded third-party integrations.
- More natural multilingual voice interactions.
- Mobile application support.
- Advanced personalization and proactive assistance.

## Project Goals

The primary goal of JARVIS is to explore how modern AI models, full-stack development, voice technologies, and multimodal intelligence can be combined to create a practical personal AI assistant.

The project demonstrates the integration of AI services with real-world application development, user interaction, data persistence, and modular software architecture.

## Author

**Satyam Yadav**

Computer Science and Engineering Student

- GitHub: [@satyam2024dev](https://github.com/satyam2024dev)
- LinkedIn: [Satyam Yadav](https://linkedin.com/in/satyam-yadav-91a835323)
