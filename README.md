# SideOps

Free, open-source Chrome extension — a context-aware AI sidekick for support teams. Diagnose issues and draft replies using live page content, CSS selectors, and custom skills.

**Website:** [https://renatofrota.github.io/sideops/](https://renatofrota.github.io/sideops/)  
**Privacy Policy:** [https://renatofrota.github.io/sideops/privacy.html](https://renatofrota.github.io/sideops/privacy.html)

## Installation

Install the published extension from the Chrome Web Store via the **[website](https://renatofrota.github.io/sideops/)**.

## Features

- **Side panel chat** with OpenAI or Google Gemini (bring your own API key)
- **Per-site configuration** — system prompt, context elements, skills/KB
- **Element picker** — point-and-click CSS selector selection on any page
- **Full page context** — converts the visible page to Markdown for the AI
- **Voice input** — browser speech recognition, Whisper, or Gemini transcription
- **Export / import** — share site configs as JSON

## Requirements

- Google Chrome (or Chromium-based browser with Manifest V3 side panel support)
- An API key from [Google AI Studio](https://aistudio.google.com/api-keys) and/or [OpenAI](https://platform.openai.com/api-keys)

## Development

To run from source (for contributors):

```bash
npm install
npm run build
```

Load the extension in Chrome:

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `dist/` folder

For development with auto-rebuild:

```bash
npm run dev
```

Reload the extension in `chrome://extensions` after each change.

## Usage

1. Click the SideOps icon or press **Alt+S** to open the side panel
2. Add your API keys in **Settings**
3. Configure context for a site via the **Site Configuration** button (pencil icon)
4. Chat with the AI — context from the current page is injected automatically

## Project structure

```
src/
├── background/     # Service worker (side panel behavior)
├── content/        # Page context extraction, element picker
├── sidepanel/      # Chat UI, settings, LLM integration
├── permissions/    # Microphone permission helper page
└── styles/         # CSS
```

## License

[MIT](LICENSE)
