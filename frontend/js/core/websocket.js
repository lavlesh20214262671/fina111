let ws = null;
let isConnected = false;
let reconnectAttempts = 0;
let reconnectTimer = null;

function initializeWebSocket(onMessageCallback, onActivityCallback) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/ws/monitor`;

    if (ws) {
        try {
            ws.onclose = null;
            ws.close();
        } catch (err) {
            console.debug('Error closing stale WebSocket:', err);
        }
    }

    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }

    updateConnectionStatus(false, '🔄 Connecting...');

    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
        console.log('✅ WebSocket connected');
        reconnectAttempts = 0;
        updateConnectionStatus(true);
    };

    ws.onmessage = (event) => {
        try {
            const message = JSON.parse(event.data);
            if (message.type === 'activity' && typeof onActivityCallback === 'function') {
                onActivityCallback();
            }
            onMessageCallback(message);
        } catch (error) {
            console.error('Error parsing WebSocket message:', error);
        }
    };

    ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        if (isConnected) {
            updateConnectionStatus(false, '❌ Connection Error');
        }
    };

    ws.onclose = () => {
        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
        }
        const delay = Math.min(30000, 1000 * Math.pow(2, reconnectAttempts));
        reconnectAttempts = Math.min(reconnectAttempts + 1, 6);
        const seconds = Math.round(delay / 1000);
        console.log(`WebSocket closed, attempting reconnect in ${seconds}s`);
        updateConnectionStatus(false, seconds > 1 ? `🔄 Reconnecting in ${seconds}s...` : '🔄 Reconnecting...');
        reconnectTimer = setTimeout(() => initializeWebSocket(onMessageCallback, onActivityCallback), delay);
    };
}

function updateConnectionStatus(connected, message = '') {
    const statusElement = document.getElementById('connectionStatus');
    if (!statusElement) {
        return;
    }
    isConnected = connected;

    if (connected) {
        statusElement.className = 'connection-status connection-connected';
        statusElement.textContent = '✅ Connected';
    } else {
        statusElement.className = 'connection-status connection-disconnected';
        statusElement.textContent = message || '❌ Disconnected';
    }
}

function getIsConnected() {
    return isConnected;
}

export { initializeWebSocket, getIsConnected };
