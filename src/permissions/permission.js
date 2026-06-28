document.getElementById('request-btn').addEventListener('click', async () => {
    const btn = document.getElementById('request-btn');
    const successMsg = document.getElementById('success-msg');
    const errorMsg = document.getElementById('error-msg');

    btn.disabled = true;
    errorMsg.style.display = 'none';

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // Stop all tracks immediately as we only needed the permission
        stream.getTracks().forEach(track => track.stop());

        successMsg.style.display = 'block';
        btn.style.display = 'none';

        // Notify any opener potentially waiting (though sidepanel logic will likely just retry)
        setTimeout(() => {
            window.close();
        }, 2000);
    } catch (err) {
        console.error('Permission denied:', err);
        errorMsg.style.display = 'block';
        btn.disabled = false;
    }
});
