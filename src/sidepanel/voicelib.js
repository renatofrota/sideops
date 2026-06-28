
export function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const base64String = reader.result.split(',')[1];
            resolve(base64String);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

export async function transcribeAudio(blob, provider, apiKey) {
    if (provider === 'openai') {
        if (!apiKey) throw new Error("OpenAI API Key missing");

        const formData = new FormData();
        formData.append('file', blob, 'audio.webm');
        formData.append('model', 'whisper-1');

        const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${apiKey}` },
            body: formData
        });

        const data = await res.json();
        if (data.error) throw new Error(data.error.message);
        return data.text;
    } else if (provider === 'gemini') {
        if (!apiKey) throw new Error("Gemini API Key missing");

        const base64Audio = await blobToBase64(blob);
        const model = 'gemini-3.1-flash-lite';

        const payload = {
            contents: [{
                parts: [
                    { text: "Transcribe the following audio exactly. Do not add any commentary." },
                    { inline_data: { mime_type: "audio/webm", data: base64Audio } }
                ]
            }]
        };

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (data.error) throw new Error(data.error.message);

        if (data.candidates && data.candidates[0] && data.candidates[0].content) {
            return data.candidates[0].content.parts[0].text.trim();
        } else {
            throw new Error('No transcription returned from Gemini');
        }
    } else {
        throw new Error('Unknown voice provider');
    }
}
