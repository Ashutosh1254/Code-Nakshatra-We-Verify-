/**
 * Competitor Agent — Rival Intelligence
 *
 * Uses Tavily for web search (with fallback) and LLM for analysis.
 * Now tracks whether real-time data was successfully retrieved.
 */
const search = require('../services/search');
const llm = require('../services/llm');

async function run(idea, keywords, pipeline) {
    pipeline.log('CompetitorAgent', 'ACTIVATED', `Finding competitors for: "${idea.title}"`);
    pipeline.setState('CompetitorAgent', { status: 'searching', keywords });

    // Step 1: Search for competitors via Tavily (with fallback)
    pipeline.log('CompetitorAgent', 'SEARCHING', `Live web search: competitors for [${keywords.join(', ')}]`);
    let webResults = [];
    try {
        webResults = await search.searchCompetitors(keywords);
    } catch (searchErr) {
        pipeline.log('CompetitorAgent', 'SEARCH_ERROR', `Search failed: ${searchErr.message} — continuing with LLM-only`);
        webResults = [];
    }

    const hasRealTimeData = webResults.length > 0;
    pipeline.log('CompetitorAgent', hasRealTimeData ? 'FOUND' : 'NO_DATA',
        hasRealTimeData
            ? `✅ ${webResults.length} real-time web results found`
            : `⚠️ No web results — LLM will use training data only`
    );
    webResults.forEach(r => pipeline.addSource(r.url, 'competitor-search'));

    // Step 2: Build context from web search snippets
    let scrapedContext = '';
    for (const r of webResults.slice(0, 4)) {
        scrapedContext += `\n--- COMPETITOR PAGE: ${r.title} (${r.url}) [relevance: ${r.score}] ---\n${r.snippet}\n`;
    }

    // Step 3: AI analysis with real-time context
    pipeline.log('CompetitorAgent', 'ANALYZING',
        hasRealTimeData
            ? `LLM: synthesizing from ${webResults.length} live web sources (${scrapedContext.length} chars)`
            : 'LLM: analyzing with training data only (no live web data available)'
    );
    pipeline.setState('CompetitorAgent', { status: 'analyzing', hasRealTimeData, sourceCount: webResults.length });
    const competitorData = await llm.runCompetitorIntel(idea, keywords, scrapedContext);

    pipeline.log('CompetitorAgent', 'COMPLETE',
        `Competition: ${competitorData.competitionLevel} | ${competitorData.competitors?.length || 0} rivals | Data: ${competitorData.dataSourceUsed || (hasRealTimeData ? 'real-time-web' : 'training-data')}`
    );
    pipeline.setState('CompetitorAgent', {
        status: 'complete',
        competitionLevel: competitorData.competitionLevel,
        rivalsFound: competitorData.competitors?.length || 0,
        hasRealTimeData,
        dataSourceUsed: competitorData.dataSourceUsed || (hasRealTimeData ? 'real-time-web' : 'training-data-only')
    });

    return { ...competitorData, webResults: webResults.slice(0, 5), hasRealTimeData };
}

module.exports = { run };
