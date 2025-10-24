
import { safeFetch } from '../core/api.js';
import { showNotification } from '../ui/notifications.js';
import { closeModal, showIssueDetails } from '../ui/modals.js';
import { refreshData } from '../main.js';

async function runFullScan() {
    if (!confirm('Run a full 360° system scan? This may take 30-60 seconds.')) return;

    const btn = event.target;
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="loader"></span> Scanning...';

    try {
        const response = await fetch('/api/scan/full', { method: 'POST' });
        const data = await response.json();

        if (data.success) {
            showNotification(`✅ Scan complete! Issues detected: ${data.issues_detected}`, 'success');
            await refreshData({ showLoader: true, reason: 'scan' });
        } else {
            throw new Error('Scan failed');
        }
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to run scan', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

async function submitAIPrompt() {
    const promptInput = document.getElementById('aiPromptInput');
    const prompt = promptInput.value.trim();

    if (!prompt) {
        showNotification('Please enter a prompt', 'warning');
        return;
    }

    const btn = document.getElementById('submitAIPromptBtn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="loader"></span> Processing...';

    try {
        const response = await fetch('/api/ai/prompt', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                prompt: prompt,
                session_id: null // Use current session
            })
        });

        const data = await response.json();

        if (data.success) {
            showNotification(data.message || 'AI request submitted successfully', 'success');
            closeModal('aiPromptModal');
            await refreshData({ showLoader: true, reason: 'ai-prompt' });
        } else {
            throw new Error(data.detail || 'AI request failed');
        }
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to process AI request', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

async function approveAndExecute(actionId) {
    if (!confirm('Are you sure you want to approve and execute this action?')) return;

    const approveButtons = Array.from(document.querySelectorAll(`button[onclick*="${actionId}"]`)).filter(b => b.textContent && b.textContent.includes('Approve'));
    approveButtons.forEach(b => { b.disabled = true; b.dataset.origText = b.innerHTML; b.innerHTML = '<span class="loader"></span> Working...'; });

    try {
        const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/approve-and-execute`, { method: 'POST' });

        if (response.ok) {
            showNotification('✅ Action approved and execution started', 'success');
            await refreshData({ showLoader: true, reason: 'approval' });
            await showActionResultModal(actionId);
        } else {
            const body = await response.json().catch(() => ({}));
            console.error('Approve-and-execute failed', body);
            throw new Error(body.detail || 'Failed to approve and execute action');
        }
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to approve and execute action', 'error');
    } finally {
        approveButtons.forEach(b => { b.disabled = false; b.innerHTML = b.dataset.origText || 'Approve'; });
    }
}

async function showActionResultModal(actionId) {
    try {
        const modal = document.getElementById('issueModal');
        const modalBody = document.getElementById('modalBody');

        modalBody.innerHTML = `<h3>Waiting for action to complete...</h3><pre id="actionResultPre">Starting...</pre>`;
        modal.classList.add('active');

        let completed = false;
        while (!completed) {
            const resp = await fetch(`/api/actions/${encodeURIComponent(actionId)}/detail`);
            if (!resp.ok) break;
            const data = await resp.json();
            const action = data.action;

            const pre = document.getElementById('actionResultPre');
            if (action.result && action.result.results && action.result.results.length > 0) {
                pre.textContent = action.result.results.map(r => `COMMAND: ${r.command}\nSUCCESS: ${r.success}\nSTDOUT:\n${r.stdout || ''}\nSTDERR:\n${r.stderr || ''}\n----\n`).join('\n');
            } else {
                pre.textContent = 'No output yet...';
            }

            if (action.status === 'completed' || action.status === 'failed') {
                completed = true;
                break;
            }

            await new Promise(res => setTimeout(res, 1000));
        }
    } catch (err) {
        console.error('Failed to show action results', err);
        showNotification('Failed to fetch action results', 'error');
    }
}

async function rejectAction(actionId) {
    if (!confirm('Are you sure you want to reject this action?')) return;

    try {
        const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/reject`, {
            method: 'POST'
        });

        if (response.ok) {
            showNotification('❌ Action rejected', 'warning');
            closeModal('issueModal');
            await refreshData({ showLoader: true, reason: 'reject' });
        } else {
            throw new Error('Failed to reject action');
        }
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to reject action', 'error');
    }
}

async function executeAction(actionId) {
    if (!confirm('Execute this action now?')) return;

    try {
        const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/execute`, {
            method: 'POST'
        });

        if (response.ok) {
            showNotification('✅ Action started!', 'success');
            closeModal('issueModal');
            await refreshData({ showLoader: false, reason: 'execute' });
        } else {
            throw new Error('Failed to execute action');
        }
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to execute action', 'error');
    }
}

async function resolveIssue(issueId) {
    if (!confirm('Mark this issue as resolved?')) return;

    try {
        const response = await fetch(`/api/issues/${issueId}/resolve`, {
            method: 'POST'
        });

        if (response.ok) {
            showNotification('✅ Issue marked as resolved', 'success');
            closeModal('issueModal');
            await refreshData({ showLoader: false, reason: 'resolve' });
        } else {
            throw new Error('Failed to resolve issue');
        }
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to resolve issue', 'error');
    }
}

// Expose selected actions for inline usages in templates
window.approveAndExecute = approveAndExecute;
window.rejectAction = rejectAction;
window.executeAction = executeAction;
window.resolveIssue = resolveIssue;

export { runFullScan, submitAIPrompt, approveAndExecute, rejectAction, executeAction, resolveIssue };
