
import { safeFetch } from './api.js';
import { showNotification } from '../ui/notifications.js';
import { closeModal } from '../ui/modals.js';
import { refreshData } from '../main.js';

async function showSessionManagement() {
    await loadSessionList();
    const modal = document.getElementById('sessionModal');
    if (modal) modal.classList.add('active');
}

async function loadSessionList() {
    try {
        const data = await safeFetch('/api/session/list');
        const sessionList = document.getElementById('sessionList');
        if (!sessionList) {
            return;
        }

        if (!data.sessions || data.sessions.length === 0) {
            sessionList.innerHTML = '<div style="text-align: center; color: #999; padding: 20px;">No sessions found</div>';
            return;
        }

        sessionList.innerHTML = data.sessions.map(session => `
            <div class="task-item" style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <div style="font-weight: 600;">${session.session_id.slice(0, 8)}...</div>
                    <div style="font-size: 0.8em; color: #666;">Started: ${new Date(session.session_start).toLocaleString()}</div>
                </div>
                <div>
                    ${session.is_current ?
                '<span style="background: #48bb78; color: white; padding: 4px 8px; border-radius: 12px; font-size: 0.8em;">Current</span>' :
                `<button class="btn" onclick="switchSession('${session.session_id}')" style="padding: 6px 12px; font-size: 0.8em;">Switch</button>`
            }
                </div>
            </div>
        `).join('');
    } catch (error) {
        console.error('Error loading sessions:', error);
        const sessionList = document.getElementById('sessionList');
        if (sessionList) {
            sessionList.innerHTML = '<div style="text-align: center; color: #f56565; padding: 20px;">Failed to load sessions</div>';
        }
    }
}

async function createNewSession() {
    try {
        const response = await fetch('/api/session/new', { method: 'POST' });
        const data = await response.json();

        if (data.success) {
            showNotification('New session created', 'success');
            await loadSessionList();
            await refreshData({ showLoader: true, reason: 'session-create' });
        }
    } catch (error) {
        console.error('Error creating session:', error);
        showNotification('Failed to create session', 'error');
    }
}

async function switchSession(sessionId) {
    try {
        const response = await fetch(`/api/session/switch/${sessionId}`, { method: 'POST' });
        const data = await response.json();

        if (data.success) {
            showNotification('Session switched', 'success');
            closeModal('sessionModal');
            await refreshData({ showLoader: true, reason: 'session-switch' });
        }
    } catch (error) {
        console.error('Error switching session:', error);
        showNotification('Failed to switch session', 'error');
    }
}

function updateSessionInfo(status) {
    // Update session display
    const setText = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    setText('sessionId', ((status.session_id || 'unknown').slice(0, 8) + '...'));
    setText('systemMode', status.mode || 'AI-First');
    setText('infoSessionId', status.session_id || 'unknown');
    setText('infoMode', status.mode || 'AI-First');
    setText('infoRules', status.ai_metrics?.rules_available ? 'Yes' : 'No');
    setText('infoWatcher', status.monitor?.is_running ? 'Running' : 'Stopped');
    setText('infoLastUpdate', new Date().toLocaleTimeString());
    setText('aiInteractions', status.ai_metrics?.interactions || 0);
    setText('currentAiInteractions', status.ai_metrics?.interactions || 0);
    setText('currentSessionId', status.session_id || 'unknown');
    setText('currentMode', status.mode || 'AI-First');
    // AI token metrics (if provided by backend)
    const lastCall = status.ai_metrics?.last_ai_call || status.ai_token_usage || {};
    const lastTokensText = (lastCall && (lastCall.total_tokens || lastCall.total)) ? `${lastCall.total_tokens || lastCall.total} total (p:${lastCall.prompt_tokens || 0} c:${lastCall.completion_tokens || 0})` : '-';
    setText('aiLastTokens', lastTokensText);
    setText('aiTokensTotal', status.ai_metrics?.ai_tokens_total ?? status.ai_tokens_total ?? 0);
}


export { showSessionManagement, createNewSession, switchSession, updateSessionInfo };
