let currentLogs = [];

async function refreshLogs() {
    try {
        const logData = await safeFetch('/api/logs');
        currentLogs = logData.logs || [];
        renderLogs(currentLogs);
    } catch (error) {
        console.error('Error fetching logs:', error);
    }
}

function renderLogs(logs) {
    const logList = document.getElementById('logList');
    if (!logList) return;
    const ordered = Array.isArray(logs) ? [...logs].reverse() : [];
    logList.innerHTML = ordered.map(log => `
        <div class="log-entry">
            <span class="log-time">${log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : ''}</span>
            <span class="log-type">[${log.activity_type || log.event || ''}]</span>
            <span class="log-desc">${log.description || ''}</span>
        </div>
    `).join('');
}

import { initializeWebSocket, getIsConnected } from './core/websocket.js';
import { safeFetch } from './core/api.js';
import { updateSessionInfo, showSessionManagement, createNewSession, switchSession } from './core/session.js';
import { updateDashboard, renderIssues, addActivity, setLoadingState, setCurrentActions } from './ui/ui.js';
import { showNotification } from './ui/notifications.js';
import { closeModal, showIssueDetails, showAIPrompt, showPendingApprovals } from './ui/modals.js';
import { runFullScan, submitAIPrompt } from './actions/actions.js';

let currentIssues = [];
let activityHistory = [];
export { activityHistory };

let AUTO_REFRESH_INTERVAL = 600000; // Default to 10 minutes

async function fetchConfig() {
    try {
        const config = await safeFetch('/api/config');
        AUTO_REFRESH_INTERVAL = config.auto_refresh_interval || 600000;
    } catch (error) {
        console.warn('Could not fetch config, using default refresh interval.');
    }
}

window.addEventListener('load', async () => {
    await fetchConfig();
    initializeEventListeners();
    initializeWebSocket(handleWebSocketMessage, refreshLogs);
    refreshData({ showLoader: true });
    scheduleAutoRefresh();
});

function scheduleAutoRefresh() {
    if (autoRefreshTimer) {
        clearInterval(autoRefreshTimer);
    }
    autoRefreshTimer = setInterval(() => {
        refreshData({ showLoader: false, reason: 'auto' });
    }, AUTO_REFRESH_INTERVAL);
}

function initializeEventListeners() {
    const attach = (id, handler) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('click', handler);
        }
    };

    attach('runScanBtn', runFullScan);
    attach('showApprovalsBtn', showPendingApprovals);
    attach('viewLogsBtn', viewLogs);
    attach('refreshBtn', () => refreshData({ showLoader: true, reason: 'manual' }));
    attach('aiPromptBtn', showAIPrompt);

    attach('closeIssueModal', () => closeModal('issueModal'));
    attach('closeApprovalModal', () => closeModal('approvalModal'));
    attach('closeAIPromptModal', () => closeModal('aiPromptModal'));

    attach('submitAIPromptBtn', submitAIPrompt);
    attach('cancelAIPromptBtn', () => closeModal('aiPromptModal'));

    document.addEventListener('click', (event) => {
        if (event.target.classList.contains('modal')) {
            event.target.classList.remove('active');
        }
    });
}

function handleWebSocketMessage(message) {
    if (message.type === 'status_update') {
        updateDashboard(message.data);
        updateSessionInfo(message.data);
    } else if (message.type === 'recent_issues') {
        currentIssues = message.issues || [];
        renderIssues(currentIssues);
    } else if (message.type === 'activity') {
        addActivity(message.data || message, message.status);
    }
}

async function refreshData(options = {}) {
    const shouldShowLoader = options.showLoader ?? initialLoad;

    if (!getIsConnected()) {
        if (!fallbackLogged) {
            addActivity('Waiting for backend connection...', 'warning');
            fallbackLogged = true;
        }
    } else {
        fallbackLogged = false;
    }

    if (refreshInProgress) {
        queuedRefresh = true;
        return;
    }
    refreshInProgress = true;

    if (shouldShowLoader) {
        setLoadingState(true);
        addActivity('Refreshing system data...', 'running');
    }

    try {
        const [status, issuesData, pendingData] = await Promise.all([
            safeFetch('/api/status'),
            safeFetch('/api/issues?resolved=false'),
            safeFetch('/api/actions/pending')
        ]);

        updateDashboard(status);
        updateSessionInfo(status);

        const pendingActions = Array.isArray(pendingData.actions) ? pendingData.actions : [];
        const pendingCountEl = document.getElementById('pendingCount');
        if (pendingCountEl) pendingCountEl.textContent = pendingData.count ?? pendingActions.length;
        setCurrentActions(pendingActions);

        currentIssues = Array.isArray(issuesData.issues) ? issuesData.issues : [];
        renderIssues(currentIssues);

        if (shouldShowLoader || initialLoad) {
            addActivity('System data refreshed successfully', 'completed');
        }
        initialLoad = false;
    } catch (error) {
        console.error('Error refreshing data:', error);
        if (shouldShowLoader || initialLoad) {
            addActivity('Failed to refresh data', 'error');
        }
        if (shouldShowLoader) {
            showNotification('Failed to refresh data', 'error');
        }
    } finally {
        if (shouldShowLoader) {
            setLoadingState(false);
        }
        refreshInProgress = false;
    }

    if (queuedRefresh) {
        queuedRefresh = false;
        await refreshData({ showLoader: false, reason: 'queued' });
    }
}

function viewLogs() {
    refreshLogs();
    document.getElementById('logsModal').classList.add('active');
}

export { refreshData, refreshLogs };
