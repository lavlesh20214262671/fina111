function showLogsModal(logs) {
    const logList = document.getElementById('logList');
    if (!logList) return;
    logList.innerHTML = logs.map(log => `
        <div class="log-entry">
            <span class="log-time">${log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : ''}</span>
            <span class="log-type">[${log.activity_type || log.event || ''}]</span>
            <span class="log-desc">${log.description || ''}</span>
        </div>
    `).join('');
    document.getElementById('logsModal').classList.add('active');
}


import { activityHistory } from '../main.js';
import { escapeHtml } from '../utils.js';

let currentActions = [];

function setCurrentActions(actions = []) {
    currentActions = Array.isArray(actions) ? actions : [];
}

function updateDashboard(data) {
    // Update metrics
    if (data.system_metrics) {
        const diskEl = document.getElementById('diskUsage');
        const memEl = document.getElementById('memoryUsage');
        const cpuEl = document.getElementById('cpuUsage');
        if (diskEl) diskEl.textContent = Math.round(data.system_metrics.disk) + '%';
        if (memEl) memEl.textContent = Math.round(data.system_metrics.memory) + '%';
        if (cpuEl) cpuEl.textContent = Math.round(data.system_metrics.cpu) + '%';
    }

    // Update issues count
    if (data.issues) {
        const activeIssuesEl = document.getElementById('activeIssues');
        const totalIssuesEl = document.getElementById('totalIssues');
        const criticalIssuesEl = document.getElementById('criticalIssues');
        if (activeIssuesEl) activeIssuesEl.textContent = data.issues.active || 0;
        if (totalIssuesEl) totalIssuesEl.textContent = data.issues.total || 0;
        if (criticalIssuesEl) criticalIssuesEl.textContent = data.issues.critical || 0;
    }

    // Update health score
    const healthScore = calculateHealthScore(data.issues);
    const healthScoreEl = document.getElementById('healthScore');
    if (healthScoreEl) {
        healthScoreEl.textContent = healthScore;
        updateHealthBadge(healthScore);
    }

    // Update last scan time
    if (data.timestamp) {
        const lastScanEl = document.getElementById('lastScan');
        if (lastScanEl) lastScanEl.textContent = new Date(data.timestamp).toLocaleTimeString();
    }
}

function calculateHealthScore(issues) {
    if (!issues) return 100;
    let score = 100;
    score -= (issues.critical || 0) * 15;
    score -= (issues.active || 0) * 5;
    return Math.max(0, Math.min(100, score));
}

function updateHealthBadge(score) {
    const badge = document.getElementById('systemStatus');
    if (!badge) return;
    badge.className = 'health-badge';

    if (score >= 95) {
        badge.classList.add('health-excellent');
        badge.textContent = '✅ Excellent';
    } else if (score >= 80) {
        badge.classList.add('health-good');
        badge.textContent = '😊 Good';
    } else if (score >= 60) {
        badge.classList.add('health-fair');
        badge.textContent = '⚠️ Fair';
    } else if (score >= 40) {
        badge.classList.add('health-poor');
        badge.textContent = '😰 Poor';
    } else {
        badge.classList.add('health-critical');
        badge.textContent = '🚨 Critical';
    }
}

function renderIssues(issues) {
    const issuesList = document.getElementById('issuesList');
    if (!issuesList) {
        console.warn('renderIssues called before issuesList is available');
        return;
    }

    if (!issues || issues.length === 0) {
        issuesList.innerHTML = `
            <div class="empty-state">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
                <h3>No Active Issues</h3>
                <p>System is running healthy</p>
            </div>
        `;
        return;
    }

    issuesList.innerHTML = issues.map(issue => `
        <div class="issue-card issue-${issue.severity}" onclick="window.showIssueDetails('${issue.id}')">
            <div class="issue-header">
                <div class="issue-title">${escapeHtml(issue.description)}</div>
                <span class="severity-badge severity-${issue.severity}">
                    ${issue.severity}
                </span>
            </div>
            <div class="issue-description">
                Category: ${issue.category} | Type: ${issue.type}
            </div>
            <div style="font-size: 0.85em; color: #999;">
                Detected: ${new Date(issue.timestamp).toLocaleString()}
            </div>
        </div>
    `).join('');

    // Update actions count
    const actionsAvailableEl = document.getElementById('actionsAvailable');
    if (actionsAvailableEl) {
        const totalActions = issues.reduce((count, issue) => {
            return count + (currentActions.filter(action => action.issue_id === issue.id).length || 0);
        }, 0);
        actionsAvailableEl.textContent = totalActions;
    }
}

function addActivity(activity, status = '') {
    if (typeof activity === 'string') {
        activity = { description: activity };
    }
    const activityList = document.getElementById('activityList');
    if (!activityList) return;
    const activityItem = document.createElement('div');
    activityItem.className = `activity-item ${activity.status || status}`;

    // Compose detailed activity text
    let text = '';
    if (activity.description) {
        text += `<b>${escapeHtml(activity.description)}</b> `;
    }
    if (activity.activity_type) {
        text += `<span style='color:#b2f5ea;'>[${escapeHtml(activity.activity_type)}]</span> `;
    }
    if (activity.command_history && activity.command_history.length > 0) {
        text += `<br><span style='font-size:0.95em;color:#e2e8f0;'>Commands: ${activity.command_history.map(cmd => escapeHtml(cmd.command)).join(', ')}</span>`;
    }
    if (activity.requires_approval) {
        text += `<br><span style='color:#f6ad55;'>Approval Required</span>`;
    }
    if (activity.result) {
        text += `<br><span style='color:#90cdf4;'>Result: ${escapeHtml(activity.result.summary || activity.result.status || JSON.stringify(activity.result))}</span>`;
    }
    activityItem.innerHTML = text;

    // Add timestamp
    const timestamp = document.createElement('span');
    timestamp.style.float = 'right';
    timestamp.style.color = '#c6f6d5';
    timestamp.style.fontSize = '0.85em';
    timestamp.textContent = activity.timestamp ? new Date(activity.timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
    activityItem.appendChild(timestamp);

    // Add to activity history
    activityHistory.push({
        ...activity,
        status: activity.status || status,
        timestamp: activity.timestamp ? new Date(activity.timestamp) : new Date()
    });

    // Keep only last 50 activities in memory
    if (activityHistory.length > 50) {
        activityHistory.shift();
    }

    // Add to DOM
    activityList.insertBefore(activityItem, activityList.firstChild);

    // Keep only last 20 activities in DOM
    while (activityList.children.length > 20) {
        activityList.removeChild(activityList.lastChild);
    }
}

function setLoadingState(loading = true) {
    const container = document.querySelector('.container');
    if (!container) {
        return;
    }
    if (loading) {
        container.classList.add('loading');
    } else {
        container.classList.remove('loading');
    }
}

export { updateDashboard, renderIssues, addActivity, setLoadingState, updateHealthBadge, calculateHealthScore, showLogsModal, setCurrentActions };
