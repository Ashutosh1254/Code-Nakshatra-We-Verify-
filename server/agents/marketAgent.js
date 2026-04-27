/**
 * Market Agent — Demand & Trend Signals
 *
 * Uses Tavily for web search (with fallback) and LLM for analysis.
 * Now tracks whether real-time data was successfully retrieved.
 */
const search = require('../services/search');
const llm = require('../services/llm');

async function run(idea, keywords, pipeline) {
    pipeline.log('MarketAgent', 'ACTIVATED', `Researching market for: "${idea.title}"`);
    pipeline.setState('MarketAgent', { status: 'searching', keywords });

    // Step 1: Search for market signals via Tavily (with fallback)
    pipeline.log('MarketAgent', 'SEARCHING', `Live web search: market signals for [${keywords.join(', ')}]`);
    let webResults = [];
    try {
        webResults = await search.searchMarketSignals(keywords);
    } catch (searchErr) {
        pipeline.log('MarketAgent', 'SEARCH_ERROR', `Search failed: ${searchErr.message} — continuing with LLM-only`);
        webResults = [];
    }

    const hasRealTimeData = webResults.length > 0;
    pipeline.log('MarketAgent', hasRealTimeData ? 'FOUND' : 'NO_DATA',
        hasRealTimeData
            ? `✅ ${webResults.length} real-time web results found`
            : `⚠️ No web results — LLM will use training data only`
    );
    webResults.forEach(r => pipeline.addSource(r.url, 'market-search'));

    // Step 2: Build context from web search snippets
    let scrapedContext = '';
    for (const r of webResults.slice(0, 4)) {
        scrapedContext += `\n--- SOURCE: ${r.title} (${r.url}) [relevance: ${r.score}] ---\n${r.snippet}\n`;
    }

    // Step 3: AI analysis with real-time context
    pipeline.log('MarketAgent', 'ANALYZING',
        hasRealTimeData
            ? `LLM: synthesizing from ${webResults.length} live web sources (${scrapedContext.length} chars)`
            : 'LLM: analyzing with training data only (no live web data available)'
    );
    pipeline.setState('MarketAgent', { status: 'analyzing', hasRealTimeData, sourceCount: webResults.length });
    const marketData = await llm.runMarketResearch(idea, keywords, scrapedContext);

    pipeline.log('MarketAgent', 'COMPLETE',
        `Demand: ${marketData.demandScore}/100 | Trend: ${marketData.trendDirection} | Data: ${marketData.dataSourceUsed || (hasRealTimeData ? 'real-time-web' : 'training-data')}`
    );
    pipeline.setState('MarketAgent', {
        status: 'complete',
        demandScore: marketData.demandScore,
        hasRealTimeData,
        dataSourceUsed: marketData.dataSourceUsed || (hasRealTimeData ? 'real-time-web' : 'training-data-only')
    });

    return { ...marketData, webResults: webResults.slice(0, 5), hasRealTimeData };
}

module.exports = { run };
