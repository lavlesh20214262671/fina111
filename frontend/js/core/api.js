
// Enhanced fetch with error handling
async function safeFetch(endpoint, options = {}) {
    const { allowFallback = false, ...fetchOptions } = options;
    try {
        const response = await fetch(endpoint, fetchOptions);
        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(`HTTP ${response.status}: ${errorBody}`);
        }
        const text = await response.text();
        if (!text) {
            return {};
        }
        const trimmed = text.trim();
        if (!trimmed) {
            return {};
        }
        return JSON.parse(trimmed);
    } catch (error) {
        console.warn(`API endpoint ${endpoint} not available:`, error);
        if (allowFallback) {
            return getFallbackData(endpoint);
        }
        throw error;
    }
}

function getFallbackData(endpoint) {
    // Return empty data for missing endpoints
    const fallbacks = {
        '/api/status': {
            system_metrics: { disk: 0, memory: 0, cpu: 0 },
            issues: { active: 0, total: 0, critical: 0 },
            timestamp: new Date().toISOString(),
            session_id: 'demo-session',
            mode: 'ai_first_with_rules_reference',
            ai_metrics: { interactions: 0, rules_available: false }
        },
        '/api/issues': { issues: [] },
        '/api/actions/pending': { count: 0, actions: [] },
        '/api/session/list': { sessions: [], current_session: 'demo-session' }
    };

    // Remove leading slash for route matching
    const cleanEndpoint = endpoint.replace(/^\//, '');
    for (const key in fallbacks) {
        if (cleanEndpoint.startsWith(key.replace(/^\//, ''))) {
            return fallbacks[key];
        }
    }

    return {};
}

export { safeFetch };
