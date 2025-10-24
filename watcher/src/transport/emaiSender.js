

import nodemailer from 'nodemailer';

class EmailSender {
    /**
     * SMTP transport wrapper for approval notifications.
     * @param {Object} config - Configuration object
     */
    constructor(config) {
        this.config = config || {};
        const smtpCfg = this.config.smtp_config || {};

        this.smtpServer = smtpCfg.server || process.env.SMTP_SERVER || "smtp.gmail.com";
        this.smtpPort = parseInt(smtpCfg.port || process.env.SMTP_PORT || 587);
        this.smtpUsername = smtpCfg.username || process.env.SMTP_USERNAME;
        this.smtpPassword = smtpCfg.password || process.env.SMTP_PASSWORD;
        this.sender = smtpCfg.sender || this.smtpUsername;
        this.adminEmail = this.config.admin_email || process.env.ADMIN_EMAIL;
        this.frontendUrl = this.config.frontend_url || process.env.FRONTEND_URL || "http://localhost:8000";
    }

    /**
     * Send an approval request email with contextual details.
     * @param {string} filePath - Target file path
     * @param {string} action - Action description
     * @param {string} command - Command to be executed
     * @param {string} reason - Reason for approval
     * @param {string} approvalToken - Approval token
     * @returns {boolean} Success status
     */
    async sendApprovalEmail(filePath, action, command, reason, approvalToken) {
        if (!this.smtpServer || !this.smtpUsername || !this.smtpPassword || !this.adminEmail) {
            console.warn("Email sender missing configuration; skipping approval email");
            return false;
        }

        const subject = `Approval required: ${action}`;
        const approvalLink = approvalToken ?
            `${this.frontendUrl.replace(/\/$/, '')}/approvals/${approvalToken}` : "N/A";

        const textBody = (
            `Action: ${action}\n` +
            `Command: ${command}\n` +
            `Reason: ${reason}\n` +
            `Target: ${filePath}\n` +
            `Approval Token: ${approvalToken}\n` +
            `Approval Link: ${approvalLink}\n`
        );

        const htmlBody = `
        <html>
          <body>
            <h3>AI Remediation Approval Requested</h3>
            <p><strong>Action:</strong> ${action}</p>
            <p><strong>Command:</strong> <code>${command}</code></p>
            <p><strong>Reason:</strong> ${reason}</p>
            <p><strong>Target:</strong> ${filePath}</p>
            <p><strong>Approval Token:</strong> ${approvalToken}</p>
            <p>
              <a href="${approvalLink}">Approve or Reject this action</a>
            </p>
          </body>
        </html>
        `;

        return this._sendEmail(this.adminEmail, subject, textBody, htmlBody);
    }

    /**
     * Send email using SMTP
     * @param {string} recipient - Email recipient
     * @param {string} subject - Email subject
     * @param {string} textBody - Plain text body
     * @param {string} htmlBody - HTML body (optional)
     * @returns {boolean} Success status
     */
    async _sendEmail(recipient, subject, textBody, htmlBody = null) {
        const transporter = nodemailer.createTransporter({
            host: this.smtpServer,
            port: this.smtpPort,
            secure: false, // true for 465, false for other ports
            auth: {
                user: this.smtpUsername,
                pass: this.smtpPassword
            },
            tls: {
                rejectUnauthorized: false
            }
        });

        const mailOptions = {
            from: this.sender || this.smtpUsername,
            to: recipient,
            subject: subject,
            text: textBody,
            html: htmlBody
        };

        try {
            await transporter.sendMail(mailOptions);
            console.info(`Approval email sent to ${recipient}`);
            return true;
        } catch (error) {
            console.error(`Failed to send approval email: ${error}`);
            return false;
        }
    }

    /**
     * Legacy helper retained for compatibility
     * @param {Object} action - Action object
     * @returns {boolean} Success status
     */
    async sendApprovalRequest(action) {
        const description = action.description || "AI-generated action";
        const command = action.command || "";
        const reason = action.reason || "Manual approval required";
        const token = action.approval_token || "";
        return this.sendApprovalEmail(description, description, command, reason, token);
    }
}

export default EmailSender;