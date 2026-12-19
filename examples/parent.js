// Demonstration parent. Nothing in the iframe knows the solutions or tolerance.
function grade(answer, tolerance = 0.08) {
    const p = answer?.point;
    if (p === null) return { feedback: 'Velg et punkt for å svare.' };
    if (!Array.isArray(p) || p.length !== 2 || !p.every((x) => Number.isFinite(x) && Math.abs(x) <= 1.5))
        return { feedback: 'Ugyldig punkt.' };
    const [x, y] = p;
    const accepted = [-1, 0, 1].some((a) => Math.hypot(x - a, y) <= tolerance + Number.EPSILON);
    if (accepted) return { score: 1, feedback: 'Riktig.' };
    const hint = Math.abs(4 * x * (x * x - 1)) < 1e-7 || Math.abs(2 * y) < 1e-7;
    return {
        score: 0,
        feedback: hint
            ? 'Se på snittet i den andre retningen også. Er tangenten vannrett i begge snittene?'
            : 'Prøv igjen.',
    };
}
document.addEventListener('DOMContentLoaded', () => {
    for (const frame of document.querySelectorAll('iframe[data-linked]')) {
        const button = document.createElement('button'),
            out = document.createElement('output');
        button.className = 'btn btn-primary';
        button.textContent = 'Sjekk svar';
        out.style.margin = '0.6em';
        frame.after(button, out);
        const assessmentId = frame.id,
            protocol = 'jsxgraph-quarto-assessment';
        let sequence = 0,
            pending;
        button.onclick = () => {
            pending = String(++sequence);
            out.textContent = 'Sjekker …';
            frame.contentWindow.postMessage(
                { assessmentId, protocol, version: 1, type: 'request', requestId: pending },
                '*',
            );
        };
        window.addEventListener('message', (event) => {
            const m = event.data;
            if (event.source !== frame.contentWindow || m?.assessmentId !== assessmentId) return;
            if (m.type === 'jsxgraph-selection') {
                pending = null;
                out.textContent = '';
            } else if (
                m.protocol === protocol &&
                m.version === 1 &&
                m.type === 'response' &&
                pending &&
                m.requestId === pending
            ) {
                const id = pending;
                // Stand in for an asynchronous checker.
                setTimeout(() => {
                    if (pending !== id) return;
                    out.textContent = grade(m.payload).feedback;
                    pending = null;
                }, 350);
            }
        });
    }
});
