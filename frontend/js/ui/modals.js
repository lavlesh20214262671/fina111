
import { safeFetch } from '../core/api.js';
import { escapeHtml } from '../utils.js';
import { showNotification } from './notifications.js';

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('active');
}

async function showIssueDetails(issueId) {
    try {
        const data = await safeFetch(`/api/issues/${issueId}`);
        const modal = document.getElementById('issueModal');
        const modalBody = document.getElementById('modalBody');
        const issue = data.issue;
        const actions = data.actions || [];
        if (!issue) {
            modalBody.innerHTML = '<p>Issue not found</p>';
            modal.classList.add('active');
            return;
        }
        // Fetch logs for this issue
        let logs = [];
        try {
            const logResp = await safeFetch('/api/logs');
            logs = (logResp.logs || []).filter(l => l.description && l.description.includes(issue.id));
        } catch { }
        modalBody.innerHTML = `
            <div style="margin-bottom: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                    <h3>${escapeHtml(issue.description)}</h3>
                    <span class="severity-badge severity-${issue.severity}">${issue.severity}</span>
                </div>
                <div style="color: #666; margin-bottom: 10px;">
                    <strong>Category:</strong> ${issue.category}<br>
                    <strong>Type:</strong> ${issue.type}<br>
                    <strong>Detected:</strong> ${new Date(issue.timestamp).toLocaleString()}
                </div>
                ${issue.data ? `
                <div style="background: #f7fafc; padding: 15px; border-radius: 8px;">
                    <strong>Detection Data:</strong>
                    <pre style="margin-top: 10px; font-size: 0.9em;">${JSON.stringify(issue.data, null, 2)}</pre>
                </div>
                ` : ''}
            </div>
            <h3 style="margin-bottom: 15px; color: #667eea;">🔧 Available Actions</h3>
            ${actions.length === 0 ? '<p>No actions available yet.</p>' : ''}
            ${actions.map(action => `
                <div class="action-item">
                    <div class="action-header">
                        <span class="action-title">${escapeHtml(action.description)}</span>
                        <span class="risk-badge risk-${action.risk_level}">${action.risk_level} risk</span>
                    </div>
                    <div class="command-box">${escapeHtml((action.commands || []).join('\n'))}</div>
                    ${action.requires_approval ? `
                        <div class="approval-required">
                            ⚠️ This action requires your approval
                        </div>
                        <div style="display: flex; gap: 10px; margin-top: 10px;">
                            <button class="btn btn-success" onclick="window.approveAndExecute('${action.id}')">
                                ✅ Approve & Execute
                            </button>
                            <button class="btn btn-danger" onclick="window.rejectAction('${action.id}')">
                                ❌ Reject
                            </button>
                        </div>
                    ` : `
                        <button class="btn btn-primary" onclick="window.executeAction('${action.id}')" style="margin-top: 10px;">
                            ▶️ Execute Now
                        </button>
                    `}
                </div>
            `).join('')}
            <h3 style="margin: 20px 0 10px 0; color: #667eea;">📝 Activity & AI Logs</h3>
            <div style="max-height: 180px; overflow-y: auto; background: #f7fafc; padding: 10px; border-radius: 8px; font-size: 0.95em;">
                ${logs.length === 0 ? '<div style="color:#888">No related logs found.</div>' : logs.map(log => `
                    <div class="log-entry">
                        <span class="log-time">${log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : ''}</span>
                        <span class="log-type">[${log.activity_type || log.event || ''}]</span>
                        <span class="log-desc">${log.description || ''}</span>
                    </div>
                `).join('')}
            </div>
            <div style="margin-top: 20px; display: flex; gap: 10px;">
                <button class="btn btn-success" onclick="window.resolveIssue('${issue.id}')">
                    ✅ Mark as Resolved
                </button>
                <button class="btn" onclick="closeModal('issueModal')" style="background: #a0aec0; color: white;">
                    Close
                </button>
            </div>
        `;
        modal.classList.add('active');
    } catch (error) {
        console.error('Error loading issue details:', error);
        showNotification('Failed to load issue details', 'error');
    }
}

function showAIPrompt() {
    document.getElementById('aiPromptModal').classList.add('active');
    document.getElementById('aiPromptInput').value = '';
    document.getElementById('aiPromptInput').focus();
}

async function showPendingApprovals() {
    try {
        const data = await safeFetch('/api/actions/pending');

        if (!data.count || data.count === 0) {
            showNotification('No pending approvals', 'info');
            return;
        }

        // Show approval modal with all pending actions
        const modal = document.getElementById('approvalModal');
        const body = document.getElementById('approvalBody');

        body.innerHTML = `
            <p style="margin-bottom: 20px;">You have ${data.count} actions waiting for approval:</p>
            ${(data.actions || []).map(action => `
                <div class="action-item">
                    <div class="action-header">
                        <span class="action-title">${escapeHtml(action.description)}</span>
                        <span class="risk-badge risk-${action.risk_level}">${action.risk_level}</span>
                    </div>
                    <div class="command-box">${escapeHtml((action.commands || []).join('\n'))}</div>
                    <div style="display: flex; gap: 10px; margin-top: 10px;">
                            <button class="btn btn-success" onclick="window.approveAndExecute('${action.id}')">
                            ✅ Approve
                        </button>
                            <button class="btn btn-danger" onclick="window.rejectAction('${action.id}')">
                            ❌ Reject
                        </button>
                    </div>
                </div>
            `).join('')}
        `;

        modal.classList.add('active');
    } catch (error) {
        console.error('Error:', error);
        showNotification('Failed to load pending approvals', 'error');
    }
}

export { closeModal, showIssueDetails, showAIPrompt, showPendingApprovals };

// Expose detail modal helpers for inline handlers
window.showIssueDetails = showIssueDetails;
window.showPendingApprovals = showPendingApprovals;
