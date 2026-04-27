/**
 * Search Service — We Verify Startup Validation
 *
 * Uses Tavily API for real-time web search (supports both v1 and v2 API).
 * Falls back to DuckDuckGo Instant Answer API if Tavily fails.
 * Two targeted search helpers for Market and Competitor agents.
 */
const axios = require('axios');

// Tavily API endpoints (try v2 first, fall back to v1)
const TAVILY_V2_URL = 'https://api.tavily.com/search';

// ═══════ Get current year dynamically ═══════
function getCurrentYear() {
    return new Date().getFullYear();
}

// ═══════ Tavily Web Search (v2 with Bearer auth + v1 fallback) ═══════
async function tavilySearch(query, options = {}) {
    const apiKey = process.env.TAVILY_API_KEY;
    if (!apiKey) {
        console.error('  ❌ TAVILY_API_KEY not configured — falling back to free search');
        return fallbackSearch(query, options);
    }

    // Try Tavily v2 API format (Bearer token auth)
    try {
        console.log(`  🔍 Tavily: searching "${query.substring(0, 80)}..."`);
        const { data } = await axios.post(TAVILY_V2_URL, {
            query,
            search_depth: options.depth || 'basic',
            max_results: options.maxResults || 5,
            include_answer: false,
            include_raw_content: false
        }, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            timeout: 30000
        });

        const results = (data.results || []).map(r => ({
            title: r.title || '',
            url: r.url || '',
            snippet: r.content || '',
            score: r.score || 0,
            source: extractDomain(r.url || '')
        }));

        if (results.length > 0) {
            console.log(`  ✅ Tavily v2: ${results.length} results for "${query.substring(0, 50)}"`);
            return results;
        }
        console.warn(`  ⚠️ Tavily v2 returned 0 results, trying v1 format...`);
    } catch (err) {
        const errMsg = err.response?.data?.detail || err.response?.data?.message || err.message;
        console.warn(`  ⚠️ Tavily v2 failed: ${errMsg} — trying v1 format...`);
    }

    // Try Tavily v1 API format (api_key in body — legacy)
    try {
        const { data } = await axios.post(TAVILY_V2_URL, {
            api_key: apiKey,
            query,
            search_depth: options.depth || 'basic',
            max_results: options.maxResults || 5,
            include_answer: false,
            include_raw_content: false
        }, { timeout: 30000 });

        const results = (data.results || []).map(r => ({
            title: r.title || '',
            url: r.url || '',
            snippet: r.content || '',
            score: r.score || 0,
            source: extractDomain(r.url || '')
        }));

        if (results.length > 0) {
            console.log(`  ✅ Tavily v1: ${results.length} results for "${query.substring(0, 50)}"`);
            return results;
        }
    } catch (err) {
        const errMsg = err.response?.data?.detail || err.response?.data?.message || err.message;
        console.error(`  ❌ Tavily v1 also failed: ${errMsg}`);
    }

    // Both Tavily formats failed — use fallback
    console.warn(`  🔄 Both Tavily formats failed — using fallback search`);
    return fallbackSearch(query, options);
}

// ═══════ Fallback Search (DuckDuckGo Instant Answer + Wikipedia) ═══════
async function fallbackSearch(query, options = {}) {
    const results = [];
    const maxResults = options.maxResults || 5;

    // Strategy 1: DuckDuckGo Instant Answer API (free, no key needed)
    try {
        const { data } = await axios.get('https://api.duckduckgo.com/', {
            params: { q: query, format: 'json', no_redirect: 1, no_html: 1 },
            timeout: 10000
        });

        // Abstract result
        if (data.Abstract) {
            results.push({
                title: data.Heading || query,
                url: data.AbstractURL || '',
                snippet: data.Abstract,
                score: 0.9,
                source: extractDomain(data.AbstractURL || 'duckduckgo.com')
            });
        }

        // Related topics
        if (data.RelatedTopics) {
            for (const topic of data.RelatedTopics.slice(0, maxResults - 1)) {
                if (topic.Text && topic.FirstURL) {
                    results.push({
                        title: topic.Text.substring(0, 100),
                        url: topic.FirstURL,
                        snippet: topic.Text,
                        score: 0.6,
                        source: extractDomain(topic.FirstURL)
                    });
                }
            }
        }
    } catch (err) {
        console.error(`  ❌ DuckDuckGo fallback failed: ${err.message}`);
    }

    // Strategy 2: Wikipedia search (always works)
    try {
        const { data } = await axios.get('https://en.wikipedia.org/w/api.php', {
            params: {
                action: 'query', list: 'search', srsearch: query,
                format: 'json', srlimit: Math.min(3, maxResults),
                srprop: 'snippet|size'
            },
            timeout: 10000
        });

        if (data.query?.search) {
            for (const item of data.query.search) {
                results.push({
                    title: item.title,
                    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title)}`,
                    snippet: item.snippet.replace(/<[^>]*>/g, ''),
                    score: 0.5,
                    source: 'en.wikipedia.org'
                });
            }
        }
    } catch (err) {
        console.error(`  ❌ Wikipedia fallback failed: ${err.message}`);
    }

    console.log(`  📋 Fallback search: ${results.length} results for "${query.substring(0, 50)}"`);
    return results.slice(0, maxResults);
}

// ═══════ Market Signal Search ═══════
async function searchMarketSignals(keywords) {
    const year = getCurrentYear();
    const query = `${keywords.join(' ')} market size growth demand trends ${year - 1} ${year}`;
    const results = await tavilySearch(query, { depth: 'advanced', maxResults: 8 });
    console.log(`  📊 Market search: ${results.length} results`);

    // If first search got few results, try a broader query
    if (results.length < 3) {
        console.log(`  🔄 Market: few results, trying broader query...`);
        const broaderQuery = `${keywords.join(' ')} industry outlook market opportunity ${year}`;
        const moreResults = await tavilySearch(broaderQuery, { depth: 'basic', maxResults: 5 });
        // Merge without duplicates
        for (const r of moreResults) {
            if (!results.find(existing => existing.url === r.url)) {
                results.push(r);
            }
        }
        console.log(`  📊 Market search (after retry): ${results.length} total results`);
    }

    return results;
}

// ═══════ Competitor Search ═══════
async function searchCompetitors(keywords) {
    const query = `${keywords.join(' ')} competitors alternatives tools platforms comparison`;
    const results = await tavilySearch(query, { depth: 'advanced', maxResults: 8 });
    console.log(`  🏢 Competitor search: ${results.length} results`);

    // If first search got few results, try a narrower product-focused query
    if (results.length < 3) {
        console.log(`  🔄 Competitors: few results, trying product-focused query...`);
        const productQuery = `best ${keywords.join(' ')} software apps startups ${getCurrentYear()}`;
        const moreResults = await tavilySearch(productQuery, { depth: 'basic', maxResults: 5 });
        for (const r of moreResults) {
            if (!results.find(existing => existing.url === r.url)) {
                results.push(r);
            }
        }
        console.log(`  🏢 Competitor search (after retry): ${results.length} total results`);
    }

    return results;
}

function extractDomain(url) {
    try { return new URL(url).hostname.replace('www.', ''); } catch { return url; }
}

module.exports = { tavilySearch, searchMarketSignals, searchCompetitors, extractDomain, fallbackSearch };
